"""Cilium 운영 판정기 — Python EXECUTOR 의 내장 판정기(``cilium.*``). 전부 조회만 한다.

두 길로 읽는다.
- K8S API GET : DaemonSet·파드·``cilium-config``·CiliumNode·CiliumEndpoint·CiliumNetworkPolicy.
- 에이전트 안 조회 명령(파드 exec) : 고정 스크립트 하나로 상태·노드 간 연결·메트릭·BGP 를 한 번에 받아 한 실행 동안
  나눠 쓴다(항목마다 다시 접속하지 않는다). ``pods/exec`` 권한이 없으면 노드별 사유가 결과에 남는다.

Cilium DaemonSet 이 없는 클러스터는 「해당 없음」 — 다른 CNI 를 쓰는 클러스터의 DAY3 실행이 오류로 덮이지 않게.
예외는 ``lifecycle.probes.run_probe`` 가 사유로 바꾼다.
"""
from __future__ import annotations

import ipaddress
import json
from concurrent.futures import as_completed
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Optional
from urllib.parse import quote

from app.services import command_trace
from app.services.inspector.executors import K8sGetError, k8s_fetch
from app.services.number_format import fmt_num

Result = dict[str, Any]
Bad = list[dict[str, str]]

# 표식 줄로 시작하는 것은 구간을 나누는 목적 외에, kubernetes 클라이언트가 JSON 응답을 파이썬 dict 문자열로
# 바꿔 버리는 동작(``stream`` + ``_preload_content``)을 피하려는 것이다. 1.14 이하는 바이너리 이름이 ``cilium``.
_MARK = "@@PEP "
AGENT_SCRIPT = (
    "c=$(command -v cilium-dbg || command -v cilium); "
    f"echo '{_MARK}status'; $c status -o json 2>/dev/null; "
    f"echo; echo '{_MARK}health'; cilium-health status -o json 2>/dev/null; "
    f"echo; echo '{_MARK}metrics'; $c metrics list -o json -p 'bpf_map_pressure|drop_count_total|forward_count_total' 2>/dev/null; "
    f"echo; echo '{_MARK}bgp'; $c bgp peers -o json 2>/dev/null; "
    f"echo; echo '{_MARK}end'"
)


def _r(status: str, evidence: str, nodes: Optional[Bad] = None) -> Result:
    return {"status": status, "evidence": evidence[:1000], "nodes": (nodes or [])[:200]}


def _row(name: str, value: str) -> dict[str, str]:
    return {"name": name, "value": value[:200]}


def _time(raw: Optional[str]) -> Optional[datetime]:
    return datetime.fromisoformat(raw.replace("Z", "+00:00")) if raw else None


def _csv(raw: Any) -> list[str]:
    parts = raw if isinstance(raw, list) else str(raw or "").split(",")
    return [str(p).strip() for p in parts if str(p).strip()]


def parse_agent_output(text: str) -> dict[str, Any]:
    """구간별 JSON. 비었거나 JSON 이 아닌 구간은 None(그 명령이 실패했거나 이 버전에 없음)."""
    sections: dict[str, list[str]] = {}
    cur: Optional[list[str]] = None
    for line in text.splitlines():
        if line.startswith(_MARK):
            cur = sections.setdefault(line[len(_MARK):].strip(), [])
        elif cur is not None:
            cur.append(line)
    out: dict[str, Any] = {}
    for name in ("status", "health", "metrics", "bgp"):
        try:
            out[name] = json.loads("\n".join(sections.get(name) or []))
        except ValueError:
            out[name] = None
            continue
        if out[name] is None and name in ("metrics", "bgp"):  # Go 의 빈 목록은 null 로 나온다
            out[name] = []
    return out


class Cilium:
    """한 실행에서 나눠 쓰는 조회 결과."""

    def __init__(self, ctx: Any, params: dict) -> None:
        from app.routers import k8s_resources as KR

        self.name = ctx.cluster.name
        self.ns = str(params.get("namespace") or "kube-system")
        self.ds_name = str(params.get("daemonset") or "cilium")
        self.api = KR._api_client(ctx.cluster)
        self._cache: dict[str, Any] = {}

    def get(self, path: str) -> Any:
        """GET — 404 는 None, 그 밖의 실패는 K8sGetError."""
        if path not in self._cache:
            try:
                self._cache[path] = k8s_fetch(self.api, self.name, path, 30)
            except K8sGetError as e:
                if e.status != 404:
                    raise
                self._cache[path] = None
        return self._cache[path]

    def items(self, path: str) -> list[dict]:
        return (self.get(path) or {}).get("items") or []

    def daemonset(self) -> Optional[dict]:
        return self.get(f"/apis/apps/v1/namespaces/{self.ns}/daemonsets/{self.ds_name}")

    def config(self) -> dict[str, str]:
        return (self.get(f"/api/v1/namespaces/{self.ns}/configmaps/cilium-config") or {}).get("data") or {}

    def pods_of(self, workload: dict) -> list[dict]:
        labels = ((workload.get("spec") or {}).get("selector") or {}).get("matchLabels") or {}
        sel = quote(",".join(f"{k}={v}" for k, v in sorted(labels.items())), safe="")
        return self.items(f"/api/v1/namespaces/{self.ns}/pods?labelSelector={sel}")

    def agent_pods(self) -> list[dict]:
        return self.pods_of(self.daemonset() or {})

    def pod_network_pods(self) -> list[dict]:
        """파드 IP 를 쓰는 살아 있는 파드(hostNetwork·끝난 파드 제외)."""
        return [p for p in self.items("/api/v1/pods")
                if not p["spec"].get("hostNetwork") and p["spec"].get("nodeName")
                and p["status"].get("phase") not in ("Succeeded", "Failed")]

    def agents(self, params: dict) -> dict[str, dict[str, Any]]:
        """{노드: 구간별 JSON | {"error": 사유}} — 첫 호출 때만 모든 에이전트에서 조회한다."""
        if "agents" not in self._cache:
            timeout = int(params.get("timeout") or 20)
            pods = {p["spec"].get("nodeName") or p["metadata"]["name"]: p for p in self.agent_pods()}
            out: dict[str, dict[str, Any]] = {}
            workers = max(1, min(int(params.get("parallel") or 8), len(pods) or 1))
            with command_trace.ContextThreadPoolExecutor(max_workers=workers) as pool:
                futs = {pool.submit(self._exec, p, timeout): n for n, p in pods.items()}
                for fut in as_completed(futs):
                    out[futs[fut]] = fut.result()
            self._cache["agents"] = out
        return self._cache["agents"]

    def _exec(self, pod: dict, timeout: int) -> dict[str, Any]:
        from kubernetes import client as k8s_client

        from app.services.kubectl_exec import safe_pod_exec

        if pod["status"].get("phase") != "Running":
            return {"error": f"에이전트 파드 {pod['status'].get('phase')}"}
        # ``stream`` 은 실행 동안 ApiClient.request 를 바꿔치기한다 — 공유 클라이언트를 여러 스레드가 쓰면
        # 다른 GET 이 websocket 으로 나가므로 접속마다 새 클라이언트를 만든다.
        v1 = k8s_client.CoreV1Api(k8s_client.ApiClient(self.api.configuration))
        text, failed = safe_pod_exec(v1, self.ns, pod["metadata"]["name"], ["sh", "-c", AGENT_SCRIPT],
                                     container="cilium-agent", timeout=timeout)
        return {"error": failed["reason"]} if failed else parse_agent_output(text or "")


def _probe(fn: Callable[[Cilium, dict], Result]) -> Callable[[Any, dict], Result]:
    """조회 결과 공유 + Cilium 이 없으면 「해당 없음」."""
    def run(ctx: Any, params: dict) -> Result:
        key = ("cilium", str(params.get("namespace") or ""), str(params.get("daemonset") or ""))
        if key not in ctx.cache:
            ctx.cache[key] = Cilium(ctx, params)
        c = ctx.cache[key]
        if c.daemonset() is None:
            return _r("na", f"{c.ns}/{c.ds_name} DaemonSet 없음 — Cilium 을 쓰지 않거나 위치가 다름(기준 값 namespace·daemonset)")
        return fn(c, params)
    return run


def _per_agent(c: Cilium, params: dict, section: str,
               judge: Callable[[str, Any], tuple[str, str]]) -> Result:
    """에이전트마다 ``judge(노드, JSON) → (상태, 근거)``. 일부만 못 읽으면 경고, 전부 못 읽으면 수집 실패."""
    bad: Bad = []
    missed: Bad = []
    worst = "pass"
    agents = c.agents(params)
    for node, got in sorted(agents.items()):
        data = got.get(section)
        if data is None:
            missed.append(_row(node, got.get("error") or "에이전트 명령 출력 없음"))
            continue
        status, why = judge(node, data)
        if status != "pass":
            bad.append(_row(node, why))
            worst = "fail" if "fail" in (status, worst) else "warn"
    read = len(agents) - len(missed)
    if not read:
        return _r("pending", "읽은 에이전트 없음" + (f" — {missed[0]['value']}" if missed else ""), missed)
    ev = f"에이전트 {read:,}대 중 {len(bad):,}대 — {bad[0]['name']}: {bad[0]['value']}" if bad else f"에이전트 {read:,}대 정상"
    if missed:
        ev += f" · 수집 실패 {len(missed):,}"
        worst = "warn" if worst == "pass" else worst
    return _r(worst, ev, bad + missed)


# ── 구성 요소 ────────────────────────────────────────────────────────────────

def p_workload(c: Cilium, params: dict) -> Result:
    kind = str(params.get("kind") or "DaemonSet")
    name = str(params.get("name") or c.ds_name)
    w = c.get(f"/apis/apps/v1/namespaces/{c.ns}/{'deployments' if kind == 'Deployment' else 'daemonsets'}/{name}")
    if w is None:
        return _r("na" if params.get("optional") else "fail", f"{kind} {name} 없음")
    st = w.get("status") or {}
    if kind == "Deployment":
        want, ready = int(w["spec"].get("replicas", 1)), int(st.get("readyReplicas") or 0)
        updated = int(st.get("updatedReplicas") or 0)
    else:
        want, ready = int(st.get("desiredNumberScheduled") or 0), int(st.get("numberReady") or 0)
        updated = int(st.get("updatedNumberScheduled") or 0)
    ev = f"준비 {ready:,}/{want:,} · 최신 {updated:,}/{want:,}"
    if ready >= want:
        return _r("pass", ev) if updated >= want else _r("warn", ev + " — 롤아웃이 끝나지 않음")
    down = []
    for p in c.pods_of(w):
        conds = {x["type"]: x for x in p["status"].get("conditions") or []}
        cond = conds.get("Ready") or {}
        if cond.get("status") != "True":
            down.append(_row(p["spec"].get("nodeName") or p["metadata"]["name"],
                             cond.get("message") or p["status"].get("phase") or "준비 안 됨"))
    return _r("warn" if kind == "Deployment" and ready else "fail", ev, down)


def p_restarts(c: Cilium, params: dict) -> Result:
    hours = float(params.get("hours") or 24)
    since = datetime.now(timezone.utc) - timedelta(hours=hours)
    sel = quote(str(params.get("label_selector") or "app.kubernetes.io/part-of=cilium"), safe="")
    pods = c.items(f"/api/v1/namespaces/{c.ns}/pods?labelSelector={sel}") or c.agent_pods()
    bad, crash = [], False
    for p in pods:
        for s in p["status"].get("containerStatuses") or []:
            waiting = ((s.get("state") or {}).get("waiting") or {}).get("reason") or ""
            last = (s.get("lastState") or {}).get("terminated") or {}
            ended = _time(last.get("finishedAt"))
            looping = waiting in ("CrashLoopBackOff", "ImagePullBackOff", "ErrImagePull")
            if not looping and not (ended and ended >= since):
                continue
            crash = crash or looping
            why = waiting if looping else f"{last.get('reason') or '종료'}(코드 {last.get('exitCode')})"
            bad.append(_row(f"{p['metadata']['name']}/{s['name']}", f"{why} · 누적 {fmt_num(s.get('restartCount', 0))}회"))
    if not bad:
        return _r("pass", f"파드 {len(pods):,}개 — 최근 {hours:,g}시간 재시작 없음")
    return _r("fail" if crash else "warn", f"최근 {hours:,g}시간 재시작 {len(bad):,}개 — {bad[0]['name']}: {bad[0]['value']}", bad)


def _image_version(pod: dict, container: str) -> str:
    image = next((x["image"] for x in pod["spec"]["containers"] if x["name"] == container), "")
    tag = image.split("@")[0].rsplit("/", 1)[-1].partition(":")[2]
    return tag or image


def p_version(c: Cilium, params: dict) -> Result:
    vers = {p["spec"].get("nodeName") or p["metadata"]["name"]: _image_version(p, "cilium-agent") for p in c.agent_pods()}
    op = c.get(f"/apis/apps/v1/namespaces/{c.ns}/deployments/{params.get('operator') or 'cilium-operator'}")
    if op:
        vers["cilium-operator"] = _image_version(op["spec"]["template"], "cilium-operator")
    if not vers:
        return _r("pending", "에이전트 파드 없음")
    counts: dict[str, int] = {}
    for v in vers.values():
        counts[v] = counts.get(v, 0) + 1
    major = max(counts, key=lambda v: counts[v])
    if len(counts) == 1:
        return _r("pass", f"모두 {major}")
    return _r("warn", f"{len(counts):,}종 — 다수 {major}", [_row(n, v) for n, v in sorted(vers.items()) if v != major])


def p_config_applied(c: Cilium, params: dict) -> Result:
    cm = c.get(f"/api/v1/namespaces/{c.ns}/configmaps/cilium-config")
    if cm is None:
        return _r("fail", "cilium-config ConfigMap 없음")
    times = [_time(m.get("time")) for m in cm["metadata"].get("managedFields") or [] if "f:data" in (m.get("fieldsV1") or {})]
    changed = max((t for t in times if t), default=None)
    if changed is None:
        return _r("na", "cilium-config 에 변경 시각 기록(managedFields)이 없음")
    when = f"cilium-config 변경 {changed:%Y-%m-%d %H:%M} UTC"
    old = [_row(p["spec"].get("nodeName") or p["metadata"]["name"], f"에이전트 시작 {p['status']['startTime']}")
           for p in c.agent_pods()
           if p["status"].get("startTime") and _time(p["status"]["startTime"]) < changed]
    if old:
        return _r("warn", f"{when} — 그 뒤 재시작하지 않은 에이전트 {len(old):,}대(변경 미반영)", old)
    return _r("pass", f"{when} · 모든 에이전트가 그 뒤 시작")


def p_kube_proxy(c: Cilium, params: dict) -> Result:
    mode = c.config().get("kube-proxy-replacement", "")
    name = str(params.get("kube_proxy") or "kube-proxy")
    ds = c.get(f"/apis/apps/v1/namespaces/{c.ns}/daemonsets/{name}")
    running = bool(ds and (ds.get("status") or {}).get("desiredNumberScheduled"))
    ev = f"kube-proxy-replacement={mode or '(없음)'} · {name} DaemonSet {'있음' if running else '없음'}"
    if mode in ("true", "strict") and running:
        return _r("warn", ev + " — 서비스 규칙을 둘이 함께 관리")
    if mode not in ("true", "strict") and not running:
        return _r("warn", ev + " — 서비스 트래픽을 처리할 주체 확인(배포판 내장 kube-proxy 면 정상)")
    return _r("pass", ev)


# ── 에이전트 내부 상태(파드 exec) ─────────────────────────────────────────────

def _judge_status(_node: str, st: dict) -> tuple[str, str]:
    level, why = "pass", []
    for key, label in (("cilium", "cilium"), ("kubernetes", "K8S 연결"), ("container-runtime", "런타임"),
                       ("kvstore", "kvstore"), ("hubble", "Hubble")):
        part = st.get(key) or {}
        state = part.get("state") or ""
        if state in ("Warning", "Failure"):
            why.append(f"{label} {state} {part.get('msg') or ''}".strip())
            if state == "Failure" or key in ("cilium", "kubernetes"):
                level = "fail"
            elif level == "pass":
                level = "warn"
    if st.get("stale"):
        why.append("응답 없는 내부 점검 " + ", ".join(sorted(st["stale"])[:5]))
        level = "warn" if level == "pass" else level
    return level, " · ".join(why)


def p_agent_status(c: Cilium, params: dict) -> Result:
    return _per_agent(c, params, "status", _judge_status)


def p_controllers(c: Cilium, params: dict) -> Result:
    limit = int(params.get("consecutive_failures") or 3)

    def judge(_node: str, st: dict) -> tuple[str, str]:
        bad = []
        for ctl in st.get("controllers") or []:
            s = ctl.get("status") or {}
            n = int(s.get("consecutive-failure-count") or 0)
            if n >= limit:
                bad.append(f"{ctl.get('name')} 연속 {n:,}회 — {s.get('last-failure-msg') or ''}")
        return ("warn", f"{len(bad):,}개 · {bad[0]}") if bad else ("pass", "")
    return _per_agent(c, params, "status", judge)


def p_connectivity(c: Cilium, params: dict) -> Result:
    """에이전트마다 다른 모든 노드로 보낸 상태 확인 결과를 받는 쪽 노드 기준으로 모은다."""
    if c.config().get("enable-health-checking") == "false":
        return _r("na", "enable-health-checking=false — 노드 간 상태 확인이 꺼져 있음")
    seen: dict[str, dict[str, set[str]]] = {}

    def judge(node: str, health: dict) -> tuple[str, str]:
        for peer in health.get("nodes") or []:
            target = str(peer.get("name") or "").rsplit("/", 1)[-1]
            host = (peer.get("host") or {}).get("primary-address") or {}
            endpoint = (peer.get("health-endpoint") or {}).get("primary-address") or peer.get("endpoint") or {}
            for label, addr in (("노드", host), ("파드망", endpoint)):
                for proto in ("http", "icmp"):
                    if (addr.get(proto) or {}).get("status"):
                        seen.setdefault(target, {}).setdefault(f"{label} {proto.upper()}", set()).add(node)
        return "pass", ""
    base = _per_agent(c, params, "health", judge)
    if not seen:
        return base
    bad = [_row(t, " · ".join(f"{k} 실패({len(v):,}대에서)" for k, v in sorted(kinds.items())))
           for t, kinds in sorted(seen.items())]
    http = any(k.endswith("HTTP") for kinds in seen.values() for k in kinds)
    return _r("fail" if http else "warn", f"도달 실패 노드 {len(bad):,}대 — {bad[0]['name']}: {bad[0]['value']}", bad + base["nodes"])


def _metrics(rows: list[dict] | None, name: str) -> list[tuple[dict[str, str], float]]:
    return [(m.get("labels") or {}, float(m.get("value") or 0)) for m in rows or [] if m.get("name") == name]


def p_bpf_maps(c: Cilium, params: dict) -> Result:
    warn, fail = float(params.get("warn_pct") or 70), float(params.get("fail_pct") or 90)

    def judge(_node: str, rows: list[dict]) -> tuple[str, str]:
        full = sorted(((v * 100, lb.get("map_name") or "?") for lb, v in _metrics(rows, "cilium_bpf_map_pressure")), reverse=True)
        over = [f"{n} {pct:.0f}%" for pct, n in full if pct >= warn]
        return ("fail" if full[0][0] >= fail else "warn", " · ".join(over[:5])) if over else ("pass", "")
    return _per_agent(c, params, "metrics", judge)


def p_drops(c: Cilium, params: dict) -> Result:
    warn, fail = float(params.get("warn_pct") or 1), float(params.get("fail_pct") or 5)
    ignore = tuple(x.lower() for x in _csv(params.get("ignore_reasons", "Policy denied,Unsupported L3 protocol")))

    def judge(_node: str, rows: list[dict]) -> tuple[str, str]:
        reasons: dict[str, float] = {}
        for lb, v in _metrics(rows, "cilium_drop_count_total"):
            reason = lb.get("reason") or "?"
            if v and not (ignore and reason.lower().startswith(ignore)):
                reasons[reason] = reasons.get(reason, 0) + v
        dropped = sum(reasons.values())
        total = dropped + sum(v for _lb, v in _metrics(rows, "cilium_forward_count_total"))
        pct = dropped / total * 100 if total else 0
        if pct < warn:
            return "pass", ""
        top = sorted(reasons.items(), key=lambda kv: -kv[1])[:3]
        return ("fail" if pct >= fail else "warn",
                f"드롭 {pct:.1f}% — " + " · ".join(f"{k} {v:.0f}" for k, v in top))
    return _per_agent(c, params, "metrics", judge)


def p_bgp(c: Cilium, params: dict) -> Result:
    if c.config().get("enable-bgp-control-plane") != "true":
        return _r("na", "BGP Control Plane 을 쓰지 않음")
    up = 0

    def judge(_node: str, peers: list[dict]) -> tuple[str, str]:
        nonlocal up
        down = [f"{p.get('peer-address')} {p.get('session-state')}" for p in peers if p.get("session-state") != "established"]
        up += len(peers) - len(down)
        return ("fail", " · ".join(down)) if down else ("pass", "")
    res = _per_agent(c, params, "bgp", judge)
    if res["status"] == "pass" and not up:
        return _r("warn", "BGP 를 켰지만 맺은 세션이 없음")
    return {**res, "evidence": f"{res['evidence']} · 세션 {up:,}개 연결"[:1000]}


# ── 노드·IP·엔드포인트·정책 ───────────────────────────────────────────────────

def p_node_network(c: Cilium, params: dict) -> Result:
    bad = []
    nodes = c.items("/api/v1/nodes")
    for n in nodes:
        why = [f"NetworkUnavailable — {x.get('reason') or ''}" for x in n["status"].get("conditions") or []
               if x["type"] == "NetworkUnavailable" and x["status"] == "True"]
        why += [f"taint {t['key']}" for t in n["spec"].get("taints") or [] if t["key"] == "node.cilium.io/agent-not-ready"]
        if why:
            bad.append(_row(n["metadata"]["name"], " · ".join(why)))
    if bad:
        return _r("fail", f"{len(nodes):,}대 중 {len(bad):,}대 네트워크 준비 안 됨", bad)
    return _r("pass", f"{len(nodes):,}대 준비")


def p_cilium_nodes(c: Cilium, params: dict) -> Result:
    k8s = {n["metadata"]["name"] for n in c.items("/api/v1/nodes")}
    cil = {n["metadata"]["name"] for n in c.items("/apis/cilium.io/v2/ciliumnodes")}
    missing, stale = sorted(k8s - cil), sorted(cil - k8s)
    rows = [_row(n, "CiliumNode 없음 — 에이전트가 등록하지 못함") for n in missing] \
        + [_row(n, "K8S 노드가 없는 CiliumNode — 제거된 노드의 잔여물") for n in stale]
    ev = f"K8S 노드 {len(k8s):,} · CiliumNode {len(cil):,}"
    return _r("fail" if missing else "warn" if stale else "pass",
              ev + (f" · 누락 {len(missing):,} · 잔여 {len(stale):,}" if rows else ""), rows)


def p_ipam(c: Cilium, params: dict) -> Result:
    warn, fail = float(params.get("warn_pct") or 80), float(params.get("fail_pct") or 90)
    used: dict[str, int] = {}
    for p in c.pod_network_pods():
        used[p["spec"]["nodeName"]] = used.get(p["spec"]["nodeName"], 0) + 1
    level, rows, peak, measured = "pass", [], 0.0, 0
    for n in c.items("/apis/cilium.io/v2/ciliumnodes"):
        name = n["metadata"]["name"]
        err = (((n.get("status") or {}).get("ipam") or {}).get("operator-status") or {}).get("error")
        if err:
            rows.append(_row(name, f"대역 할당 실패 — {err}"))
            level = "fail"
        nets = [ipaddress.ip_network(x, strict=False) for x in ((n["spec"].get("ipam") or {}).get("podCIDRs") or [])]
        size = sum(x.num_addresses - 2 for x in nets if x.version == 4)
        if size <= 0:
            continue
        measured += 1
        n_used = used.get(name, 0) + 2  # 에이전트 라우터 IP + 상태 확인 엔드포인트 IP
        pct = n_used / size * 100
        peak = max(peak, pct)
        if pct >= warn:
            rows.append(_row(name, f"{n_used:,}/{size:,} ({pct:.0f}%)"))
            level = "fail" if pct >= fail or level == "fail" else "warn"
    if not measured and not rows:
        return _r("na", f"노드별 고정 대역을 쓰지 않는 IPAM({c.config().get('ipam') or '알 수 없음'}) — 사용률을 계산하지 않음")
    return _r(level, f"노드 {measured:,}대 · 최고 {peak:.0f}%" + (f" · 문제 {len(rows):,}건" if rows else ""), rows)


_CEP = "/apis/cilium.io/v2/ciliumendpoints"


def p_endpoints(c: Cilium, params: dict) -> Result:
    ok = set(_csv(params.get("ok_states") or "ready,regenerating,waiting-to-regenerate"))
    ceps = c.items(_CEP)
    if not ceps:
        return _r("na", "CiliumEndpoint 없음(disable-endpoint-crd 이거나 파드 없음)")
    bad = [_row(f"{e['metadata']['namespace']}/{e['metadata']['name']}", (e.get("status") or {}).get("state") or "상태 없음")
           for e in ceps if (e.get("status") or {}).get("state") not in ok]
    return _r("warn" if bad else "pass", f"엔드포인트 {len(ceps):,}개" + (f" 중 {len(bad):,}개 준비 안 됨" if bad else " 정상"), bad)


def p_unmanaged(c: Cilium, params: dict) -> Result:
    if c.config().get("disable-endpoint-crd") == "true":
        return _r("na", "disable-endpoint-crd=true — 파드별 관리 여부를 알 수 없음")
    before = datetime.now(timezone.utc) - timedelta(minutes=float(params.get("grace_minutes") or 5))
    managed = {(e["metadata"]["namespace"], e["metadata"]["name"]) for e in c.items(_CEP)}
    pods = [p for p in c.pod_network_pods()
            if p["status"].get("phase") == "Running" and _time(p["metadata"]["creationTimestamp"]) < before]
    bad = [_row(f"{p['metadata']['namespace']}/{p['metadata']['name']}", p["spec"]["nodeName"]) for p in pods
           if (p["metadata"]["namespace"], p["metadata"]["name"]) not in managed]
    if bad:
        return _r("warn", f"파드 {len(pods):,}개 중 {len(bad):,}개를 Cilium 이 관리하지 않음 — 네트워크 정책이 적용되지 않음", bad)
    return _r("pass", f"파드 {len(pods):,}개 모두 관리")


def p_policies(c: Cilium, params: dict) -> Result:
    pols = c.items("/apis/cilium.io/v2/ciliumnetworkpolicies") + c.items("/apis/cilium.io/v2/ciliumclusterwidenetworkpolicies")
    if not pols:
        return _r("na", "Cilium 네트워크 정책 없음")
    bad, checked = [], 0
    for p in pols:
        cond = next((x for x in (p.get("status") or {}).get("conditions") or [] if x.get("type") == "Valid"), None)
        checked += cond is not None
        if cond and cond.get("status") == "False":
            m = p["metadata"]
            bad.append(_row(f"{m['namespace']}/{m['name']}" if m.get("namespace") else m["name"], cond.get("message") or "잘못된 정책"))
    if not checked:
        return _r("na", f"정책 {len(pols):,}개 — 이 Cilium 버전은 검증 결과를 남기지 않음")
    if bad:
        return _r("fail", f"정책 {len(pols):,}개 중 {len(bad):,}개가 잘못돼 적용되지 않음", bad)
    return _r("pass", f"정책 {len(pols):,}개 · 검증 통과 {checked:,}개")


PROBES: dict[str, Callable[[Any, dict], Result]] = {
    "cilium.workload": _probe(p_workload),
    "cilium.restarts": _probe(p_restarts),
    "cilium.version": _probe(p_version),
    "cilium.config_applied": _probe(p_config_applied),
    "cilium.kube_proxy": _probe(p_kube_proxy),
    "cilium.agent_status": _probe(p_agent_status),
    "cilium.controllers": _probe(p_controllers),
    "cilium.connectivity": _probe(p_connectivity),
    "cilium.bpf_maps": _probe(p_bpf_maps),
    "cilium.drops": _probe(p_drops),
    "cilium.bgp": _probe(p_bgp),
    "cilium.node_network": _probe(p_node_network),
    "cilium.nodes": _probe(p_cilium_nodes),
    "cilium.ipam": _probe(p_ipam),
    "cilium.endpoints": _probe(p_endpoints),
    "cilium.unmanaged": _probe(p_unmanaged),
    "cilium.policies": _probe(p_policies),
}
