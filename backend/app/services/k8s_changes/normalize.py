"""리소스 본문 정규화·비교 — 순수 함수(DB·K8S 없음).

정규화 = 매번 바뀌는 잡음을 걷어낸 비교용 본문:
- metadata 는 name·namespace·labels·annotations 만(잡음 어노테이션 제외). resourceVersion·managedFields·uid·generation 등은 버린다.
- status 는 버린다(관측 값이지 선언이 아니다).
- Secret 의 data·stringData 는 값 대신 해시 앞자리만 남긴다 — 값은 DB 에 저장하지 않지만 「바뀌었다」는 보인다.
"""
from __future__ import annotations

import hashlib
import json
import re
from typing import Any, Optional

_KEEP_META = ("name", "namespace", "labels", "annotations")
NOISE_ANNOTATIONS = frozenset({
    "kubectl.kubernetes.io/last-applied-configuration",
    "deployment.kubernetes.io/revision",
    "control-plane.alpha.kubernetes.io/leader",
    "autoscaling.alpha.kubernetes.io/conditions",
    "autoscaling.alpha.kubernetes.io/current-metrics",
    "meta.helm.sh/release-revision",
    "node.alpha.kubernetes.io/ttl",
    "volumes.kubernetes.io/controller-managed-attach-detach",
})
_SECRET_FIELDS = ("data", "stringData")
MAX_DIFF = 200
MAX_VALUE = 500
_TOKEN = re.compile(r"\[[^\]]*\]|[^.\[]+")


def _hash_value(v: Any) -> str:
    return "sha256:" + hashlib.sha256(str(v).encode("utf-8", errors="replace")).hexdigest()[:12]


def normalize(kind: str, obj: dict[str, Any]) -> dict[str, Any]:
    meta = obj.get("metadata") or {}
    out_meta: dict[str, Any] = {k: meta[k] for k in _KEEP_META if meta.get(k)}
    ann = {k: v for k, v in (meta.get("annotations") or {}).items() if k not in NOISE_ANNOTATIONS}
    if ann:
        out_meta["annotations"] = ann
    else:
        out_meta.pop("annotations", None)
    out: dict[str, Any] = {"metadata": out_meta}
    for k, v in obj.items():
        if k in ("metadata", "status", "apiVersion", "kind"):
            continue
        if kind == "secrets" and k in _SECRET_FIELDS and isinstance(v, dict):
            out[k] = {sk: _hash_value(sv) for sk, sv in v.items()}
        elif kind == "configmaps" and k == "binaryData" and isinstance(v, dict):
            out[k] = {sk: _hash_value(sv) for sk, sv in v.items()}
        else:
            out[k] = v
    tmpl_meta = ((out.get("spec") or {}).get("template") or {}).get("metadata")
    if isinstance(tmpl_meta, dict):
        tmpl_meta.pop("creationTimestamp", None)
    return out


def body_hash(body: dict[str, Any]) -> str:
    return hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":"), default=str).encode()).hexdigest()


def last_manager(obj: dict[str, Any]) -> Optional[str]:
    """managedFields 에서 가장 최근에 쓴 주체(kubectl·helm·argocd-controller…). 없으면 None."""
    entries = [e for e in ((obj.get("metadata") or {}).get("managedFields") or [])
               if isinstance(e, dict) and e.get("manager") and e.get("subresource") != "status"]
    if not entries:
        return None
    return str(max(entries, key=lambda e: e.get("time") or "")["manager"])[:128]


def _seg(key: str) -> str:
    return f"[{key}]" if any(c in key for c in "./[] ") else f".{key}"


def _named_list(v: list[Any]) -> bool:
    return bool(v) and all(isinstance(x, dict) and isinstance(x.get("name"), str) for x in v)


def _flatten(v: Any, path: str, out: dict[str, Any]) -> None:
    if isinstance(v, dict) and v:
        for k in v:
            _flatten(v[k], path + _seg(str(k)), out)
    elif isinstance(v, list) and v:
        if _named_list(v):
            for x in v:
                _flatten(x, f"{path}[{x['name']}]", out)
        else:
            for i, x in enumerate(v):
                _flatten(x, f"{path}[{i}]", out)
    else:
        out[path] = v


def _clip(v: Any) -> Any:
    if isinstance(v, str) and len(v) > MAX_VALUE:
        return v[:MAX_VALUE] + "…"
    if isinstance(v, (dict, list)):
        return _clip(json.dumps(v, ensure_ascii=False))
    return v


def diff(old: Optional[dict[str, Any]], new: Optional[dict[str, Any]]) -> list[dict[str, Any]]:
    """두 정규화 본문의 잎(leaf) 경로 비교 — [{path, old, new}]. 이름 있는 목록(containers·env…)은 이름으로 짝짓는다."""
    a: dict[str, Any] = {}
    b: dict[str, Any] = {}
    _flatten(old or {}, "", a)
    _flatten(new or {}, "", b)
    out = []
    for p in sorted(set(a) | set(b)):
        if a.get(p) != b.get(p) or (p in a) != (p in b):
            out.append({"path": p.lstrip("."), "old": _clip(a.get(p)), "new": _clip(b.get(p))})
            if len(out) >= MAX_DIFF:
                break
    return out


def summarize(changes: list[dict[str, Any]], limit: int = 3) -> str:
    """바뀐 경로를 짧게 — 마지막 두 마디만, 같은 것은 한 번. 예) ``checkout.image · env[DB_HOST].value 외 2``."""
    seen: list[str] = []
    for c in changes:
        parts = _TOKEN.findall(c["path"])
        # 마지막 두 마디. 앞 마디가 [이름] 이면 목록 이름까지 — containers[app].image
        tail = parts[-3:] if len(parts) >= 3 and parts[-2].startswith("[") else parts[-2:]
        short = "".join(p if p.startswith("[") or i == 0 else "." + p for i, p in enumerate(tail))
        if short not in seen:
            seen.append(short)
    head = " · ".join(seen[:limit])
    return (head + (f" 외 {len(seen) - limit}" if len(seen) > limit else ""))[:500]
