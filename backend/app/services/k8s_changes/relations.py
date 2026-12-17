"""리소스 관계 — 상세 서랍 「관계」 탭. 한 리소스의 소유자·파드·노출(Service·Ingress)·설정 참조·소비자·자동 확장·배포(Helm)를
같은 네임스페이스 LIST 몇 번으로 계산한다. 끊어진 참조(없는 ConfigMap·파드 없는 Service)는 ``level`` 로 표시한다.

순수 계산(``build``)과 조회(``load``)를 나눴다 — ``build`` 는 dict 만 받는다.
"""
from __future__ import annotations

import json
from typing import Any, Optional

from kubernetes import client as k8s
from kubernetes.client.rest import ApiException

_TIMEOUT = (5, 20)
_LIMIT = 2000
WORKLOAD_KINDS = ("deployments", "statefulsets", "daemonsets", "replicasets", "jobs", "cronjobs")
CONSUMED_KINDS = ("configmaps", "secrets", "persistentvolumeclaims", "serviceaccounts")
_CRIT_REASONS = frozenset({"CrashLoopBackOff", "ImagePullBackOff", "ErrImagePull", "CreateContainerConfigError",
                           "CreateContainerError", "InvalidImageName", "OOMKilled", "Error"})
_KIND_PLURAL = {"Deployment": "deployments", "StatefulSet": "statefulsets", "DaemonSet": "daemonsets",
                "ReplicaSet": "replicasets", "Job": "jobs", "CronJob": "cronjobs", "Node": "nodes"}


# ── 순수 계산 ────────────────────────────────────────────────────────────────

def pod_template(kind: str, obj: dict[str, Any]) -> Optional[dict[str, Any]]:
    spec = obj.get("spec") or {}
    if kind == "pods":
        return {"metadata": obj.get("metadata") or {}, "spec": spec}
    if kind == "cronjobs":
        return ((spec.get("jobTemplate") or {}).get("spec") or {}).get("template")
    if kind in WORKLOAD_KINDS:
        return spec.get("template")
    return None


def selector_of(kind: str, obj: dict[str, Any]) -> dict[str, str]:
    spec = obj.get("spec") or {}
    if kind == "services":
        return dict(spec.get("selector") or {})
    if kind == "cronjobs":
        return dict((((spec.get("jobTemplate") or {}).get("spec") or {}).get("template") or {}).get("metadata", {}).get("labels") or {})
    return dict((spec.get("selector") or {}).get("matchLabels") or {})


def matches(selector: dict[str, str], labels: dict[str, str]) -> bool:
    return bool(selector) and all(labels.get(k) == v for k, v in selector.items())


def refs(template: Optional[dict[str, Any]]) -> dict[str, list[str]]:
    """파드 스펙이 가리키는 ConfigMap·Secret·PVC·ServiceAccount 이름."""
    out: dict[str, list[str]] = {k: [] for k in CONSUMED_KINDS}
    if not template:
        return out

    def add(k: str, name: Any) -> None:
        if isinstance(name, str) and name and name not in out[k]:
            out[k].append(name)

    spec = template.get("spec") or {}
    for v in spec.get("volumes") or []:
        add("configmaps", (v.get("configMap") or {}).get("name"))
        add("secrets", (v.get("secret") or {}).get("secretName"))
        add("persistentvolumeclaims", (v.get("persistentVolumeClaim") or {}).get("claimName"))
        for src in (v.get("projected") or {}).get("sources") or []:
            add("configmaps", (src.get("configMap") or {}).get("name"))
            add("secrets", (src.get("secret") or {}).get("name"))
    for c in (spec.get("containers") or []) + (spec.get("initContainers") or []):
        for ef in c.get("envFrom") or []:
            add("configmaps", (ef.get("configMapRef") or {}).get("name"))
            add("secrets", (ef.get("secretRef") or {}).get("name"))
        for e in c.get("env") or []:
            vf = e.get("valueFrom") or {}
            add("configmaps", (vf.get("configMapKeyRef") or {}).get("name"))
            add("secrets", (vf.get("secretKeyRef") or {}).get("name"))
    for s in spec.get("imagePullSecrets") or []:
        add("secrets", s.get("name"))
    add("serviceaccounts", spec.get("serviceAccountName") or "default")
    return out


def pod_status(pod: dict[str, Any]) -> tuple[str, str]:
    """(상태 글자, level ok|warn|crit)."""
    meta, st = pod.get("metadata") or {}, pod.get("status") or {}
    if meta.get("deletionTimestamp"):
        return "Terminating", "warn"
    phase = st.get("phase") or "Unknown"
    for cs in (st.get("initContainerStatuses") or []) + (st.get("containerStatuses") or []):
        state = cs.get("state") or {}
        reason = (state.get("waiting") or {}).get("reason") or (state.get("terminated") or {}).get("reason")
        if reason and reason != "Completed" and not cs.get("ready"):
            return reason, "crit" if reason in _CRIT_REASONS else "warn"
    if phase == "Failed":
        return phase, "crit"
    if phase == "Succeeded":
        return phase, "ok"
    ready = all(cs.get("ready") for cs in st.get("containerStatuses") or []) and bool(st.get("containerStatuses"))
    return (phase, "ok") if phase == "Running" and ready else (phase if phase != "Running" else "NotReady", "warn")


def _item(kind: str, ns: str, name: str, status: str = "", level: str = "ok", note: str = "") -> dict[str, Any]:
    return {"kind": kind, "namespace": ns, "name": name, "status": status, "level": level, "note": note}


def _ingress_services(ing: dict[str, Any]) -> list[str]:
    spec = ing.get("spec") or {}
    names = []
    db = ((spec.get("defaultBackend") or {}).get("service") or {}).get("name")
    if db:
        names.append(db)
    for r in spec.get("rules") or []:
        for p in ((r.get("http") or {}).get("paths") or []):
            n = ((p.get("backend") or {}).get("service") or {}).get("name")
            if n and n not in names:
                names.append(n)
    return names


def _ingress_hosts(ing: dict[str, Any]) -> str:
    return ", ".join(r.get("host") or "*" for r in (ing.get("spec") or {}).get("rules") or [])[:200]


def build(kind: str, obj: dict[str, Any], ctx: dict[str, Any]) -> list[dict[str, Any]]:
    """관계 그룹 [{key, label, items}] — ctx 는 같은 NS 의 목록 dict 들(없으면 그 그룹은 계산하지 않는다)."""
    meta = obj.get("metadata") or {}
    ns = meta.get("namespace") or ""
    groups: list[dict[str, Any]] = []

    def group(key: str, label: str, items: list[dict[str, Any]]) -> None:
        if items:
            groups.append({"key": key, "label": label, "items": items})

    # 소유 — ownerReferences 를 한 단계 더 올라간다(Pod → ReplicaSet → Deployment, Job → CronJob).
    owners: list[dict[str, Any]] = []
    for ref in meta.get("ownerReferences") or []:
        pk = _KIND_PLURAL.get(ref.get("kind") or "", (ref.get("kind") or "").lower())
        owners.append(_item(pk, ns, ref.get("name") or ""))
        parent = next((o for o in ctx.get(pk, []) if (o.get("metadata") or {}).get("name") == ref.get("name")), None)
        for pref in ((parent or {}).get("metadata") or {}).get("ownerReferences") or []:
            owners.append(_item(_KIND_PLURAL.get(pref.get("kind") or "", ""), ns, pref.get("name") or ""))
    group("owners", "소유", owners)

    tmpl = pod_template(kind, obj)
    tmpl_labels = ((tmpl or {}).get("metadata") or {}).get("labels") or {}
    sel = selector_of(kind, obj) if kind != "pods" else {}

    if kind in WORKLOAD_KINDS or kind == "services":
        pods = [p for p in ctx.get("pods", []) if matches(sel, (p.get("metadata") or {}).get("labels") or {})]
        rows = []
        for p in pods:
            s, lv = pod_status(p)
            rows.append(_item("pods", ns, (p.get("metadata") or {}).get("name") or "", s, lv,
                              (p.get("spec") or {}).get("nodeName") or ""))
        rows.sort(key=lambda r: ({"crit": 0, "warn": 1}.get(r["level"], 2), r["name"]))
        if kind == "services" and sel and not rows:
            rows = [_item("pods", ns, "—", "엔드포인트 0", "warn", "셀렉터와 맞는 파드 없음")]
        group("pods", "파드", rows)

    if kind == "deployments":
        rss = []
        for rs in ctx.get("replicasets", []):
            rm = rs.get("metadata") or {}
            if not any(r.get("name") == meta.get("name") for r in rm.get("ownerReferences") or []):
                continue
            want = (rs.get("spec") or {}).get("replicas") or 0
            ready = (rs.get("status") or {}).get("readyReplicas") or 0
            rev = (rm.get("annotations") or {}).get("deployment.kubernetes.io/revision", "")
            if want or ready:
                rss.append(_item("replicasets", ns, rm.get("name") or "", f"{ready}/{want}",
                                 "ok" if ready >= want else "warn", f"rev {rev}" if rev else ""))
        group("replicasets", "ReplicaSet", rss)

    # 노출 — 워크로드·파드는 파드 라벨에 맞는 Service, Service 는 자기 자신을 가리키는 Ingress.
    labels_for_svc = tmpl_labels if kind != "pods" else (meta.get("labels") or {})
    svcs: list[str] = []
    if kind in WORKLOAD_KINDS or kind == "pods":
        for s in ctx.get("services", []):
            if matches((s.get("spec") or {}).get("selector") or {}, labels_for_svc):
                svcs.append((s.get("metadata") or {}).get("name") or "")
    elif kind == "services":
        svcs = [meta.get("name") or ""]
    exposed = [_item("services", ns, n) for n in svcs if kind != "services"]
    for ing in ctx.get("ingresses", []):
        if set(_ingress_services(ing)) & set(svcs):
            exposed.append(_item("ingresses", ns, (ing.get("metadata") or {}).get("name") or "", "", "ok", _ingress_hosts(ing)))
    group("exposure", "노출", exposed)

    if kind == "ingresses":
        known = {(s.get("metadata") or {}).get("name") for s in ctx.get("services", [])}
        group("backends", "백엔드", [_item("services", ns, n, "" if n in known else "없음", "ok" if n in known else "warn")
                                     for n in _ingress_services(obj)])

    # 설정 참조 — 없는 이름은 경고.
    if tmpl:
        missing = ctx.get("missing", {})
        cfg = []
        for k, names in refs(tmpl).items():
            for n in names:
                gone = n in missing.get(k, ())
                cfg.append(_item(k, ns, n, "없음" if gone else "", "warn" if gone else "ok"))
        group("config", "설정", cfg)

    # 소비자 — ConfigMap·Secret·PVC·SA 를 쓰는 워크로드.
    if kind in CONSUMED_KINDS:
        users = []
        for wk in ("deployments", "statefulsets", "daemonsets", "cronjobs"):
            for w in ctx.get(wk, []):
                if meta.get("name") in refs(pod_template(wk, w))[kind]:
                    users.append(_item(wk, ns, (w.get("metadata") or {}).get("name") or ""))
        group("consumers", "사용처", users)

    hpas = []
    for h in ctx.get("horizontalpodautoscalers", []):
        t = (h.get("spec") or {}).get("scaleTargetRef") or {}
        if _KIND_PLURAL.get(t.get("kind") or "") == kind and t.get("name") == meta.get("name"):
            sp = h.get("spec") or {}
            hpas.append(_item("horizontalpodautoscalers", ns, (h.get("metadata") or {}).get("name") or "",
                              f"{sp.get('minReplicas', 1)}–{sp.get('maxReplicas', '')}"))
    group("autoscale", "자동 확장", hpas)

    ann = meta.get("annotations") or {}
    rel = ann.get("meta.helm.sh/release-name")
    if rel:
        group("helm", "배포", [_item("helm", ann.get("meta.helm.sh/release-namespace") or ns, rel)])
    return groups


# ── 조회 ─────────────────────────────────────────────────────────────────────

def _raw(fn: Any, *args: Any, **kw: Any) -> dict[str, Any]:
    resp = fn(*args, _preload_content=False, _request_timeout=_TIMEOUT, **kw)
    return json.loads(resp.data)


def _items(fn: Any, ns: str, **kw: Any) -> list[dict[str, Any]]:
    return _raw(fn, ns, limit=_LIMIT, **kw).get("items") or []


_READ = {
    "pods": ("CoreV1Api", "read_namespaced_pod"),
    "deployments": ("AppsV1Api", "read_namespaced_deployment"),
    "statefulsets": ("AppsV1Api", "read_namespaced_stateful_set"),
    "daemonsets": ("AppsV1Api", "read_namespaced_daemon_set"),
    "replicasets": ("AppsV1Api", "read_namespaced_replica_set"),
    "jobs": ("BatchV1Api", "read_namespaced_job"),
    "cronjobs": ("BatchV1Api", "read_namespaced_cron_job"),
    "services": ("CoreV1Api", "read_namespaced_service"),
    "ingresses": ("NetworkingV1Api", "read_namespaced_ingress"),
    "configmaps": ("CoreV1Api", "read_namespaced_config_map"),
    "secrets": ("CoreV1Api", "read_namespaced_secret"),
    "persistentvolumeclaims": ("CoreV1Api", "read_namespaced_persistent_volume_claim"),
    "serviceaccounts": ("CoreV1Api", "read_namespaced_service_account"),
}
SUPPORTED = frozenset(_READ)


def _exists(api_client: Any, kind: str, ns: str, name: str) -> bool:
    cls, method = _READ[kind]
    try:
        getattr(getattr(k8s, cls)(api_client), method)(name, ns, _preload_content=False, _request_timeout=_TIMEOUT)
        return True
    except ApiException as e:
        if e.status == 404:
            return False
        raise


def load(api_client: Any, kind: str, ns: str, name: str) -> list[dict[str, Any]]:
    """대상 리소스와 필요한 같은 NS 목록만 읽어 ``build``. 지원하지 않는 종류는 빈 목록."""
    if kind not in SUPPORTED or not ns:
        return []
    core, apps, batch = k8s.CoreV1Api(api_client), k8s.AppsV1Api(api_client), k8s.BatchV1Api(api_client)
    net, hpa = k8s.NetworkingV1Api(api_client), k8s.AutoscalingV2Api(api_client)
    cls, method = _READ[kind]
    obj = _raw(getattr(getattr(k8s, cls)(api_client), method), name, ns)
    if kind == "secrets":
        obj.pop("data", None)
        obj.pop("stringData", None)
    ctx: dict[str, Any] = {}
    sel = selector_of(kind, obj)
    label_sel = ",".join(f"{k}={v}" for k, v in sel.items())
    if kind in WORKLOAD_KINDS or kind == "services":
        ctx["pods"] = _items(core.list_namespaced_pod, ns, label_selector=label_sel) if label_sel else []
    if kind == "deployments":
        ctx["replicasets"] = _items(apps.list_namespaced_replica_set, ns, label_selector=label_sel) if label_sel else []
    if kind == "pods":
        owner_kinds = {r.get("kind") for r in (obj.get("metadata") or {}).get("ownerReferences") or []}
        if "ReplicaSet" in owner_kinds:
            ctx["replicasets"] = _items(apps.list_namespaced_replica_set, ns)
        if "Job" in owner_kinds:
            ctx["jobs"] = _items(batch.list_namespaced_job, ns)
    if kind in WORKLOAD_KINDS or kind in ("pods", "services", "ingresses"):
        ctx["services"] = _items(core.list_namespaced_service, ns)
        ctx["ingresses"] = _items(net.list_namespaced_ingress, ns)
    if kind in WORKLOAD_KINDS:
        ctx["horizontalpodautoscalers"] = _items(hpa.list_namespaced_horizontal_pod_autoscaler, ns)
    if kind in CONSUMED_KINDS:
        ctx["deployments"] = _items(apps.list_namespaced_deployment, ns)
        ctx["statefulsets"] = _items(apps.list_namespaced_stateful_set, ns)
        ctx["daemonsets"] = _items(apps.list_namespaced_daemon_set, ns)
        ctx["cronjobs"] = _items(batch.list_namespaced_cron_job, ns)
    tmpl = pod_template(kind, obj)
    if tmpl:
        ctx["missing"] = {k: {n for n in names if not _exists(api_client, k, ns, n)}
                          for k, names in refs(tmpl).items() if k != "serviceaccounts" or names != ["default"]}
    return build(kind, obj, ctx)
