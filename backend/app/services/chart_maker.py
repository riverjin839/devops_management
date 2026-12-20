"""차트메이커 데이터 원천 — 등록된 클러스터의 kubeconfig·Prometheus 와 지식 허브 문서를 읽기 전용으로 돌려준다.

차트 조회·변환 로직(스펙 → 차트 데이터)은 브라우저에서 ``chart-maker/src/resolve`` 가 돌고, 여기서는 그 로직이
쓰는 원본만 준다(``chart-maker/src/resolve/sources.ts`` 의 ``MetricsSource``·``ClusterSource``·``DocumentSource``).

- K8S 목록은 차트가 읽는 필드만 남겨 보낸다(``project_*``) — Pod 수만 개 클러스터에서도 응답을 작게.
- 모든 조회는 PEP 가 가진 클러스터 자격(kubeconfig)으로 나가므로, 라우터가 먼저 클러스터 읽기 권한을 확인한다.
- 실패는 ``ChartSourceError(status, 사유)`` 로 올려 라우터가 구체적 detail 의 4xx/502 로 바꾼다.
"""
from __future__ import annotations

import html
import json
import logging
import re
from typing import Any, Callable, Iterable, Optional

import httpx

logger = logging.getLogger(__name__)

# 한 번에 돌려주는 K8S 객체 상한 — 넘으면 잘라서 보내고 truncated 로 알린다.
MAX_ITEMS = 50_000
PAGE_LIMIT = 500
API_TIMEOUT = (3.05, 20.0)
PROM_TIMEOUT = 30.0
# 문서 차트(계층 군집)는 O(n³) — 화면 쪽 한도(MAX_CLUSTER_DOCS 300)보다 넉넉히 주고 화면이 거른다.
MAX_DOCS = 2000

KINDS = ("pods", "replicasets", "jobs", "nodes", "node-events", "argo-apps", "vpas", "networkpolicies")


class ChartSourceError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


# ── K8S ──────────────────────────────────────────────────────────────────────

def _owner_refs(meta: dict) -> list[dict]:
    return [
        {k: r.get(k) for k in ("kind", "name", "controller") if r.get(k) is not None}
        for r in meta.get("ownerReferences") or []
    ]


def _meta(o: dict, *, labels: bool = False, owners: bool = False, uid: bool = False) -> dict:
    m = o.get("metadata") or {}
    out: dict[str, Any] = {"name": m.get("name"), "namespace": m.get("namespace")}
    if labels:
        out["labels"] = m.get("labels") or {}
    if owners:
        out["ownerReferences"] = _owner_refs(m)
    if uid:
        out["uid"] = m.get("uid")
    return out


def project_pod(o: dict) -> dict:
    return {
        "metadata": _meta(o, owners=True),
        "spec": {"nodeName": (o.get("spec") or {}).get("nodeName")},
        "status": {"phase": (o.get("status") or {}).get("phase")},
    }


def project_owned(o: dict) -> dict:
    return {"metadata": _meta(o, owners=True)}


def project_job(o: dict) -> dict:
    st = o.get("status") or {}
    return {
        "metadata": _meta(o, owners=True, uid=True),
        "status": {
            "startTime": st.get("startTime"),
            "completionTime": st.get("completionTime"),
            "conditions": [
                {k: c.get(k) for k in ("type", "status", "lastTransitionTime")}
                for c in st.get("conditions") or []
            ],
        },
    }


def project_node(o: dict) -> dict:
    m = o.get("metadata") or {}
    return {
        "metadata": {"name": m.get("name"), "labels": m.get("labels") or {}},
        "spec": {"unschedulable": bool((o.get("spec") or {}).get("unschedulable"))},
    }


def project_event(o: dict) -> dict:
    inv = o.get("involvedObject") or {}
    return {
        "reason": o.get("reason"),
        "involvedObject": {"kind": inv.get("kind"), "name": inv.get("name")},
        "eventTime": o.get("eventTime"),
        "lastTimestamp": o.get("lastTimestamp"),
        "firstTimestamp": o.get("firstTimestamp"),
        "metadata": {"creationTimestamp": (o.get("metadata") or {}).get("creationTimestamp")},
    }


def project_argo_app(o: dict) -> dict:
    st = o.get("status") or {}
    op = st.get("operationState") or {}
    return {
        "metadata": _meta(o),
        "spec": {"destination": {"namespace": ((o.get("spec") or {}).get("destination") or {}).get("namespace")}},
        "status": {
            "history": [
                {k: h.get(k) for k in ("id", "revision", "deployStartedAt", "deployedAt")}
                for h in st.get("history") or []
            ],
            "operationState": {
                "phase": op.get("phase"),
                "startedAt": op.get("startedAt"),
                "finishedAt": op.get("finishedAt"),
                "syncResult": {"revision": (op.get("syncResult") or {}).get("revision")},
            } if op else None,
        },
    }


def project_vpa(o: dict) -> dict:
    ref = (o.get("spec") or {}).get("targetRef") or {}
    recs = (((o.get("status") or {}).get("recommendation") or {}).get("containerRecommendations")) or []
    return {
        "metadata": _meta(o),
        "spec": {"targetRef": {"kind": ref.get("kind"), "name": ref.get("name")}},
        "status": {"recommendation": {"containerRecommendations": [
            {"containerName": r.get("containerName"), "target": r.get("target") or {}} for r in recs
        ]}},
    }


def project_netpol(o: dict) -> dict:
    sp = o.get("spec") or {}
    return {
        "metadata": {"namespace": (o.get("metadata") or {}).get("namespace")},
        # 화면은 ingress 규칙 내용은 보지 않는다 — 있는지만
        "spec": {"policyTypes": sp.get("policyTypes"), "ingress": [{} for _ in sp.get("ingress") or []]},
    }


def _list_raw(list_fn: Callable[..., Any], **kw: Any) -> tuple[list[dict], bool]:
    """LIST 를 `_continue` 로 끝까지 — 모델 역직렬화 없이 원본 JSON. (항목, 잘림 여부)."""
    items: list[dict] = []
    cont: Optional[str] = None
    while True:
        args = {**kw, "limit": PAGE_LIMIT, "_request_timeout": API_TIMEOUT, "_preload_content": False}
        if cont:
            args["_continue"] = cont
        resp = list_fn(**args)
        try:
            body = json.loads(resp.data)
        finally:
            try:
                resp.release_conn()
            except Exception:  # noqa: BLE001
                pass
        items.extend(body.get("items") or [])
        if len(items) >= MAX_ITEMS:
            return items[:MAX_ITEMS], True
        cont = (body.get("metadata") or {}).get("continue")
        if not cont:
            return items, False


def _per_namespace(namespaces: list[str], all_fn: Callable[..., Any], ns_fn: Callable[..., Any], **kw: Any) -> tuple[list[dict], bool]:
    if not namespaces:
        return _list_raw(all_fn, **kw)
    out: list[dict] = []
    cut = False
    for ns in namespaces:
        items, c = _list_raw(ns_fn, namespace=ns, **kw)
        out.extend(items)
        cut = cut or c
    return out, cut


def _k8s_error(e: Exception) -> ChartSourceError:
    status = getattr(e, "status", None)
    if status == 403:
        return ChartSourceError(403, "PEP 에 등록된 클러스터 자격으로 이 자원을 조회할 권한이 없습니다")
    if status == 404:
        return ChartSourceError(404, "클러스터에 이 자원(CRD)이 없습니다")
    reason = getattr(e, "reason", None) or str(e)
    return ChartSourceError(502, f"K8S 조회 실패: {str(reason)[:200]}")


def list_k8s(api_client: Any, kind: str, namespaces: list[str], *, label_selector: Optional[str] = None,
             argo_namespace: str = "argocd") -> dict:
    """kind 별 LIST → ``{"items": [...], "truncated": bool}`` (차트가 읽는 필드만)."""
    from kubernetes import client as k8s

    if kind not in KINDS:
        raise ChartSourceError(400, f"지원하지 않는 종류: {kind}")
    core = k8s.CoreV1Api(api_client)
    try:
        if kind == "pods":
            items, cut = _per_namespace(namespaces, core.list_pod_for_all_namespaces, core.list_namespaced_pod)
            proj = project_pod
        elif kind == "replicasets":
            apps = k8s.AppsV1Api(api_client)
            items, cut = _per_namespace(namespaces, apps.list_replica_set_for_all_namespaces, apps.list_namespaced_replica_set)
            proj = project_owned
        elif kind == "jobs":
            batch = k8s.BatchV1Api(api_client)
            kw = {"label_selector": label_selector} if label_selector else {}
            items, cut = _per_namespace(namespaces, batch.list_job_for_all_namespaces, batch.list_namespaced_job, **kw)
            proj = project_job
        elif kind == "nodes":
            items, cut = _list_raw(core.list_node)
            proj = project_node
        elif kind == "node-events":
            items, cut = _list_raw(core.list_event_for_all_namespaces, field_selector="involvedObject.kind=Node")
            items = [e for e in items if e.get("reason") in ("NodeNotSchedulable", "NodeSchedulable")]
            proj = project_event
        elif kind == "argo-apps":
            custom = k8s.CustomObjectsApi(api_client)
            items, cut = _list_raw(custom.list_namespaced_custom_object, group="argoproj.io", version="v1alpha1",
                                   namespace=argo_namespace, plural="applications")
            proj = project_argo_app
        elif kind == "vpas":
            custom = k8s.CustomObjectsApi(api_client)
            base = {"group": "autoscaling.k8s.io", "version": "v1", "plural": "verticalpodautoscalers"}
            if namespaces:
                items, cut = [], False
                for ns in namespaces:
                    part, c = _list_raw(custom.list_namespaced_custom_object, namespace=ns, **base)
                    items.extend(part)
                    cut = cut or c
            else:
                items, cut = _list_raw(custom.list_cluster_custom_object, **base)
            proj = project_vpa
        else:  # networkpolicies
            net = k8s.NetworkingV1Api(api_client)
            items, cut = _per_namespace(namespaces, net.list_network_policy_for_all_namespaces, net.list_namespaced_network_policy)
            proj = project_netpol
    except ChartSourceError:
        raise
    except Exception as e:  # noqa: BLE001
        raise _k8s_error(e) from e
    return {"items": [proj(o) for o in items], "truncated": cut}


# ── Prometheus ───────────────────────────────────────────────────────────────

def prometheus_url_for(cluster: Any) -> str:
    """클러스터의 Prometheus 주소 — ``k8s_efficiency.prometheus.service_for_cluster`` 와 같은 규칙."""
    from app.config import settings

    if not bool(getattr(cluster, "prometheus_enabled", False)):
        raise ChartSourceError(409, f"클러스터 '{cluster.name}' 은 Prometheus 연동이 꺼져 있습니다 (클러스터 관리에서 켜기)")
    override = (getattr(cluster, "prometheus_url", None) or "").strip()
    return (override or settings.prometheus_url).rstrip("/")


def prom_call(base_url: str, path: str, params: dict[str, str], *, client: Optional[httpx.Client] = None) -> dict:
    """``/api/v1/query`` · ``/api/v1/query_range`` → ``{"resultType", "result"}`` (Prometheus 원본 그대로)."""
    own = client is None
    c = client or httpx.Client(timeout=PROM_TIMEOUT)
    try:
        resp = c.post(f"{base_url}/{path}", data=params)
    except httpx.TimeoutException as e:
        raise ChartSourceError(504, f"Prometheus 응답이 {PROM_TIMEOUT:.0f}초 안에 오지 않았습니다") from e
    except httpx.HTTPError as e:
        raise ChartSourceError(502, f"Prometheus 에 연결하지 못했습니다: {str(e)[:160]}") from e
    finally:
        if own:
            c.close()
    try:
        body = resp.json()
    except ValueError as e:
        raise ChartSourceError(502, f"Prometheus 응답이 JSON 이 아닙니다 (HTTP {resp.status_code})") from e
    if body.get("status") != "success":
        # 쿼리 문법 오류는 Prometheus 가 400 + error 로 준다 — 사용자가 고칠 수 있게 그대로
        status = 400 if resp.status_code in (400, 422) else 502
        raise ChartSourceError(status, f"Prometheus: {body.get('error') or resp.status_code}")
    data = body.get("data") or {}
    return {"resultType": data.get("resultType"), "result": data.get("result") or []}


# ── 문서 (지식 허브 운영 가이드) ───────────────────────────────────────────────

_TAG_RE = re.compile(r"<[^>]+>")
_HREF_RE = re.compile(r"""href\s*=\s*["']([^"']+)["']""", re.I)
# 옛 표준 작업 가이드 링크(`/work-guides/<id>`)도 본문에 남아 있어 함께 읽는다.
_GUIDE_ID_RE = re.compile(r"/(?:work-guides|documents/guide)/([0-9a-f-]{36})", re.I)


def plain_text(content: str) -> str:
    """가이드 본문(HTML 또는 Markdown) → 유사도 계산용 평문."""
    no_code = re.sub(r"<pre[\s\S]*?</pre>|```[\s\S]*?```", " ", content or "", flags=re.I)
    text = html.unescape(_TAG_RE.sub(" ", no_code))
    text = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", text)
    return re.sub(r"[#>*_`|\[\]-]+", " ", text)


def guide_links(content: str, known: set[str], self_id: str) -> list[str]:
    """본문의 다른 가이드 링크(``/documents/guide/<id>``·옛 ``/work-guides/<id>``) — 같은 대상 반복은 참조 횟수로 남긴다."""
    out: list[str] = []
    hrefs = _HREF_RE.findall(content or "") + re.findall(r"\]\(([^)\s]+)", content or "")
    for href in hrefs:
        m = _GUIDE_ID_RE.search(href)
        if m and m.group(1).lower() in known and m.group(1).lower() != self_id:
            out.append(m.group(1).lower())
    return out


def guides_to_docs(guides: Iterable[Any]) -> list[dict]:
    """WorkGuide 행 → ``ParsedDoc`` (chart-maker/src/transforms/docs.ts) 형식."""
    rows = list(guides)
    known = {str(g.id).lower() for g in rows}
    docs = []
    for g in rows:
        gid = str(g.id).lower()
        title = g.title or "(제목 없음)"
        docs.append({
            "id": gid,
            "title": title,
            "category": g.category or "기타",
            "url": f"/documents/guide/{gid}",
            # 제목을 두 번 넣어 가중 — Git 원천(parseMarkdownDocs)과 같은 규칙
            "text": f"{title} {title} {plain_text(g.content or '')}",
            "links": guide_links(g.content or "", known, gid),
        })
    return docs
