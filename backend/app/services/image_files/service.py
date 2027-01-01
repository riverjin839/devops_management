"""파드 → 이미지 → 파일 목록·파일 하나."""
from __future__ import annotations

import codecs
import json
import re
import threading
import time
import zlib
from collections import OrderedDict
from contextlib import contextmanager
from typing import Any, Callable, Iterator, Optional

import httpx
from kubernetes import client as k8s
from kubernetes.client.rest import ApiException

from app.services.image_files import layers as L
from app.services.image_files.registry import ImageFilesError, Ref, Registry, parse_ref, pull_credentials

PREVIEW_BYTES = 512 * 1024
_TIME_LIMIT = 600.0
_TIMEOUT = (5, 15)
_FIELDS = (("containers", "containerStatuses", False), ("initContainers", "initContainerStatuses", True))
_DIGEST = re.compile(r"@(sha256:[0-9a-f]{64})$")
_CACHE_BYTES = 64 * 1024 * 1024

_slots = threading.BoundedSemaphore(3)
_cache: "OrderedDict[tuple[str, str], bytes]" = OrderedDict()
_cache_lock = threading.Lock()


@contextmanager
def _slot() -> Iterator[None]:
    if not _slots.acquire(blocking=False):
        raise ImageFilesError("다른 이미지를 읽는 중 — 잠시 뒤 다시 시도하세요", 429)
    try:
        yield
    finally:
        _slots.release()


def read_pod(api: k8s.ApiClient, namespace: str, pod: str) -> dict[str, Any]:
    try:
        return api.sanitize_for_serialization(k8s.CoreV1Api(api).read_namespaced_pod(pod, namespace, _request_timeout=_TIMEOUT))
    except ApiException as e:
        if e.status == 404:
            raise ImageFilesError("파드가 없음", 404) from e
        raise ImageFilesError(f"파드를 읽을 수 없음 — HTTP {e.status}") from e
    except Exception as e:  # noqa: BLE001 — urllib3 접속 오류
        raise ImageFilesError(f"파드를 읽을 수 없음 — {str(e)[:150]}") from e


def containers_of(pod: dict[str, Any]) -> list[dict[str, Any]]:
    """컨테이너와 이미지. ``digest`` 는 노드가 실제로 받은 이미지 — 태그가 그새 옮겨졌어도 이쪽이 맞다."""
    out = []
    for field, status, init in _FIELDS:
        ids = {s["name"]: s.get("imageID") or "" for s in (pod.get("status") or {}).get(status) or []}
        for c in pod["spec"].get(field) or []:
            m = _DIGEST.search(ids.get(c["name"], ""))
            out.append({"name": c["name"], "image": c.get("image") or "", "init": init, "digest": m.group(1) if m else None})
    return out


def _connect(api: k8s.ApiClient, cfg: dict[str, Any], pod: dict[str, Any], container: str,
             transport: Optional[httpx.BaseTransport]) -> tuple[Registry, dict[str, Any]]:
    c = next((c for c in containers_of(pod) if c["name"] == container), None)
    if c is None:
        raise ImageFilesError(f"컨테이너 '{container}' 이(가) 없음", 404)
    ref = parse_ref(c["image"])
    ref = Ref(ref.host, ref.repo, ref.tag, c["digest"] or ref.digest)
    return Registry(ref, cfg, _pull_account(api, pod, ref), transport), c


def _pull_account(api: k8s.ApiClient, pod: dict[str, Any], ref: Ref) -> Optional[tuple[str, str]]:
    for s in pod["spec"].get("imagePullSecrets") or []:
        try:
            secret = k8s.CoreV1Api(api).read_namespaced_secret(s["name"], pod["metadata"]["namespace"], _request_timeout=_TIMEOUT)
        except Exception:  # noqa: BLE001 — 지워진 Secret 은 kubelet 도 건너뛴다
            continue
        if found := pull_credentials({"data": secret.data}, ref):
            return found
    return None


def _arch(api: k8s.ApiClient, pod: dict[str, Any]) -> str:
    node = pod["spec"].get("nodeName")
    if node:
        try:
            return k8s.CoreV1Api(api).read_node(node, _request_timeout=_TIMEOUT).status.node_info.architecture
        except Exception:  # noqa: BLE001 — 노드를 못 읽는 kubeconfig 면 amd64 로 본다
            pass
    return "amd64"


def scan(api: k8s.ApiClient, cfg: dict[str, Any], pod: dict[str, Any], container: str,
         on_progress: Callable[[int, int], None], transport: Optional[httpx.BaseTransport] = None) -> dict[str, Any]:
    reg, c = _connect(api, cfg, pod, container, transport)
    with _slot(), reg:
        arch = _arch(api, pod)
        manifest, exact = reg.manifest(arch)
        rows = manifest["layers"]
        total = sum(int(r.get("size") or 0) for r in rows)
        if total > cfg["max_image_mb"] * 1024 * 1024:
            raise ImageFilesError(f"이미지가 {total // 1024 ** 2:,} MB 로 상한 {cfg['max_image_mb']:,} MB 를 넘음 — 설정에서 늘릴 수 있음", 422)
        made = L.commands(reg.config(manifest), len(rows))
        deadline, before = time.monotonic() + _TIME_LIMIT, 0
        indexes: list[list[L.Entry]] = []
        for row in rows:
            seen = [before]

            def on_bytes(n: int, seen: list[int] = seen) -> None:
                seen[0] += n
                on_progress(min(seen[0], total), total)

            indexes.append([] if L.unsupported(row) else _index(reg, row["digest"], deadline, on_bytes))
            before += int(row.get("size") or 0)
            on_progress(before, total)
        files = L.merge(indexes)
    return {
        "image": c["image"], "registry": reg.netloc, "arch": arch, "exact": exact, "size": total,
        "layers": [{"digest": r["digest"], "size": int(r.get("size") or 0), "command": made[i], "unsupported": L.unsupported(r)}
                   for i, r in enumerate(rows)],
        "files": files,
    }


def _index(reg: Registry, digest: str, deadline: float, on_bytes: Callable[[int], None]) -> list[L.Entry]:
    """레이어는 digest 로 고정이라 한 번 읽은 목록을 다시 쓴다. 저장소까지 키에 넣어 다른 저장소의 목록이 섞이지 않게 한다."""
    key = (reg.base, digest)
    with _cache_lock:
        packed = _cache.get(key)
        if packed is not None:
            _cache.move_to_end(key)
    if packed is not None:
        return [tuple(e) for e in json.loads(zlib.decompress(packed))]
    with reg.blob(digest) as chunks:
        out = L.read_index(chunks, deadline, on_bytes)
    packed = zlib.compress(json.dumps(out, separators=(",", ":")).encode(), 1)
    with _cache_lock:
        _cache[key] = packed
        while sum(map(len, _cache.values())) > _CACHE_BYTES:
            _cache.popitem(last=False)
    return out


def read_file(api: k8s.ApiClient, cfg: dict[str, Any], pod: dict[str, Any], container: str, layer: str, path: str,
              limit: int, transport: Optional[httpx.BaseTransport] = None) -> tuple[bytes, int]:
    reg, _ = _connect(api, cfg, pod, container, transport)
    with _slot(), reg:
        manifest, _ = reg.manifest(_arch(api, pod))
        if layer not in {r["digest"] for r in manifest["layers"]}:
            raise ImageFilesError("파드의 이미지가 바뀜 — 목록을 다시 여세요", 409)
        return L.read_file(lambda: reg.blob(layer), path, limit, time.monotonic() + _TIME_LIMIT)


def as_text(data: bytes) -> Optional[str]:
    """글자로 보일 수 있으면 글, 아니면 None. 끝에서 잘린 한 글자는 버린다."""
    if b"\0" in data:
        return None
    try:
        return codecs.getincrementaldecoder("utf-8")().decode(data)
    except UnicodeDecodeError:
        return None
