"""AI 진단 — signal → (근거 검색) → LLM 이슈 묶기·조치 가이드 → 검증 → 이슈 upsert.

안전장치
- 분석 전용: 어떤 명령도 실행하지 않는다. 가이드 단계의 ``kind``(확인|변경)는 LLM 이 붙인 값을 믿지 않고
  ``classify_command`` 가 명령 문자열로 다시 정한다. 변경 단계는 화면에서 콘솔 이동만 준다.
- LLM 이 없거나 응답이 깨지면 규칙 기반 이슈(group 1개 = 이슈 1개, 런북 확인 명령)로 폴백하고 ``degraded`` 로 표시한다.
- LLM 이 묶지 않은 group 도 규칙 이슈로 남긴다 — 신호가 조용히 사라지지 않게.
- 이슈 fingerprint 는 signal group(결정적)에서 나온다.
"""
from __future__ import annotations

import json
import re
from datetime import datetime
from typing import Any, Optional

from sqlalchemy.orm import Session

from app.models.llm_ops import LlmOpsFinding
from app.services.llm_ops import collector as C
from app.services.llm_ops.runlog import RunLog, fmt_llm_line, llm_meta

READ_VERBS = re.compile(
    r"^\s*(sudo\s+)?("
    r"kubectl\s+(get|describe|logs|top|explain|api-resources|version|auth\s+can-i|events)\b"
    r"|etcdctl\s+(endpoint\s+(status|health)|member\s+list|alarm\s+list|get|version|check\s+perf)\b"
    r"|cilium\s+(status|bpf\s+\S+\s+list|endpoint\s+list|service\s+list|config\s+view|monitor|version)\b"
    r"|(systemctl\s+(status|is-active|is-enabled|show|cat)|journalctl|cat|head|tail|less|grep|egrep|ls|df|du|free|"
    r"uptime|top|ps|ss|netstat|ip\s+(a|addr|route|link|-s)|sysctl\s+(-a|-n|[a-z_.]+$)|uname|lsblk|dmesg|crictl\s+"
    r"(ps|images|inspect|logs|info|stats)|helm\s+(list|status|get|history)|curl\s+(-s\S*\s+)?(-k\s+)?https?://\S+"
    r"(\s*$|\s*\|)|nslookup|dig|ping|chronyc|timedatectl|stat|find|wc|nvidia-smi|mount|findmnt|openssl\s+x509)\b)",
    re.I,
)
CHANGE_HINT = re.compile(
    r"(\bdelete\b|\bapply\b|\bpatch\b|\bscale\b|\bedit\b|\bdrain\b|\bcordon\b|\btaint\b|\blabel\b|\bannotate\b"
    r"|\brollout\s+restart\b|\bdefrag\b|\bcompact\b|\brestart\b|\bstop\b|\bstart\b|\brm\b|\bmv\b|\bcp\b|>|"
    r"\bsysctl\s+-w\b|\bswapoff\b|\bkill\b|\bset\b|\bput\b|\breplace\b)",
    re.I,
)


FINDINGS_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {"findings": {"type": "array", "items": {
        "type": "object",
        "properties": {
            "key": {"type": "string"}, "groups": {"type": "array", "items": {"type": "string"}},
            "severity": {"type": "string", "enum": ["critical", "warning", "info"]},
            "title": {"type": "string"}, "summary": {"type": "string"}, "root_cause": {"type": "string"},
            "steps": {"type": "array", "items": {"type": "object", "properties": {
                "text": {"type": "string"}, "command": {"type": "string"}}, "required": ["text"]}},
            "citations": {"type": "array", "items": {"type": "integer"}},
            "confidence": {"type": "number"},
        },
        "required": ["key", "severity", "title", "steps"],
    }}},
    "required": ["findings"],
}


def classify_command(command: str) -> str:
    """명령 문자열 → ``check``(읽기 전용) | ``change``. 판단이 서지 않으면 보수적으로 change."""
    cmd = (command or "").strip()
    if not cmd:
        return "check"
    for part in re.split(r"\s*(?:&&|;|\|\|)\s*", cmd):
        head = part.split("|", 1)[0]
        if not READ_VERBS.match(head) or CHANGE_HINT.search(head):
            return "change"
    return "check"


def console_for(command: str, cluster_id: Any) -> Optional[str]:
    c = (command or "").strip().lower()
    if not c:
        return None
    if c.startswith("etcdctl") or " etcdctl " in c:
        return "/etcdctl"
    if c.startswith("cilium") or c.startswith("hubble"):
        return "/cilium-trace"
    if c.startswith("kubectl"):
        return f"/manager/clusters/{cluster_id}/manage"
    return "/bulk-exec"


def extract_json(text: str) -> Optional[dict[str, Any]]:
    t = (text or "").strip()
    m = re.search(r"```(?:json)?\s*(\{.*\})\s*```", t, re.S)
    if m:
        t = m.group(1)
    start, end = t.find("{"), t.rfind("}")
    if start < 0 or end <= start:
        return None
    try:
        obj = json.loads(t[start:end + 1])
    except (ValueError, TypeError):
        return None
    return obj if isinstance(obj, dict) else None


def _steps(raw_steps: Any, cluster_id: Any) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for s in (raw_steps if isinstance(raw_steps, list) else [])[:10]:
        if isinstance(s, str):
            s = {"text": s, "command": ""}
        if not isinstance(s, dict):
            continue
        text = str(s.get("text") or "").strip()[:600]
        cmd = str(s.get("command") or "").strip()[:800]
        if not (text or cmd):
            continue
        kind = classify_command(cmd)
        out.append({"kind": kind, "text": text or cmd, "command": cmd,
                    "console": console_for(cmd, cluster_id) if cmd else None})
    # 확인 단계를 변경 단계보다 앞에(LLM 순서가 섞여도)
    return sorted(out, key=lambda s: 0 if s["kind"] == "check" else 1)


def rule_findings(signals: list[dict[str, Any]], cluster_id: Any) -> list[dict[str, Any]]:
    """LLM 없이 만드는 이슈 — group 1개 = 이슈 1개, 확인 명령은 런북·노드 인스펙터 정의에서."""
    out = []
    for g, items in C.groups(signals).items():
        top = max(items, key=lambda s: C.SEV_RANK.get(s["severity"], 0))
        steps = []
        for chk in (top.get("checks") or [])[:3]:
            steps.append({"text": chk.get("description") or "확인", "command": chk.get("command") or ""})
        if top.get("hint"):
            steps.append({"text": str(top["hint"])[:600], "command": ""})
        out.append({
            "groups": [g], "severity": top["severity"],
            "title": top["title"] if len(items) == 1 else f"{top['title']} 외 {len(items) - 1}건",
            "summary": top["message"] or None, "root_cause": None,
            "steps": _steps(steps, cluster_id), "citations": [], "confidence": None, "degraded": True,
        })
    return out


def llm_findings(obj: dict[str, Any], signals: list[dict[str, Any]], citations: list[dict[str, Any]],
                 cluster_id: Any) -> tuple[list[dict[str, Any]], set[str]]:
    """LLM JSON → 검증된 이슈 목록, 그리고 다룬 group 집합. 모르는 group 은 버린다."""
    known = set(C.groups(signals))
    covered: set[str] = set()
    out = []
    for f in (obj.get("findings") if isinstance(obj.get("findings"), list) else [])[:40]:
        if not isinstance(f, dict):
            continue
        gs = [g for g in ([f.get("key")] + list(f.get("groups") or [])) if isinstance(g, str) and g in known]
        gs = [g for g in dict.fromkeys(gs) if g not in covered]
        if not gs:
            continue
        covered.update(gs)
        sev = f.get("severity") if f.get("severity") in C.SEV_RANK else None
        sig_sev = max((C.SEV_RANK[s["severity"]] for s in signals if s["group"] in gs), default=2)
        # LLM 이 심각도를 낮춰 말해도 신호의 최고 심각도 아래로 내리지 않는다.
        sev_rank = max(C.SEV_RANK.get(sev or "", 0), sig_sev)
        sev = next(k for k, v in C.SEV_RANK.items() if v == sev_rank)
        cites = []
        for n in (f.get("citations") or [])[:6]:
            try:
                idx = int(n) - 1
            except (TypeError, ValueError):
                continue
            if 0 <= idx < len(citations):
                cites.append(citations[idx])
        try:
            conf = max(0.0, min(1.0, float(f.get("confidence"))))
        except (TypeError, ValueError):
            conf = None
        out.append({
            "groups": gs, "severity": sev, "title": str(f.get("title") or gs[0])[:300],
            "summary": str(f.get("summary") or "")[:4000] or None,
            "root_cause": str(f.get("root_cause") or "")[:4000] or None,
            "steps": _steps(f.get("steps"), cluster_id), "citations": cites, "confidence": conf, "degraded": False,
        })
    return out, covered


def upsert(db: Session, cluster_id: Any, drafts: list[dict[str, Any]], signals: list[dict[str, Any]],
           run_id: Any) -> dict[str, int]:
    now = datetime.utcnow()
    stats = {"new": 0, "updated": 0, "reopened": 0}
    by_group = C.groups(signals)
    for d in drafts:
        fp = C.fingerprint(cluster_id, sorted(d["groups"])[0])
        evidence = [{"source": s["source"], "group": s["group"], "ref": s["ref"], "severity": s["severity"],
                     "title": s["title"], "message": s["message"], "at": s.get("at")}
                    for g in d["groups"] for s in by_group.get(g, [])][:30]
        row = (db.query(LlmOpsFinding).filter(LlmOpsFinding.cluster_id == cluster_id,
                                              LlmOpsFinding.fingerprint == fp).first())
        if row is None:
            row = LlmOpsFinding(cluster_id=cluster_id, fingerprint=fp, first_seen=now, occurrences=1, state="open")
            db.add(row)
            stats["new"] += 1
        else:
            row.occurrences = int(row.occurrences or 0) + 1
            if row.state == "resolved":
                row.state = "open"
                row.resolved_at = None
                stats["reopened"] += 1
            else:
                stats["updated"] += 1
        # 규칙 이슈가 LLM 이슈를 덮지 않게 — 이미 LLM 본문이 있으면 심각도·근거만 갱신.
        if not (d["degraded"] and row.id is not None and row.degraded is False and row.guide_steps):
            row.title = d["title"]
            row.summary = d["summary"]
            row.root_cause = d["root_cause"]
            row.guide_steps = d["steps"]
            row.citations = d["citations"]
            row.confidence = d["confidence"]
            row.degraded = d["degraded"]
        row.severity = d["severity"]
        row.evidence = evidence
        row.last_seen = now
        row.last_run_id = run_id
    db.commit()
    return stats


_CITE_LABEL = {"wiki_page": "위키 페이지", "wiki_chunk": "원문 청크", "work_guide": "작업 가이드", "ops_note": "운영 노트"}
_MODE_LABEL = {"hybrid": "하이브리드", "vector": "벡터", "keyword": "키워드"}


def retrieval_line(citations: list[dict[str, Any]], stats: dict[str, Any]) -> str:
    """근거 검색 결과 한 줄 — 종류별 건수 + 검색 방식(벡터·키워드 후보 수). 임베딩 실패도 드러낸다."""
    mode = _MODE_LABEL.get(stats.get("mode") or "", stats.get("mode") or "")
    by_type: dict[str, int] = {}
    for c in citations:
        by_type[c["source_type"]] = by_type.get(c["source_type"], 0) + 1
    head = (" · ".join(f"{_CITE_LABEL.get(t, t)} {n}" for t, n in by_type.items()) if citations
            else "근거 없음")
    tail = f"{mode} 검색 — 벡터 후보 {stats.get('vector', 0)} · 키워드 후보 {stats.get('keyword', 0)}"
    if stats.get("embed_ok") is False:
        tail += " · 임베딩 실패(키워드만)" if stats.get("mode") == "hybrid" else " · 임베딩 실패"
    return f"{head} ({tail})"


async def analyze_cluster(db: Session, cluster, rl: RunLog, *, opts: Optional[dict[str, Any]] = None) -> dict[str, Any]:
    from app.services import rag_service
    from app.services.llm import llm_service
    from app.services.llm.prompts import wrap_untrusted
    from app.services.llm_ops.settings import get_settings

    cfg = {**get_settings(db), **{k: v for k, v in (opts or {}).items() if v is not None}}
    with rl.stage("collect", "점검 결과 수집"):
        snap = C.collect(db, cluster, window_hours=int(cfg["window_hours"]), min_severity=cfg["min_severity"],
                         max_signals=int(cfg["max_signals"]), sources=cfg.get("sources"), log=rl.log)
        groups = C.groups(snap.signals)
        rl.info(f"이상 signal {len(snap.signals)}건 · 묶음 {len(groups)}개"
                + (f" · 상한 초과로 {snap.dropped}건 제외" if snap.dropped else ""))
    if not snap.signals:
        rl.info(f"최근 {snap.window_hours}시간 동안 {cfg['min_severity']} 이상 결과가 없습니다.")
        return {"signals": 0, "groups": 0, "findings": 0, "new": 0, "updated": 0, "reopened": 0, "degraded": False,
                "citations": 0, "counts": snap.counts}

    citations: list[dict[str, Any]] = []
    if cfg["use_wiki"] and int(cfg["rag_k"]) > 0:
        with rl.stage("retrieve", "근거 문서 검색"):
            query = " ".join(dict.fromkeys(s["title"] for s in snap.signals[:12]))[:500]
            rstats: dict[str, Any] = {}
            citations = await rag_service.retrieve(db, query, k=int(cfg["rag_k"]),
                                                   source_types=["wiki_page", "wiki_chunk", "work_guide", "ops_note"],
                                                   stats=rstats)
            rl.info(retrieval_line(citations, rstats))
            if citations:
                rl.info("근거: " + " · ".join(c["title"][:60] for c in citations[:4]))

    result = None
    drafts: list[dict[str, Any]] = []
    with rl.stage("llm", "LLM 분석"):
        prompt = (
            f"클러스터: {cluster.name}\n최근 {snap.window_hours}시간 점검 결과 중 이상 signal 을 group 별로 정리했다.\n"
            "같은 원인으로 보이는 group 은 하나의 finding 으로 묶고, 각 finding 의 key 는 반드시 아래 group 값 중 하나로 써라.\n\n"
            + wrap_untrusted("점검 signal", C.prompt_block(snap.signals))
            + ("\n\n" + rag_service.build_reference_block(citations) if citations else "")
        )
        from app.services.tenant_concurrency import owner_tenant
        from app.services.llm.service import llm_tenant_context
        from app.services.tenant_scope import llm_tenant_dict

        try:
            tenant = llm_tenant_dict(owner_tenant(db, cluster.id))
        except Exception:  # noqa: BLE001
            tenant = None
        with llm_tenant_context(tenant):
            result = await llm_service.chat_for_purpose("ops_findings", prompt,
                                                        options={"temperature": 0.1, "json_schema": FINDINGS_SCHEMA}, db=db)
        rl.log("llm", fmt_llm_line("ops_findings", result))
        rl.run.llm = llm_meta(result)
        covered: set[str] = set()
        if result.status == "ok":
            obj = extract_json(result.text)
            if obj is None:
                rl.warn("LLM 응답이 JSON 형식이 아니어서 규칙 기반으로 이슈를 만듭니다.")
            else:
                drafts, covered = llm_findings(obj, snap.signals, citations, cluster.id)
                rl.info(f"LLM 이슈 {len(drafts)}건 (묶은 group {len(covered)}/{len(groups)})")
        else:
            rl.warn(f"LLM 을 쓸 수 없어 규칙 기반으로 이슈를 만듭니다 ({result.error or result.status}).")
        rest = [s for s in snap.signals if s["group"] not in covered]
        if rest:
            extra = rule_findings(rest, cluster.id)
            if drafts:
                rl.info(f"LLM 이 다루지 않은 group {len(extra)}개는 규칙 이슈로 남깁니다.")
            drafts += extra

    with rl.stage("save", "이슈 저장"):
        stats = upsert(db, cluster.id, drafts, snap.signals, rl.run.id)
        cmds = [s for d in drafts for s in d["steps"] if s.get("command")]
        changes = sum(1 for s in cmds if s["kind"] == "change")
        rl.info(f"명령 {len(cmds)}개 분류 — 확인 {len(cmds) - changes} · 변경 {changes}(실행하지 않음, 복사·콘솔 이동만)")
        rl.info(f"이슈 {len(drafts)}건 — 신규 {stats['new']} · 갱신 {stats['updated']} · 재발 {stats['reopened']}")
    degraded = all(d["degraded"] for d in drafts) if drafts else False
    return {"signals": len(snap.signals), "groups": len(groups), "findings": len(drafts), **stats,
            "degraded": degraded, "citations": len(citations), "counts": snap.counts,
            "critical": sum(1 for d in drafts if d["severity"] == "critical"),
            "warning": sum(1 for d in drafts if d["severity"] == "warning")}


async def execute_analysis(db: Session, cluster_id, run_id, emit=None, *, opts: Optional[dict] = None):
    """run 1건 끝까지 — 화면(SSE)·Celery 공용. 실패도 run 에 남긴다."""
    from app.models.cluster import Cluster
    from app.models.llm_ops import LlmOpsRun
    from app.services.sse import noop_emit

    run = db.get(LlmOpsRun, run_id)
    rl = RunLog(db, run, emit or noop_emit)
    cluster = db.get(Cluster, cluster_id)
    if cluster is None:
        rl.error("클러스터가 삭제됐습니다.")
        return rl.finish("failed", error="cluster_not_found")
    rl.info(f"{cluster.name} AI 진단 시작 ({run.trigger}) — 분석 전용, 클러스터를 바꾸지 않습니다.")
    try:
        summary = await analyze_cluster(db, cluster, rl, opts=opts)
    except Exception as e:  # noqa: BLE001
        db.rollback()
        rl.error(f"분석 실패: {e}")
        return rl.finish("failed", error=str(e)[:500])
    status = "partial" if summary.get("degraded") else "succeeded"
    return rl.finish(status, summary=summary)
