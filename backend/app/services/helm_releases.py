"""Helm 릴리스 읽기 — helm 바이너리 없이 릴리스 저장소(Secret·ConfigMap)를 K8S API 로 읽는다.

Helm 3 은 리비전마다 ``sh.helm.release.v1.<이름>.v<리비전>`` 을 남기고(라벨 ``owner=helm``·``name``·``version``·``status``),
``release`` 값은 base64(gzip(JSON)) 이다. Secret 은 K8S 가 한 번 더 base64 로 감싼다.
쓰기(롤백)는 helm 이 리비전·훅·저장소를 함께 다뤄야 하므로 여기서 하지 않는다 — ``routers/k8s_helm.py`` 가 helm CLI 로 한다.
"""
from __future__ import annotations

import base64
import difflib
import gzip
import json
from typing import Any

import yaml
from kubernetes import client as k8s

from app.services.k8s_changes.normalize import diff as path_diff
from app.services.k8s_changes.normalize import hash_value

_TIMEOUT = 20
_GZIP_MAGIC = b"\x1f\x8b"
MAX_MANIFEST_DIFF_LINES = 400


def _decode(payload: str, *, k8s_wrapped: bool) -> dict[str, Any]:
    raw = base64.b64decode(payload)
    if k8s_wrapped:
        raw = base64.b64decode(raw)
    if raw[:2] == _GZIP_MAGIC:
        raw = gzip.decompress(raw)
    return json.loads(raw)


def _list(api_client: Any, namespace: str | None, selector: str) -> list[dict[str, Any]]:
    """릴리스 레코드를 Secret 저장소에서, 없으면 ConfigMap 저장소에서 읽어 디코드한다."""
    core = k8s.CoreV1Api(api_client)
    for fn_ns, fn_all, wrapped in (
        (core.list_namespaced_secret, core.list_secret_for_all_namespaces, True),
        (core.list_namespaced_config_map, core.list_config_map_for_all_namespaces, False),
    ):
        kw = {"label_selector": selector, "_preload_content": False, "_request_timeout": _TIMEOUT}
        resp = fn_ns(namespace, **kw) if namespace else fn_all(**kw)
        items = json.loads(resp.data).get("items") or []
        out = [_decode(it["data"]["release"], k8s_wrapped=wrapped) for it in items
               if (it.get("data") or {}).get("release")]
        if out:
            return out
    return []


def summary(r: dict[str, Any]) -> dict[str, Any]:
    info = r.get("info") or {}
    meta = (r.get("chart") or {}).get("metadata") or {}
    return {
        "name": r.get("name"),
        "namespace": r.get("namespace"),
        "revision": r.get("version"),
        "status": info.get("status"),
        "chart": f"{meta.get('name', '')}-{meta.get('version', '')}".strip("-"),
        "appVersion": meta.get("appVersion"),
        "updated": info.get("last_deployed"),
        "description": info.get("description"),
    }


def latest_records(api_client: Any, namespace: str | None = None) -> list[dict[str, Any]]:
    """릴리스마다 최신 리비전 원본 하나. superseded 는 최신일 수 없으니 라벨로 걸러 읽는 양을 줄인다."""
    latest: dict[tuple[str, str], dict[str, Any]] = {}
    for r in _list(api_client, namespace, "owner=helm,status!=superseded"):
        key = (r.get("namespace"), r.get("name"))
        if key not in latest or r.get("version", 0) > latest[key].get("version", 0):
            latest[key] = r
    return list(latest.values())


def list_releases(api_client: Any, namespace: str | None = None) -> list[dict[str, Any]]:
    return sorted((summary(r) for r in latest_records(api_client, namespace)),
                  key=lambda s: (s["namespace"] or "", s["name"] or ""))


def history(api_client: Any, namespace: str, name: str) -> list[dict[str, Any]]:
    """리비전 전체 원본(최신 먼저)."""
    revs = _list(api_client, namespace, f"owner=helm,name={name}")
    return sorted(revs, key=lambda r: r.get("version", 0), reverse=True)


def values_yaml(release: dict[str, Any]) -> str:
    config = release.get("config") or {}
    return yaml.safe_dump(config, allow_unicode=True, sort_keys=False) if config else ""


def _manifest_docs(manifest: str) -> dict[str, str]:
    """``kind/네임스페이스/이름`` → 문서 본문. 파싱이 안 되는 문서는 ``# Source:`` 경로로 묶는다."""
    docs: dict[str, str] = {}
    for i, doc in enumerate(manifest.split("\n---")):
        text = doc.strip().removeprefix("---").strip()
        if not text:
            continue
        key = None
        try:
            obj = yaml.safe_load(text)
            if isinstance(obj, dict) and obj.get("kind"):
                meta = obj.get("metadata") or {}
                key = "/".join(p for p in (obj["kind"], meta.get("namespace"), meta.get("name")) if p)
                if obj["kind"] == "Secret":
                    # 매니페스트의 Secret 값은 평문(base64)이다 — 화면에는 「바뀌었다」만.
                    for f in ("data", "stringData"):
                        if isinstance(obj.get(f), dict):
                            obj[f] = {k: hash_value(v) for k, v in obj[f].items()}
                    text = yaml.safe_dump(obj, allow_unicode=True, sort_keys=False).strip()
        except yaml.YAMLError:
            pass
        if key is None:
            first = text.splitlines()[0]
            key = first.removeprefix("# Source: ") if first.startswith("# Source:") else f"doc-{i}"
        docs[key] = text
    return docs


def diff_revisions(old: dict[str, Any], new: dict[str, Any]) -> dict[str, Any]:
    """두 리비전 비교 — 사용자 values 는 경로별, 매니페스트는 리소스별 unified diff."""
    a, b = _manifest_docs(old.get("manifest") or ""), _manifest_docs(new.get("manifest") or "")
    manifests = []
    for key in sorted(set(a) | set(b)):
        if a.get(key) == b.get(key):
            continue
        action = "created" if key not in a else "deleted" if key not in b else "updated"
        lines = list(difflib.unified_diff((a.get(key) or "").splitlines(), (b.get(key) or "").splitlines(),
                                          fromfile=f"v{old.get('version')}", tofile=f"v{new.get('version')}", lineterm=""))
        truncated = len(lines) > MAX_MANIFEST_DIFF_LINES
        manifests.append({"key": key, "action": action, "diff": "\n".join(lines[:MAX_MANIFEST_DIFF_LINES]),
                          "truncated": truncated})
    return {
        "from": summary(old),
        "to": summary(new),
        "values": path_diff(old.get("config") or {}, new.get("config") or {}),
        "manifests": manifests,
    }
