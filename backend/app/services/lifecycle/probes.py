"""라이프사이클 판정기 레지스트리 — ``probe`` 키 → 함수(ctx, params) → ``{status, evidence, nodes?}``.

- 클러스터 판정기는 PEP DB 의 기존 기능 데이터(DC 인벤토리·알람 요청·서비스 구성 …)를 읽는다. 클러스터에 명령을 보내는
  것은 ``k8s_rbac.applied`` 와 노드 판정기의 K8S 노드 조회뿐이고, 둘 다 ``command_trace.record`` 로 관리자 로그에 남는다.
- 노드 판정기 중 노드 인스펙터 검사를 쓰는 항목(``node.inspector``)은 K8S API·에이전트 사실만으로 판정할 수 있으면
  바로 판정하고(``params.live``), SSH 사실이 필요하면 노드 인스펙터의 같은 모드 마지막 실행 결과를 읽는다.
- 모든 판정기는 fail-safe — 예외는 ``run_probe`` 가 잡아 「대기(pending)」 + 사유로 바꾼다(HTTP 500 없음).
"""
from __future__ import annotations

import ipaddress
import logging
import re
from datetime import datetime, timedelta
from typing import Any, Callable, Optional

from sqlalchemy.orm import Session

from app.models.cluster import Cluster
from app.services import command_trace

_log = logging.getLogger(__name__)

Result = dict[str, Any]
Log = Callable[[str, str], None]


def R(status: str, evidence: str, nodes: Optional[list[dict[str, str]]] = None) -> Result:
    return {"status": status, "evidence": evidence[:1000], "nodes": (nodes or [])[:200]}


class Ctx:
    """판정 1회분 문맥 — DB·클러스터·로그 + K8S 노드·에이전트 사실 캐시(한 실행에서 한 번만 조회)."""

    def __init__(self, db: Session, cluster: Cluster, log: Optional[Log] = None) -> None:
        self.db = db
        self.cluster = cluster
        self.log: Log = log or (lambda _lvl, _msg: None)
        self._facts: Optional[tuple[dict[str, dict], Optional[str], Optional[str]]] = None

    def node_facts(self) -> tuple[dict[str, dict], Optional[str], Optional[str]]:
        """(merge_facts 결과, K8S 오류, 에이전트 오류) — 첫 호출 때만 조회한다."""
        if self._facts is None:
            from app.services.node_inspector import collect as COL
            from app.services.node_inspector.settings import get_settings

            cfg = get_settings(self.db)
            api, api_err = COL.fetch_api_nodes(self.cluster, cfg["compare_by"])
            agent, agent_err = COL.agent_facts(self.db, self.cluster)
            facts = COL.merge_facts(api, api_err, agent, agent_err) if (api or agent) else {}
            n_api = len(api or {})
            self.log("info", f"노드 사실 — K8S API {n_api}대 · 에이전트 보고 {len(agent or {})}대")
            if api_err:
                self.log("warn", api_err)
            if agent_err:
                self.log("warn", agent_err)
            self._facts = (facts, api_err, agent_err)
        return self._facts

    def api_nodes(self) -> tuple[dict[str, dict], Optional[str]]:
        facts, api_err, _ = self.node_facts()
        return {n: f["api"] for n, f in facts.items() if f.get("api")}, api_err


# ── 공용 조회 ──────────────────────────────────────────────────────────────────

def cluster_prefixes(db: Session, cluster_id: Any) -> Optional[list[tuple[str, str]]]:
    """이 클러스터 DC 구간(홀)의 랙에 걸린 Prefix — 구간 연결이 없으면 None."""
    from app.models.dc_inventory import DcPrefix, DcRack, DcRackRow, DcZoneCluster

    halls = [h for (h,) in db.query(DcZoneCluster.hall_id).filter(DcZoneCluster.cluster_id == cluster_id).all()]
    if not halls:
        return None
    rows = db.query(DcPrefix.cidr, DcPrefix.purpose).join(DcRack, DcRack.id == DcPrefix.rack_id) \
        .join(DcRackRow, DcRackRow.id == DcRack.row_id).filter(DcRackRow.hall_id.in_(halls)).all()
    return sorted({(str(c), p or "other") for c, p in rows})


def _short(name: Optional[str]) -> str:
    return (name or "").split(".")[0].lower()


def _spec_index(db: Session, cluster_id: Any) -> dict[str, Any]:
    from app.models.node_server_spec import NodeServerSpec

    out: dict[str, Any] = {}
    for s in db.query(NodeServerSpec).filter(NodeServerSpec.cluster_id == cluster_id).all():
        for k in (s.node_name, s.hostname):
            if k:
                out.setdefault(k.lower(), s)
                out.setdefault(_short(k), s)
    return out


def _find(index: dict[str, Any], node: str) -> Any:
    return index.get(node.lower()) or index.get(_short(node))


_MEM_UNITS = {"Ki": 1 / (1024 * 1024), "Mi": 1 / 1024, "Gi": 1.0, "Ti": 1024.0,
              "K": 1e3 / 2**30, "M": 1e6 / 2**30, "G": 1e9 / 2**30, "T": 1e12 / 2**30}


def parse_mem_gib(raw: Any) -> Optional[float]:
    """K8S 수량(``263870044Ki`` 등) → GiB."""
    if raw is None:
        return None
    m = re.fullmatch(r"\s*([0-9.]+)\s*([KMGT]i?)?\s*", str(raw))
    if not m:
        return None
    val = float(m.group(1))
    unit = m.group(2)
    return val / 2**30 if unit is None else val * _MEM_UNITS[unit]


def parse_cpu(raw: Any) -> Optional[float]:
    if raw is None:
        return None
    s = str(raw).strip()
    try:
        return float(s[:-1]) / 1000 if s.endswith("m") else float(s)
    except ValueError:
        return None


def _cnt(n: int, unit: str = "건") -> str:
    return f"{n}{unit}"


# ── 클러스터 판정기 ────────────────────────────────────────────────────────────

def p_dc_prefix(ctx: Ctx, params: dict) -> Result:
    pfx = cluster_prefixes(ctx.db, ctx.cluster.id)
    if pfx is None:
        return R("fail", "DC 인벤토리에 이 클러스터 구간 연결 없음")
    if not pfx:
        return R("fail", "구간은 연결됐지만 등록된 Prefix 없음")
    shown = " · ".join(c for c, _ in pfx[:4]) + (f" 외 {len(pfx) - 4}" if len(pfx) > 4 else "")
    return R("pass", f"Prefix {len(pfx)}건 ({shown})")


def p_arch_docs(ctx: Ctx, params: dict) -> Result:
    from app.models.service_arch_doc import ServiceArchDoc

    n = ctx.db.query(ServiceArchDoc).filter(ServiceArchDoc.cluster_id == ctx.cluster.id).count()
    return R("pass", f"문서 {n}건") if n else R("fail", "이 클러스터 대상 아키텍처 문서 없음")


def p_tenant_binding(ctx: Ctx, params: dict) -> Result:
    from app.models.tenant import ClusterBinding, ClusterRoleGrant, ClusterUserGrant

    cid = ctx.cluster.id
    b = ctx.db.query(ClusterBinding).filter(ClusterBinding.cluster_id == cid).count()
    u = ctx.db.query(ClusterUserGrant).filter(ClusterUserGrant.cluster_id == cid).count()
    r = ctx.db.query(ClusterRoleGrant).filter(ClusterRoleGrant.cluster_id == cid).count()
    if not (b or u or r):
        return R("fail", "테넌트 바인딩·사용자·역할 권한 지정 없음")
    parts = [f"테넌트 바인딩 {b}" if b else "", f"사용자 지정 {u}" if u else "", f"역할 지정 {r}" if r else ""]
    return R("pass", " · ".join(p for p in parts if p))


def p_alarm_requests(ctx: Ctx, params: dict) -> Result:
    from app.models.alarm_request import AlarmRequest

    cid = str(ctx.cluster.id)
    done = progress = 0
    for st, clusters in ctx.db.query(AlarmRequest.status, AlarmRequest.clusters).all():
        ids = {str((c or {}).get("id")) for c in (clusters or []) if isinstance(c, dict)}
        if cid not in ids:
            continue
        if st == "done":
            done += 1
        elif st == "in_progress":
            progress += 1
    need = int(params.get("min_done") or 1)
    ev = f"완료 {done}건 · 진행 중 {progress}건"
    if done >= need:
        return R("pass", ev)
    return R("warn" if progress else "fail", ev + (f" (기준 {need}건)" if need > 1 else ""))


def p_work_guide(ctx: Ctx, params: dict) -> Result:
    from app.models.work_guide import WorkGuide

    name = (ctx.cluster.name or "").lower()
    n = 0
    for (tags,) in ctx.db.query(WorkGuide.tags).filter(WorkGuide.tags.isnot(None)).all():
        if name and name in {t.strip().lower() for t in (tags or "").split(",")}:
            n += 1
    return R("pass", f"가이드 {n}건") if n else R("warn", f"태그 「{ctx.cluster.name}」 가이드 없음")


def p_prejoin(ctx: Ctx, params: dict) -> Result:
    from app.models.node_inspector import NodeInspectRun
    from app.services.node_inspector import prejoin as PREJOIN

    run = (ctx.db.query(NodeInspectRun)
           .filter(NodeInspectRun.cluster_id == ctx.cluster.id, NodeInspectRun.mode == "prejoin",
                   NodeInspectRun.status.in_(("done", "failed")))
           .order_by(NodeInspectRun.started_at.desc()).first())
    g = PREJOIN.gate(run, max_age_hours=int(params.get("max_age_hours") or 0) or None)
    if g["state"] == "none":
        return R("pending", "K8S 인스펙터 노드 보기 「노드 추가 전」 실행 기록 없음")
    ev = f"#{g.get('seq')} {g.get('reason')}"
    return R({"ready": "pass", "needs_ack": "warn", "stale": "pending"}.get(g["state"], "fail"), ev)


def p_service_config_applied(ctx: Ctx, params: dict) -> Result:
    from app.models.service_config import ServiceConfigVersion

    rows = ctx.db.query(ServiceConfigVersion.service, ServiceConfigVersion.status) \
        .filter(ServiceConfigVersion.cluster_id == ctx.cluster.id).all()
    if not rows:
        return R("fail", "저장된 서비스 구성 설정 버전 없음")
    by: dict[str, set[str]] = {}
    for svc, st in rows:
        by.setdefault(svc, set()).add(st)
    applied = sorted(s for s, sts in by.items() if "applied" in sts)
    waiting = sorted(s for s, sts in by.items() if "applied" not in sts and "saved" in sts)
    ev = f"{len(applied)}/{len(by)} 서비스 적용" + (f" — 저장만: {', '.join(waiting)}" if waiting else "")
    if not applied:
        return R("fail", ev)
    return R("warn" if waiting else "pass", ev)


def p_rbac_applied(ctx: Ctx, params: dict) -> Result:
    from kubernetes import client as k8s_client

    from app.routers import k8s_resources as KR
    from app.services.k8s_raw import raw_call

    sel = str(params.get("label_selector") or "app.kubernetes.io/managed-by=pep")
    api = k8s_client.RbacAuthorizationV1Api(KR._api_client(ctx.cluster))
    command_trace.record("k8s-api", ctx.cluster.name,
                         f"GET /apis/rbac.authorization.k8s.io/v1/clusterrolebindings?labelSelector={sel}")
    crb = raw_call(api.list_cluster_role_binding, timeout=KR._LIST_TIMEOUT, label_selector=sel).to_dict()
    command_trace.record("k8s-api", ctx.cluster.name,
                         f"GET /apis/rbac.authorization.k8s.io/v1/rolebindings?labelSelector={sel}")
    rb = raw_call(api.list_role_binding_for_all_namespaces, timeout=KR._LIST_TIMEOUT, label_selector=sel).to_dict()
    n_crb, n_rb = len(crb.get("items") or []), len(rb.get("items") or [])
    ev = f"ClusterRoleBinding {n_crb} · RoleBinding {n_rb} ({sel})"
    return R("pass", ev) if (n_crb or n_rb) else R("fail", ev)


def p_common_link(ctx: Ctx, params: dict) -> Result:
    from app.models.common_service import CommonServiceInstance, CommonServiceLink

    types = params.get("service_types") or ["argocd", "jenkins"]
    rows = ctx.db.query(CommonServiceInstance.service_type, CommonServiceInstance.name) \
        .join(CommonServiceLink, CommonServiceLink.instance_id == CommonServiceInstance.id) \
        .filter(CommonServiceLink.cluster_id == ctx.cluster.id, CommonServiceInstance.service_type.in_(types)).all()
    if not rows:
        return R("warn", f"연결된 {'·'.join(t.upper() for t in types)} 없음")
    return R("pass", " · ".join(f"{t.upper()} {n}" for t, n in sorted(rows)))


def p_manager_apps(ctx: Ctx, params: dict) -> Result:
    from app.models.manager_service import ManagerAppService

    n = ctx.db.query(ManagerAppService).filter(ManagerAppService.cluster_id == ctx.cluster.id).count()
    return R("pass", f"앱 서비스 {n}개") if n else R("warn", "등록된 앱 서비스 없음")


def p_ops_check(ctx: Ctx, params: dict) -> Result:
    from app.services.ops_check_service import OpsCheckService

    s = OpsCheckService(ctx.db).summarize(ctx.cluster.id)
    c = s.get("counts") or {}
    ev = f"위험 {c.get('critical', 0)} · 경고 {c.get('warning', 0)} · 정상 {c.get('healthy', 0)}"
    top = ", ".join(p["name"] for p in (s.get("problems") or [])[:3])
    if top:
        ev += f" ({top})"
    return R({"healthy": "pass", "warning": "warn", "critical": "fail"}.get(s.get("status"), "pending"),
             ev if s.get("status") != "none" else "운영 점검 결과 없음")


def p_check_cron(ctx: Ctx, params: dict) -> Result:
    from app.models.check_matrix import CheckMatrixSchedule

    core = (ctx.cluster.check_cron_expr or "").strip()
    n = ctx.db.query(CheckMatrixSchedule).filter(
        CheckMatrixSchedule.cluster_id == ctx.cluster.id, CheckMatrixSchedule.enabled.is_(True),
        CheckMatrixSchedule.cron_expr.isnot(None), CheckMatrixSchedule.cron_expr != "").count()
    if not core and not n:
        return R("fail", "코어 점검 cron·매트릭스 스케줄 없음")
    return R("pass", " · ".join(p for p in (f"코어 {core}" if core else "", f"매트릭스 스케줄 {n}개" if n else "") if p))


def p_notify_rule(ctx: Ctx, params: dict) -> Result:
    from app.models.alert_notify_rule import AlertNotifyRule

    rows = ctx.db.query(AlertNotifyRule.cluster_id).filter(AlertNotifyRule.enabled.is_(True)).all()
    own = sum(1 for (c,) in rows if c == ctx.cluster.id)
    common = sum(1 for (c,) in rows if c is None)
    if not (own or common):
        return R("fail", "이 클러스터 알람을 받는 켜진 규칙 없음")
    return R("pass", f"클러스터 규칙 {own} · 전체 규칙 {common}")


def p_cert_expiry(ctx: Ctx, params: dict) -> Result:
    from app.models.check_definitions import DeepCheckResult

    row = (ctx.db.query(DeepCheckResult)
           .filter(DeepCheckResult.cluster_id == ctx.cluster.id, DeepCheckResult.check_type == "cert_expiry")
           .order_by(DeepCheckResult.checked_at.desc()).first())
    if row is None:
        return R("pending", "인증서 만료 점검 결과 없음 — 운영 점검에서 실행")
    d = row.details or {}
    days = d.get("min_residual_days")
    try:
        days = float(days) if days is not None else None
    except (TypeError, ValueError):
        days = None
    when = row.checked_at.strftime("%m-%d %H:%M") if row.checked_at else ""
    if days is None:
        st = getattr(row.status, "value", row.status)
        return R({"healthy": "pass", "warning": "warn", "critical": "fail"}.get(st, "pending"),
                 f"{row.message or '결과'} ({when})")
    warn_d, fail_d = float(params.get("warn_days") or 30), float(params.get("fail_days") or 7)
    ev = f"최소 {int(days)}일 남음 ({when})"
    return R("fail" if days < fail_d else "warn" if days < warn_d else "pass", ev)


def _firing(ctx: Ctx):
    from app.models.alert_event import AlertEvent

    return ctx.db.query(AlertEvent).filter(AlertEvent.cluster_id == ctx.cluster.id, AlertEvent.status == "firing")


def p_critical_alerts(ctx: Ctx, params: dict) -> Result:
    from app.models.alert_event import AlertEvent

    rows = _firing(ctx).filter(AlertEvent.severity == "critical", AlertEvent.acked.is_(False)).all()
    if not rows:
        return R("pass", "0건")
    names = sorted({r.alertname for r in rows})
    return R("fail", f"미확인 위험 {len(rows)}건 ({', '.join(names[:4])}{' …' if len(names) > 4 else ''})")


def p_config_drift(ctx: Ctx, params: dict) -> Result:
    from app.models.alert_event import AlertEvent

    rows = _firing(ctx).filter(AlertEvent.alertname == "ServiceConfigDrift").all()
    if not rows:
        return R("pass", "기준과 다른 노드 알람 0")
    nodes = sorted({r.resource for r in rows if r.resource})
    return R("warn", f"드리프트 알람 {len(rows)}건", [{"name": n, "value": "기준과 다름"} for n in nodes])


def p_efficiency_policy(ctx: Ctx, params: dict) -> Result:
    from app.models.k8s_efficiency import K8sNamespacePolicy

    rows = ctx.db.query(K8sNamespacePolicy).filter(K8sNamespacePolicy.cluster_id == ctx.cluster.id).all()
    rs = sum(1 for r in rows if r.auto_rightsize)
    qe = sum(1 for r in rows if r.quota_elastic)
    if not (rs or qe):
        return R("warn", "자동화를 켠 네임스페이스 없음")
    return R("pass", f"NS {rs}개 자동 rightsizing · 쿼터 탄력 {qe}")


def p_llm_ops(ctx: Ctx, params: dict) -> Result:
    from app.services.llm_ops.settings import get_settings

    s = get_settings(ctx.db)
    auto = s.get("auto_analyze") != "off"
    rep = bool(s.get("report_enabled"))
    ev = f"자동 진단 {'켜짐' if auto else '꺼짐'} · 리포트 {s.get('report_cron') if rep else '꺼짐'}"
    return R("pass" if auto and rep else "warn", ev)


def p_daily_report(ctx: Ctx, params: dict) -> Result:
    from sqlalchemy import func

    from app.models.k8s_efficiency import K8sNsDailyReport

    last = ctx.db.query(func.max(K8sNsDailyReport.report_date)).filter(
        K8sNsDailyReport.cluster_id == ctx.cluster.id).scalar()
    if last is None:
        return R("warn", "일일 리포트 롤업 없음")
    age = (datetime.utcnow().date() - last).days
    ok = age <= int(params.get("max_age_days") or 2)
    return R("pass" if ok else "warn", f"마지막 롤업 {last.isoformat()} ({age}일 전)")


# ── 노드 판정기 ────────────────────────────────────────────────────────────────

def _no_api(err: Optional[str]) -> Result:
    return R("pending", err or "K8S 노드 정보를 읽지 못함")


def p_node_spec(ctx: Ctx, params: dict) -> Result:
    api, err = ctx.api_nodes()
    if not api:
        return _no_api(err)
    idx = _spec_index(ctx.db, ctx.cluster.id)
    if not idx:
        return R("pending", "이 클러스터 노드 서버 스펙 등록 없음")
    tol = float(params.get("mem_tolerance_pct") or 10) / 100
    bad: list[dict[str, str]] = []
    missing = []
    for node in sorted(api):
        spec = _find(idx, node)
        if spec is None:
            missing.append(node)
            continue
        cpu, mem = parse_cpu(api[node].get("cpu")), parse_mem_gib(api[node].get("memory"))
        want_cpu = spec.cpu_threads or spec.cpu_cores
        diffs = []
        if want_cpu and cpu is not None and int(cpu) != int(want_cpu):
            diffs.append(f"CPU {int(cpu)} (설계 {want_cpu})")
        if spec.memory_gb and mem is not None and abs(mem - spec.memory_gb) > spec.memory_gb * tol:
            diffs.append(f"메모리 {mem:.0f}Gi (설계 {spec.memory_gb}G)")
        if diffs:
            bad.append({"name": node, "value": " · ".join(diffs)})
    for n in missing:
        bad.append({"name": n, "value": "스펙 미등록"})
    if not bad:
        return R("pass", f"{len(api)}대 모두 설계와 같음")
    mismatch = len(bad) - len(missing)
    ev = f"{len(api)}대 중 " + " · ".join(p for p in (f"{mismatch}대 설계와 다름" if mismatch else "",
                                                     f"{len(missing)}대 스펙 미등록" if missing else "") if p)
    return R("warn", ev, bad)


def p_node_ip(ctx: Ctx, params: dict) -> Result:
    api, err = ctx.api_nodes()
    if not api:
        return _no_api(err)
    pfx = cluster_prefixes(ctx.db, ctx.cluster.id)
    if not pfx:
        return R("pending", "이 클러스터 DC 구간 Prefix 없음 — IPAM 먼저 등록")
    purposes = params.get("purposes") or []
    nets = []
    for cidr, purpose in pfx:
        if purposes and purpose not in purposes:
            continue
        try:
            nets.append(ipaddress.ip_network(cidr, strict=False))
        except ValueError:
            continue
    bad = []
    for node in sorted(api):
        ip = api[node].get("internal_ip")
        try:
            addr = ipaddress.ip_address(ip) if ip else None
        except ValueError:
            addr = None
        if addr is None:
            bad.append({"name": node, "value": "InternalIP 없음"})
        elif not any(addr in n for n in nets):
            bad.append({"name": node, "value": f"{ip} 대역 밖"})
    if not bad:
        return R("pass", f"{len(api)}대 모두 대역 안 ({', '.join(str(n) for n in nets[:3])})")
    return R("fail", f"{len(api)}대 중 {len(bad)}대 대역 밖", bad)


def p_node_dc(ctx: Ctx, params: dict) -> Result:
    from app.models.infra_node import InfraNode

    api, err = ctx.api_nodes()
    if not api:
        return _no_api(err)
    idx = _spec_index(ctx.db, ctx.cluster.id)
    infra: dict[str, Any] = {}
    for r in ctx.db.query(InfraNode).filter(InfraNode.cluster_id == ctx.cluster.id).all():
        if r.hostname:
            infra.setdefault(r.hostname.lower(), r)
            infra.setdefault(_short(r.hostname), r)
    bad = []
    for node in sorted(api):
        spec, inf = _find(idx, node), _find(infra, node)
        if not ((spec and spec.device_id) or (inf and inf.device_id)):
            bad.append({"name": node, "value": "장비 미연결" if (spec or inf) else "미등록"})
    if not bad:
        return R("pass", f"{len(api)}대 모두 DC 장비 연결")
    return R("warn", f"{len(api)}대 중 {len(bad)}대 DC 미연결", bad)


_INSPECT_STATUS = {"pass": "pass", "warn": "warn", "fail": "fail", "error": "warn", "skip": "na"}
_ORDER = {"fail": 4, "warn": 3, "pending": 2, "pass": 1, "na": 0}


def _combine(findings: list[dict[str, Any]]) -> Result:
    if not findings:
        return R("pending", "해당 검사 결과 없음")
    worst = "na"
    nodes: dict[str, str] = {}
    msgs = []
    for f in findings:
        st = _INSPECT_STATUS.get(f.get("status"), "pending")
        if _ORDER[st] > _ORDER[worst]:
            worst = st
        if st in ("warn", "fail"):
            msgs.append(f.get("message") or f.get("check_id"))
            for n in f.get("nodes") or []:
                nodes.setdefault(n, f.get("check_id") or "")
    if worst in ("pass", "na"):
        return R(worst, " · ".join(f.get("message") or "" for f in findings[:2]).strip(" ·") or "통과")
    return R(worst, " · ".join(m for m in msgs[:3] if m), [{"name": n, "value": v} for n, v in sorted(nodes.items())])


def p_node_inspector(ctx: Ctx, params: dict, node_mode: Optional[str] = None) -> Result:
    from app.models.node_inspector import NodeInspectRun
    from app.services.node_inspector import checks as C
    from app.services.node_inspector import evaluate as E
    from app.services.node_inspector import service as NSVC
    from app.services.node_inspector.settings import get_settings

    ids = [str(i) for i in (params.get("inspector_checks") or [])]
    if not ids:
        return R("pending", "params.inspector_checks 비어 있음")
    defs = [d for d in C.load_checks(ctx.db, ctx.cluster.id) if d["check_id"] in ids and d["enabled"]]
    if not defs:
        return R("na", f"노드 검사 꺼짐 ({', '.join(ids)})")
    mode = node_mode if node_mode in ("prejoin", "regular", "preupgrade") else "regular"
    if params.get("live") and all(set(d["sources"]) <= {"api", "agent"} for d in defs):
        facts, api_err, _ = ctx.node_facts()
        if not facts:
            return _no_api(api_err)
        cfg = get_settings(ctx.db)
        targets = sorted(facts)
        findings = [f for f in E.evaluate(facts, defs, NSVC._ctx(cfg, facts, targets, {}))
                    if f["check_id"] in ids]
        return _combine(findings)
    run = (ctx.db.query(NodeInspectRun)
           .filter(NodeInspectRun.cluster_id == ctx.cluster.id, NodeInspectRun.mode == mode,
                   NodeInspectRun.status == "done")
           .order_by(NodeInspectRun.started_at.desc()).first())
    label = {"prejoin": "노드 추가 전", "regular": "정기 점검", "preupgrade": "업그레이드 전"}[mode]
    if run is None:
        return R("pending", f"K8S 인스펙터 노드 보기 「{label}」 실행 필요")
    max_age = int(params.get("max_age_hours") or 0)
    if max_age and run.finished_at and datetime.utcnow() - run.finished_at > timedelta(hours=max_age):
        return R("pending", f"K8S 인스펙터 노드 보기 「{label}」 #{run.seq} 이 {max_age}시간보다 오래됨 — 다시 실행")
    ctx.log("info", f"K8S 인스펙터 노드 보기 「{label}」 #{run.seq} 결과를 읽음")
    res = _combine([f for f in (run.findings or []) if f.get("check_id") in ids])
    res["evidence"] = f"#{run.seq} " + res["evidence"]
    return res


def p_node_sysctl_min(ctx: Ctx, params: dict) -> Result:
    facts, _, agent_err = ctx.node_facts()
    mins: dict[str, Any] = params.get("min") or {}
    if not mins:
        return R("pending", "params.min 비어 있음")
    agents = {n: f["agent"] for n, f in facts.items() if f.get("agent")}
    if not agents:
        return R("pending", agent_err or "노드 에이전트 보고 없음")
    bad = []
    unknown = 0
    for node, ag in sorted(agents.items()):
        for param, want in mins.items():
            cur = ((ag.get("params") or {}).get(param) or {}).get("runtime")
            try:
                ok = float(cur) >= float(want)
            except (TypeError, ValueError):
                unknown += 1
                continue
            if not ok:
                bad.append({"name": node, "value": f"{param}={cur} (기준 ≥ {want})"})
    if unknown and not bad and unknown >= len(agents) * len(mins):
        return R("pending", "에이전트가 이 파라미터를 보고하지 않음 — OS 파라미터 감시 규칙에 추가")
    if bad:
        return R("warn", f"{len(agents)}대 중 {len({b['name'] for b in bad})}대 기준 미달", bad)
    return R("pass", f"{len(agents)}대 기준 충족 ({', '.join(f'{k}≥{v}' for k, v in mins.items())})")


PROBES: dict[str, Callable[..., Result]] = {
    "dc_inventory.prefix": p_dc_prefix,
    "architecture_docs.exists": p_arch_docs,
    "tenants.binding": p_tenant_binding,
    "alarm_requests.done": p_alarm_requests,
    "work_guide.tagged": p_work_guide,
    "node_inspector.prejoin": p_prejoin,
    "service_config.applied": p_service_config_applied,
    "k8s_rbac.applied": p_rbac_applied,
    "common_services.link": p_common_link,
    "manager.apps": p_manager_apps,
    "ops_check.summary": p_ops_check,
    "check_matrix.cron": p_check_cron,
    "alert_notify_rule.exists": p_notify_rule,
    "checker.cert_expiry": p_cert_expiry,
    "alert_event.firing": p_critical_alerts,
    "service_config.drift": p_config_drift,
    "k8s_efficiency.policy": p_efficiency_policy,
    "llm_ops.settings": p_llm_ops,
    "daily_report.enabled": p_daily_report,
    "node.spec": p_node_spec,
    "node.ip": p_node_ip,
    "node.dc": p_node_dc,
    "node.inspector": p_node_inspector,
    "node.sysctl_min": p_node_sysctl_min,
}


def run_probe(ctx: Ctx, check: Any) -> Result:
    """항목 1개 판정 — 어떤 예외도 「대기」 + 사유로 바꾼다."""
    fn = PROBES.get(check.probe or "")
    if fn is None:
        return R("pending", f"알 수 없는 판정기 {check.probe}")
    try:
        if fn is p_node_inspector:
            return fn(ctx, dict(check.params or {}), check.node_mode)
        return fn(ctx, dict(check.params or {}))
    except Exception as e:  # noqa: BLE001
        ctx.db.rollback()
        msg = getattr(e, "detail", None) or str(e)
        _log.info("lifecycle probe %s failed: %s", check.probe, str(msg)[:200])
        return R("pending", f"판정 실패: {str(msg)[:300]}")
