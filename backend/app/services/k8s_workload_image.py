"""워크로드 이미지 변경 — 컨테이너 이미지 읽기·변경 본문·롤아웃 진행 판정.

`/k8s-manage` 의 「이미지 변경」 창이 쓴다. 오브젝트는 모두 JSON dict(camelCase) 로 받는 순수 함수다.
"""
from __future__ import annotations

import re
from typing import Any, Optional

IMAGE_KINDS = frozenset({"deployments", "statefulsets", "daemonsets"})

# registry[:port]/path[:tag][@digest] — 태그 유효성의 최종 판정은 apiserver·kubelet 이 한다.
_IMAGE_RE = re.compile(
    r"^[a-zA-Z0-9][a-zA-Z0-9.\-]*(?::\d+)?(?:/[a-z0-9]+(?:[._\-]+[a-z0-9]+)*)*"
    r"(?::[A-Za-z0-9_][A-Za-z0-9_.\-]{0,127})?(?:@[a-z0-9]+:[a-fA-F0-9]{32,})?$"
)

_CONTAINER_FIELDS = (("containers", False), ("initContainers", True))


class ImageChangeError(ValueError):
    """입력이 잘못됐다(422)."""


class ImageConflict(Exception):
    """화면이 읽은 뒤 이미지가 바뀌었다(409)."""


def _pod_spec(obj: dict) -> dict:
    return ((obj.get("spec") or {}).get("template") or {}).get("spec") or {}


def containers_of(obj: dict) -> list[dict[str, Any]]:
    spec = _pod_spec(obj)
    return [
        {"name": c["name"], "image": c.get("image") or "", "init": init}
        for field, init in _CONTAINER_FIELDS
        for c in spec.get(field) or []
    ]


def managed_by(obj: dict) -> Optional[str]:
    """이 워크로드를 선언하는 도구 — 여기서 바꾼 이미지를 되돌릴 수 있다."""
    meta = obj.get("metadata") or {}
    labels = meta.get("labels") or {}
    annotations = meta.get("annotations") or {}
    if "argocd.argoproj.io/tracking-id" in annotations or "argocd.argoproj.io/instance" in labels:
        return "Argo CD"
    if any(k.split("/", 1)[0] in ("kustomize.toolkit.fluxcd.io", "helm.toolkit.fluxcd.io") for k in labels):
        return "Flux"
    if labels.get("app.kubernetes.io/managed-by") == "Helm":
        return "Helm"
    owners = meta.get("ownerReferences") or []
    return f"{owners[0].get('kind')}/{owners[0].get('name')}" if owners else None


def build_patch(obj: dict, changes: list[dict[str, str]]) -> tuple[dict, list[dict[str, str]]]:
    """(strategic merge patch 본문, 실제로 바뀌는 항목). changes = [{container, current, image}].

    화면이 본 이미지(current)와 지금 값이 다르면 `ImageConflict` — 다른 사람의 변경을 덮지 않는다.
    """
    existing = {c["name"]: c for c in containers_of(obj)}
    pod_spec: dict[str, list[dict[str, str]]] = {}
    applied: list[dict[str, str]] = []
    seen: set[str] = set()
    for ch in changes:
        name, image = ch["container"], ch["image"].strip()
        found = existing.get(name)
        if found is None:
            raise ImageChangeError(f"컨테이너 '{name}' 이(가) 없습니다.")
        if name in seen:
            raise ImageChangeError(f"컨테이너 '{name}' 이(가) 두 번 들어 있습니다.")
        seen.add(name)
        if not _IMAGE_RE.match(image):
            raise ImageChangeError(f"컨테이너 '{name}' 의 이미지 이름이 올바르지 않습니다: {image[:120] or '(비어 있음)'}")
        if found["image"] != ch["current"]:
            raise ImageConflict(f"컨테이너 '{name}' 의 이미지가 그사이 {found['image']} (으)로 바뀌었습니다.")
        if image == found["image"]:
            continue
        field = "initContainers" if found["init"] else "containers"
        pod_spec.setdefault(field, []).append({"name": name, "image": image})
        applied.append({"container": name, "from": found["image"], "to": image})
    if not applied:
        raise ImageChangeError("바뀐 이미지가 없습니다.")
    return {"spec": {"template": {"spec": pod_spec}}}, applied


def rollout_of(kind: str, obj: dict) -> dict[str, Any]:
    """롤아웃 진행 — state: done | progressing | failed | paused | manual(OnDelete, 파드를 지워야 바뀜)."""
    spec = obj.get("spec") or {}
    st = obj.get("status") or {}
    observed = (st.get("observedGeneration") or 0) >= ((obj.get("metadata") or {}).get("generation") or 0)
    strategy = (spec.get("updateStrategy") or {}).get("type")
    target: Optional[int] = None
    if kind == "daemonsets":
        desired = st.get("desiredNumberScheduled") or 0
        updated = st.get("updatedNumberScheduled") or 0
        ready = st.get("numberAvailable") or 0
    else:
        desired = 1 if spec.get("replicas") is None else spec["replicas"]
        updated = st.get("updatedReplicas") or 0
        ready = (st.get("availableReplicas") if kind == "deployments" else st.get("readyReplicas")) or 0
    if kind == "statefulsets":
        partition = ((spec.get("updateStrategy") or {}).get("rollingUpdate") or {}).get("partition") or 0
        target = max(desired - partition, 0)
        # 롤아웃이 끝난 StatefulSet 은 updatedReplicas 를 비워 두는 버전이 있다 — 리비전이 같으면 전부 새 것이다.
        if observed and st.get("updateRevision") and st.get("updateRevision") == st.get("currentRevision"):
            updated = max(updated, st.get("currentReplicas") or 0)
    target = desired if target is None else target

    out: dict[str, Any] = {"desired": desired, "target": target, "updated": updated, "ready": ready, "reason": None}
    old_left = kind == "deployments" and (st.get("replicas") or 0) > updated
    if observed and updated >= target and ready >= desired and not old_left:
        return {**out, "state": "done"}
    if spec.get("paused"):
        return {**out, "state": "paused"}
    if strategy == "OnDelete":
        return {**out, "state": "manual"}
    for c in st.get("conditions") or []:
        if observed and c.get("type") == "Progressing" and c.get("status") == "False":
            return {**out, "state": "failed", "reason": c.get("message") or c.get("reason")}
    return {**out, "state": "progressing"}


def waiting_reasons(pods: list[dict], images: set[str]) -> list[dict[str, str]]:
    """새 이미지를 쓰는 파드 중 시작하지 못한 컨테이너와 사유(같은 사유는 한 번)."""
    out: dict[tuple[str, str], dict[str, str]] = {}
    for p in pods:
        spec, st = p.get("spec") or {}, p.get("status") or {}
        image_of = {c["name"]: c.get("image") for f, _ in _CONTAINER_FIELDS for c in spec.get(f) or []}
        for cs in [*(st.get("initContainerStatuses") or []), *(st.get("containerStatuses") or [])]:
            w = (cs.get("state") or {}).get("waiting") or {}
            reason = w.get("reason")
            if image_of.get(cs.get("name")) not in images or reason in (None, "ContainerCreating", "PodInitializing"):
                continue
            out.setdefault((cs["name"], reason), {
                "pod": p["metadata"]["name"], "container": cs["name"], "reason": reason, "message": (w.get("message") or "")[:300],
            })
    return list(out.values())
