"""서비스 구성 — CONTAINERD 레지스트리 호스트 설정(``certs.d``) 수집·해석·비교(순수 함수 + SSH 수집 셸).

containerd 는 ``config_path``(보통 ``/etc/containerd/certs.d``) 아래 ``<레지스트리>/hosts.toml`` 로 미러·사설 인증서를 정한다.
config.toml 과 달리 이미지를 받을 때마다 다시 읽으므로 **바꿔도 containerd 를 재시작할 필요가 없다**.

스냅샷: ``containerd_config:{host}`` 의 ``data.registry_hosts`` —
``{"dirs": [...], "error": str|None, "registries": {ns: {"files": {name: FileInfo}}}}``.
FileInfo = ``{kind, size, mode, sha256?, content?, cert?, private?}``. 개인 키(``*.key`` · ``PRIVATE KEY`` 가 든 파일)는
**내용을 노드 밖으로 가져오지 않는다**(셸에서 걸러 크기·권한만).

설정 버전: ``ServiceConfigVersion.files`` — ``{"<ns>/hosts.toml": text, "<ns>/ca.crt": pem}``. 개인 키는 넣지 않는다.
노드 그룹 버전은 재정의할 레지스트리의 파일만 담고, 실효 파일 = 기본 파일에서 그 레지스트리를 통째로 바꾼 것.
"""
from __future__ import annotations

import hashlib
import json
import re
import shlex
from datetime import datetime
from typing import Any, Iterable, Optional

from app.services.number_format import fmt_num
from app.services.service_config import current as C

DEFAULT_DIR = "/etc/containerd/certs.d"
HEADER = "===CTD_CERTS==="
END = "===CTD_END==="
PRIVATE = "===CTD_PRIVATE==="
MAX_FILE_BYTES = 65536
BACKUP_MARK = ".pep-bak-"
CONFIG_PATH_KEYS = (
    'plugins."io.containerd.grpc.v1.cri".registry.config_path',
    'plugins."io.containerd.cri.v1.images".registry.config_path',
)
NS_RE = re.compile(r"^[A-Za-z0-9_.:\-]+$")       # docker.io · registry.local:5000 · _default
FILE_RE = re.compile(r"^[A-Za-z0-9_.\-]+$")
DIR_RE = re.compile(r"^/[A-Za-z0-9_./\-]+$")
CERT_EXT = (".crt", ".pem", ".cert")
CAPABILITIES = ("pull", "resolve", "push")
HOST_KEYS = ("capabilities", "skip_verify", "ca", "client", "override_path", "header")


# ── 경로·종류 ─────────────────────────────────────────────────────────────────

def dirs_from_flat(flat: dict[str, Any]) -> list[str]:
    """config.toml 평탄화 값 → certs.d 디렉터리 목록(``:`` 로 여러 개 가능). 없으면 빈 목록."""
    for k in CONFIG_PATH_KEYS:
        v = str(flat.get(k) or "").strip()
        if v:
            return [p for p in (s.strip() for s in v.split(":")) if p and DIR_RE.match(p)]
    return []


def file_kind(name: str, info: Optional[dict[str, Any]] = None) -> str:
    """hosts · ca · client_cert · key · other."""
    n = name.lower()
    if n == "hosts.toml":
        return "hosts"
    if n.endswith(".key") or (info or {}).get("private"):
        return "key"
    if n.endswith(CERT_EXT):
        return "client_cert" if "client" in n else "ca"
    return "other"


def managed(name: str, info: Optional[dict[str, Any]] = None) -> bool:
    """설정 버전에 담는 파일 — hosts.toml 과 인증서(공개). 키·기타는 감시만."""
    return file_kind(name, info) in ("hosts", "ca", "client_cert")


# ── SSH 수집 셸 ───────────────────────────────────────────────────────────────

def collect_script(dirs: list[str], max_files: int = 200) -> str:
    """디렉터리마다 ``<dir>/<ns>/<file>`` 를 훑어 머리줄 + 내용(키는 내용 없이)을 낸다. sh 호환."""
    safe = [d.rstrip("/") for d in dirs if DIR_RE.match(d)]
    if not safe:
        return "true"
    quoted = " ".join(shlex.quote(d) for d in safe)
    return (
        f"for d in {quoted}; do [ -d \"$d\" ] || continue; "
        f"find \"$d\" -mindepth 2 -maxdepth 2 -type f 2>/dev/null | sort | head -n {int(max_files)} | "
        "while IFS= read -r f; do "
        "st=$(stat -c '%s|%a' \"$f\" 2>/dev/null); "
        f"echo \"{HEADER}:$f|$st\"; "
        "case \"$f\" in *.key) echo '" + PRIVATE + "';; "
        "*) if grep -q 'PRIVATE KEY' \"$f\" 2>/dev/null; then echo '" + PRIVATE + "'; "
        f"else head -c {MAX_FILE_BYTES} \"$f\"; echo; fi;; esac; "
        f"echo '{END}'; done; done"
    )


def collect_command(dirs: list[str], sudo: str = "", max_files: int = 200) -> str:
    return f"{sudo}sh -c {shlex.quote(collect_script(dirs, max_files))}"


def parse_collect_output(text: str, dirs: list[str]) -> dict[str, Any]:
    """수집 셸 출력 → ``registries``. 디렉터리 밖·이름 규칙 밖 파일은 버린다."""
    registries: dict[str, dict[str, Any]] = {}
    roots = sorted((d.rstrip("/") for d in dirs), key=len, reverse=True)
    blocks = (text or "").split(f"{HEADER}:")[1:]
    for block in blocks:
        head, _, rest = block.partition("\n")
        body = rest.split(f"\n{END}", 1)[0] if f"\n{END}" in rest else rest.split(END, 1)[0]
        parts = head.strip().split("|")
        path = parts[0]
        root = next((r for r in roots if path.startswith(r + "/")), None)
        if root is None:
            continue
        rel = path[len(root) + 1:].split("/")
        if len(rel) != 2 or not NS_RE.match(rel[0]) or not FILE_RE.match(rel[1]):
            continue
        if BACKUP_MARK in rel[0] or BACKUP_MARK in rel[1]:  # PEP 적용이 남긴 백업(.pep-bak-v{n})은 레지스트리·파일이 아니다
            continue
        ns, name = rel
        info: dict[str, Any] = {"size": _int(parts[1] if len(parts) > 1 else None), "mode": (parts[2] if len(parts) > 2 else None) or None}
        if body.strip() == PRIVATE:
            info["private"] = True
        else:
            content = body  # 셸이 내용 뒤에 붙인 줄바꿈은 END 앞에서 split 이 이미 떼었다
            info["sha256"] = sha(content)
            info["content"] = content
        info["kind"] = file_kind(name, info)
        if info["kind"] in ("ca", "client_cert") and info.get("content"):
            info["cert"] = cert_info(info["content"])
        if info["kind"] == "hosts" and info.get("content") is not None:
            try:
                parse_hosts_toml(info["content"])
            except Exception as exc:  # noqa: BLE001
                info["parse_error"] = str(exc)[:200]
        if info["kind"] == "key":
            info.pop("content", None)
            info.pop("sha256", None)
        registries.setdefault(ns, {"files": {}})["files"][name] = info
    return {"dirs": [d.rstrip("/") for d in dirs], "error": None, "registries": registries}


def _int(v: Any) -> Optional[int]:
    try:
        return int(v)
    except (TypeError, ValueError):
        return None


def sha(text: str) -> str:
    return hashlib.sha256((text or "").encode("utf-8", errors="replace")).hexdigest()


# ── 인증서 ───────────────────────────────────────────────────────────────────

def cert_info(pem: str) -> dict[str, Any]:
    """PEM 첫 인증서의 subject·issuer·만료·SHA-256 지문. 실패는 ``error``."""
    try:
        from cryptography import x509
        from cryptography.hazmat.primitives import hashes

        cert = x509.load_pem_x509_certificate((pem or "").encode())
        not_after = getattr(cert, "not_valid_after_utc", None) or cert.not_valid_after
        return {
            "subject": cert.subject.rfc4514_string()[:300],
            "issuer": cert.issuer.rfc4514_string()[:300],
            "not_after": not_after.replace(tzinfo=None).isoformat(),
            "fingerprint": cert.fingerprint(hashes.SHA256()).hex(),
        }
    except Exception as exc:  # noqa: BLE001
        return {"error": f"인증서 해석 실패: {str(exc)[:120]}"}


def days_left(not_after: Optional[str], now: datetime) -> Optional[int]:
    if not not_after:
        return None
    try:
        return (datetime.fromisoformat(not_after) - now).days
    except ValueError:
        return None


def expiry_level(days: Optional[int], warn_days: int) -> str:
    if days is None:
        return "ok"
    if days < 0:
        return "critical"
    return "warning" if days <= warn_days else "ok"


# ── hosts.toml ────────────────────────────────────────────────────────────────

def parse_hosts_toml(text: str) -> dict[str, Any]:
    import tomllib

    return tomllib.loads(text or "")


def semantic(text: Optional[str]) -> Optional[str]:
    """비교용 — hosts.toml 을 해석한 값(주석·공백·순서 무시). 해석 실패면 원문."""
    if text is None:
        return None
    try:
        return json.dumps(C.flatten_toml(parse_hosts_toml(text)), sort_keys=True, ensure_ascii=False)
    except Exception:  # noqa: BLE001
        return text.strip()


def same_file(name: str, a: Optional[str], b: Optional[str]) -> bool:
    if a is None or b is None:
        return a is b
    if name == "hosts.toml":
        return semantic(a) == semantic(b)
    return "".join(a.split()) == "".join(b.split())


def _json_val(v: Any) -> str:
    return json.dumps(v, ensure_ascii=False)


def to_form(text: Optional[str]) -> dict[str, Any]:
    """hosts.toml → 편집 폼(목록 위주 — 응답 키 camelCase 변환에 망가지지 않게 이름은 값 자리에 둔다)."""
    if text is None:
        return {"server": None, "hosts": [], "extra": [], "parse_error": None}
    try:
        doc = parse_hosts_toml(text)
    except Exception as exc:  # noqa: BLE001
        return {"server": None, "hosts": [], "extra": [], "parse_error": str(exc)[:200]}
    hosts = []
    for url, h in (doc.get("host") or {}).items():
        h = h if isinstance(h, dict) else {}
        hosts.append({
            "url": url,
            "capabilities": h.get("capabilities") if isinstance(h.get("capabilities"), list) else None,
            "skip_verify": h.get("skip_verify") if isinstance(h.get("skip_verify"), bool) else None,
            "ca": h.get("ca") if isinstance(h.get("ca"), (str, list)) else None,
            "client": h.get("client") if isinstance(h.get("client"), (str, list)) else None,
            "override_path": h.get("override_path") if isinstance(h.get("override_path"), bool) else None,
            "header": [{"name": k, "values": v if isinstance(v, list) else [v]}
                       for k, v in (h.get("header") or {}).items()] if isinstance(h.get("header"), dict) else [],
            "extra": [{"key": k, "value": _json_val(v)} for k, v in h.items() if k not in HOST_KEYS],
        })
    extra = [{"key": k, "value": _json_val(v)} for k, v in doc.items() if k not in ("server", "host")]
    return {"server": doc.get("server") if isinstance(doc.get("server"), str) else None,
            "hosts": hosts, "extra": extra, "parse_error": None}


def validate_hosts_toml(text: str) -> None:
    """저장 전 검사 — TOML 해석, host 키는 http(s) URL, capabilities 는 pull·resolve·push."""
    try:
        doc = parse_hosts_toml(text)
    except Exception as exc:  # noqa: BLE001
        raise ValueError(f"TOML 해석 실패: {str(exc)[:160]}") from exc
    server = doc.get("server")
    if server is not None and not (isinstance(server, str) and re.match(r"^https?://", server)):
        raise ValueError("server 는 http:// 또는 https:// 로 시작해야 합니다.")
    hosts = doc.get("host") or {}
    if not isinstance(hosts, dict):
        raise ValueError("host 는 표([host.\"https://…\"])여야 합니다.")
    for url, h in hosts.items():
        if not re.match(r"^https?://", url):
            raise ValueError(f"host 주소는 http:// 또는 https:// 로 시작해야 합니다: {url}")
        caps = (h or {}).get("capabilities")
        if caps is not None and (not isinstance(caps, list) or any(c not in CAPABILITIES for c in caps)):
            raise ValueError(f"{url}: capabilities 는 pull·resolve·push 중에서만 고릅니다.")


# ── 설정 버전 파일 ────────────────────────────────────────────────────────────

def split_key(key: str) -> tuple[str, str]:
    ns, _, name = key.partition("/")
    return ns, name


def validate_files(files: dict[str, Any]) -> dict[str, str]:
    """버전에 담을 파일 맵 검사 → 정리된 맵. 개인 키·이름 규칙 밖·64KB 초과는 거절."""
    out: dict[str, str] = {}
    for key, content in (files or {}).items():
        ns, name = split_key(str(key))
        if not NS_RE.match(ns) or not FILE_RE.match(name) or ns in (".", ".."):
            raise ValueError(f"파일 이름이 올바르지 않습니다: {key}")
        if not isinstance(content, str):
            raise ValueError(f"{key}: 내용은 문자열이어야 합니다.")
        if len(content.encode()) > MAX_FILE_BYTES:
            raise ValueError(f"{key}: 64KB 를 넘습니다.")
        if "PRIVATE KEY" in content or name.lower().endswith(".key"):
            raise ValueError(f"{key}: 개인 키는 설정 버전에 담지 않습니다(노드에서 직접 관리).")
        kind = file_kind(name)
        if kind == "hosts":
            validate_hosts_toml(content)
        elif kind in ("ca", "client_cert"):
            if "BEGIN CERTIFICATE" not in content:
                raise ValueError(f"{key}: PEM 인증서가 아닙니다.")
        else:
            raise ValueError(f"{key}: hosts.toml 과 인증서(.crt·.pem·.cert)만 담을 수 있습니다.")
        out[f"{ns}/{name}"] = content if content.endswith("\n") else content + "\n"
    return out


def namespaces(files: dict[str, Any]) -> list[str]:
    return sorted({split_key(k)[0] for k in (files or {})})


def merge_scope(base: Optional[dict[str, str]], overrides: Optional[dict[str, str]]) -> dict[str, str]:
    """그룹 실효 파일 — 기본 파일에서 재정의한 레지스트리를 통째로 바꾼다."""
    base = dict(base or {})
    over = dict(overrides or {})
    ns = set(namespaces(over))
    return {**{k: v for k, v in base.items() if split_key(k)[0] not in ns}, **over}


def diff_files(a: Optional[dict[str, str]], b: Optional[dict[str, str]]) -> list[dict[str, Any]]:
    """버전 비교·적용 변경 행 — key 는 ``certs.d/<ns>/<file>``, 값은 짧은 해시(본문은 화면이 따로 받는다)."""
    a, b = dict(a or {}), dict(b or {})
    out = []
    for k in sorted(set(a) | set(b)):
        name = split_key(k)[1]
        if k in a and k in b and same_file(name, a[k], b[k]):
            continue
        change = "added" if k not in a else ("removed" if k not in b else "changed")
        out.append({"key": f"certs.d/{k}", "a": sha(a[k])[:12] if k in a else None,
                    "b": sha(b[k])[:12] if k in b else None, "change": change})
    return out


def import_files(node_regs: dict[str, dict[str, Any]]) -> tuple[dict[str, str], list[str]]:
    """노드별 수집 결과 → V1 파일(레지스트리는 하나라도 있으면 포함, 파일 내용은 노드 다수값). 반환 (파일, 노드마다 다른 키)."""
    by_key: dict[str, dict[str, int]] = {}
    for regs in node_regs.values():
        for ns, reg in (regs or {}).items():
            for name, info in (reg.get("files") or {}).items():
                if managed(name, info) and isinstance(info.get("content"), str):
                    cnt = by_key.setdefault(f"{ns}/{name}", {})
                    cnt[info["content"]] = cnt.get(info["content"], 0) + 1
    files: dict[str, str] = {}
    mixed: list[str] = []
    for k, cnt in sorted(by_key.items()):
        files[k] = max(sorted(cnt), key=lambda c: cnt[c])
        if len(cnt) > 1:
            mixed.append(f"certs.d/{k}")
    return files, mixed


# ── 스냅샷 비교(변경 감지·드리프트) ───────────────────────────────────────────

def node_regs_of(snaps: Iterable[Any]) -> tuple[dict[str, Optional[dict[str, Any]]], list[str]]:
    """``containerd_config:{host}`` 스냅샷들 → ({노드: 레지스트리 | None}, 수집 디렉터리 목록)."""
    regs: dict[str, Optional[dict[str, Any]]] = {}
    dirs: set[str] = set()
    for s in snaps:
        if not str(s.component).startswith("containerd_config:"):
            continue
        node = s.component.split(":", 1)[1]
        regs[node] = snapshot_regs(s.data)
        rh = (s.data or {}).get("registry_hosts") if isinstance(s.data, dict) else None
        if isinstance(rh, dict):
            dirs.update(d for d in (rh.get("dirs") or []) if isinstance(d, str))
    return regs, sorted(dirs)


def snapshot_regs(data: Any) -> Optional[dict[str, Any]]:
    """스냅샷의 레지스트리 수집 결과. certs.d 를 수집하지 않은 스냅샷이면 None(모름 — 없음과 다르다)."""
    rh = (data or {}).get("registry_hosts") if isinstance(data, dict) else None
    if not isinstance(rh, dict) or rh.get("error"):
        return None
    return rh.get("registries") or {}


def diff_registry(prev_data: Any, new_data: Any) -> list[dict[str, Any]]:
    """같은 노드 두 스냅샷의 레지스트리 파일 변경. 어느 쪽이든 수집 안 했으면 비교하지 않는다."""
    a, b = snapshot_regs(prev_data), snapshot_regs(new_data)
    if a is None or b is None:
        return []

    def flat(regs: dict[str, Any]) -> dict[str, dict[str, Any]]:
        return {f"{ns}/{n}": i for ns, r in regs.items() for n, i in (r.get("files") or {}).items()}

    fa, fb = flat(a), flat(b)
    out = []
    for k in sorted(set(fa) | set(fb)):
        ia, ib = fa.get(k), fb.get(k)
        name = split_key(k)[1]
        if ia and ib:
            if ia.get("private") or ib.get("private"):
                if (ia.get("size"), ia.get("mode")) == (ib.get("size"), ib.get("mode")):
                    continue
            elif same_file(name, ia.get("content"), ib.get("content")) and ia.get("mode") == ib.get("mode"):
                continue
        out.append({"key": f"certs.d/{k}", "old": _short(ia), "new": _short(ib)})
    return out


def _short(info: Optional[dict[str, Any]]) -> Optional[str]:
    if info is None:
        return None
    if info.get("private"):
        return f"키 {fmt_num(info.get('size'))}B {info.get('mode') or ''}".strip()
    return f"{(info.get('sha256') or '')[:12]} {info.get('mode') or ''}".strip()


def drift_rows(expected: dict[str, str], node_regs: dict[str, Optional[dict[str, Any]]], *, group_id: Optional[str],
               group_name: str, baseline_version_no: int,
               baseline_version_label: Optional[str] = None) -> list[dict[str, Any]]:
    """기준 버전 파일과 노드 파일이 다른 것 — 노드 레지스트리 수집이 없는(None) 노드는 건너뛴다."""
    rows: list[dict[str, Any]] = []
    for node, regs in sorted(node_regs.items()):
        if regs is None:
            continue
        for k, want in sorted(expected.items()):
            ns, name = split_key(k)
            info = ((regs.get(ns) or {}).get("files") or {}).get(name)
            if info is not None and same_file(name, want, info.get("content")):
                continue
            rows.append({"key": f"certs.d/{k}", "node": node,
                         "current": "없음" if info is None else f"다름({(info.get('sha256') or '')[:8]})",
                         "expected": f"{baseline_version_label or f'V{baseline_version_no}'}({sha(want)[:8]})",
                         "group_id": group_id, "group_name": group_name, "baseline_version_no": baseline_version_no,
                         "baseline_version_label": baseline_version_label})
    return rows


def expiry_rows(node_regs: dict[str, Optional[dict[str, Any]]], warn_days: int, now: datetime) -> list[dict[str, Any]]:
    """인증서 만료 임박·만료 — 파일(레지스트리·이름·지문)별로 묶어 노드 목록."""
    by: dict[tuple[str, str, str], dict[str, Any]] = {}
    for node, regs in sorted(node_regs.items()):
        for ns, reg in (regs or {}).items():
            for name, info in (reg.get("files") or {}).items():
                cert = info.get("cert") or {}
                d = days_left(cert.get("not_after"), now)
                lv = expiry_level(d, warn_days)
                if lv == "ok":
                    continue
                row = by.setdefault((ns, name, cert.get("fingerprint") or ""), {
                    "key": f"certs.d/{ns}/{name}", "registry": ns, "file": name, "subject": cert.get("subject"),
                    "not_after": cert.get("not_after"), "days_left": d, "level": lv, "nodes": []})
                row["nodes"].append(node)
    return sorted(by.values(), key=lambda r: (r["days_left"] if r["days_left"] is not None else 0, r["key"]))


# ── 화면 데이터 ───────────────────────────────────────────────────────────────

def _strip_file(name: str, info: dict[str, Any]) -> dict[str, Any]:
    return {"name": name, "kind": info.get("kind") or file_kind(name, info), "size": info.get("size"),
            "mode": info.get("mode"), "sha256": info.get("sha256"), "private": bool(info.get("private")),
            "cert": info.get("cert"), "parse_error": info.get("parse_error")}


def registry_view(node_regs: dict[str, Optional[dict[str, Any]]], files: dict[str, str],
                  base_files: Optional[dict[str, str]], override_ns: Optional[Iterable[str]],
                  warn_days: int, now: datetime, dirs: Optional[list[str]] = None) -> dict[str, Any]:
    """레지스트리 탭 — 레지스트리마다 버전 내용(폼)·노드 값 묶음·파일 표. ``files`` 는 범위의 실효 버전 파일."""
    collected = {n: r for n, r in node_regs.items() if r is not None}
    all_ns = set(namespaces(files))
    for regs in collected.values():
        all_ns |= set(regs)
    over = set(override_ns or [])
    out = []
    for ns in sorted(all_ns, key=lambda s: (s != "_default", s)):
        want = files.get(f"{ns}/hosts.toml")
        groups: dict[str, dict[str, Any]] = {}
        file_rows: dict[str, dict[str, Any]] = {}
        missing: list[str] = []
        for node, regs in sorted(collected.items()):
            reg = regs.get(ns)
            if reg is None:
                missing.append(node)
                continue
            finfo = reg.get("files") or {}
            text = (finfo.get("hosts.toml") or {}).get("content")
            gk = semantic(text) or ""
            g = groups.setdefault(gk, {"nodes": [], "text": text, "same_as_version": want is not None and same_file("hosts.toml", want, text)})
            g["nodes"].append(node)
            for name, info in finfo.items():
                row = file_rows.setdefault(name, {**_strip_file(name, info), "nodes": [], "variants": set(),
                                                  "in_version": f"{ns}/{name}" in files,
                                                  "same_as_version": None})
                row["nodes"].append(node)
                row["variants"].add(info.get("sha256") or f"{info.get('size')}|{info.get('mode')}")
                if row["in_version"]:
                    same = same_file(name, files[f"{ns}/{name}"], info.get("content"))
                    row["same_as_version"] = same if row["same_as_version"] in (None, True) else False
        for k in files:
            kns, name = split_key(k)
            if kns == ns and name not in file_rows:
                file_rows[name] = {"name": name, "kind": file_kind(name), "size": len(files[k].encode()), "mode": None,
                                   "sha256": sha(files[k]), "private": False,
                                   "cert": cert_info(files[k]) if file_kind(name) in ("ca", "client_cert") else None,
                                   "parse_error": None, "nodes": [], "variants": set(), "in_version": True,
                                   "same_as_version": False}
        frows = []
        for row in sorted(file_rows.values(), key=lambda r: (r["kind"] != "hosts", r["name"])):
            d = days_left((row.get("cert") or {}).get("not_after"), now)
            frows.append({**{k: v for k, v in row.items() if k != "variants"}, "variant_count": len(row["variants"]),
                          "days_left": d, "expiry_level": expiry_level(d, warn_days)})
        glist = sorted(groups.values(), key=lambda g: (-len(g["nodes"]), not g["same_as_version"]))
        drift_nodes = sorted({n for g in glist if want is not None and not g["same_as_version"] for n in g["nodes"]}
                             | (set(missing) if want is not None else set()))
        out.append({
            "ns": ns,
            "in_version": want is not None or any(split_key(k)[0] == ns for k in files),
            "overridden": ns in over,
            "inherited_text": (base_files or {}).get(f"{ns}/hosts.toml") if base_files is not None else None,
            "version_text": want,
            "form": to_form(want if want is not None else (glist[0]["text"] if glist else None)),
            "node_groups": [{"nodes": g["nodes"], "text": g["text"], "same_as_version": g["same_as_version"]} for g in glist],
            "missing_nodes": missing,
            "drift_nodes": drift_nodes,
            "files": frows,
            "expiry_level": max((f["expiry_level"] for f in frows), key=lambda lv: {"ok": 0, "warning": 1, "critical": 2}[lv], default="ok"),
            "version_files": [{"name": split_key(k)[1], "content": v} for k, v in sorted(files.items()) if split_key(k)[0] == ns],
        })
    return {
        "registries": out,
        "collected_nodes": sorted(collected),
        "uncollected_nodes": sorted(n for n, r in node_regs.items() if r is None),
        "dirs": sorted(set(dirs or [])),
        "warn_days": warn_days,
        "managed": bool(files),
    }
