"""AIStor(MinIO) mc 읽기 전용 실행기 — 어시스턴트 도구 ``aistor_mc`` 와 공통 서비스 수집기가 함께 쓴다.

- **조회 동작만** 정해진 표(``ACTIONS``)로 허용한다. 사용자·모델이 mc 인자를 직접 쓰지 않는다
  (rm·mb·cp·admin user add 같은 쓰기 명령은 만들 방법이 없다).
- 접속 정보는 공통 서비스 인스턴스(종류 ``aistor``)에 암호화 저장된 access key/secret key 를 쓴다.
  키는 ``MC_HOST_<alias>`` 환경변수로만 넘기고 argv 에 넣지 않는다 — ``command_trace`` 가 기록하는 실행 명령
  (관리자 로그)에 키가 남지 않는다. 설정 디렉터리는 실행마다 임시로 만들고 지운다(alias 가 디스크에 남지 않음).
- 버킷·경로는 형식을 검사하고 ``-`` 로 시작하는 값을 거부한다(옵션 주입 방지). 셸을 거치지 않는다(argv 목록).
- mc 가 없으면(이미지에 안 들어간 폐쇄망 등) 예외 대신 구조화된 오류를 돌려준다(fail-safe).
"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
import tempfile
from dataclasses import dataclass, field
from typing import Any, Optional
from urllib.parse import quote, urlsplit

ALIAS = "pep"
DEFAULT_TIMEOUT = 30
MAX_TIMEOUT = 120
MAX_ROWS = 200
MAX_OUTPUT = 400_000

BUCKET_RE = re.compile(r"^[a-z0-9][a-z0-9.\-]{1,62}$")
_CTRL_RE = re.compile(r"[\x00-\x1f\x7f]")

# 동작 → (mc 인자 틀, 버킷 필요 여부, 경로 허용 여부, 화면 이름)
# 틀의 {target} 은 alias[/bucket[/prefix]] 로 채운다.
ACTIONS: dict[str, tuple[tuple[str, ...], bool, bool, str]] = {
    "buckets": (("ls", "{target}"), False, False, "버킷 목록"),
    "du": (("du", "--depth", "1", "{target}"), False, True, "용량"),
    "ls": (("ls", "{target}"), True, True, "객체 목록"),
    "stat": (("stat", "{target}"), True, True, "버킷·객체 정보"),
    "versioning": (("version", "info", "{target}"), True, False, "버전 관리"),
    "quota": (("quota", "info", "{target}"), True, False, "쿼터"),
    "ilm": (("ilm", "rule", "ls", "{target}"), True, False, "수명 주기(ILM) 규칙"),
    "info": (("admin", "info", "{target}"), False, False, "서버 상태"),
}
ACTION_NAMES = tuple(ACTIONS)


class McError(Exception):
    """사용자·모델에게 그대로 보여 줄 사유."""


@dataclass
class McResult:
    status: str                         # ok | error
    action: str
    command: str = ""                   # 키 없는 표시용 명령
    rows: list[dict[str, Any]] = field(default_factory=list)
    error: str = ""
    stderr: str = ""


def _validate_bucket(bucket: Optional[str], required: bool) -> str:
    b = (bucket or "").strip().strip("/")
    if not b:
        if required:
            raise McError("bucket 인자가 필요합니다")
        return ""
    if not BUCKET_RE.match(b) or ".." in b:
        raise McError(f"버킷 이름 형식이 아닙니다: {b[:80]}")
    return b


def _validate_prefix(prefix: Optional[str]) -> str:
    p = (prefix or "").strip().lstrip("/")
    if not p:
        return ""
    if len(p) > 512 or _CTRL_RE.search(p) or ".." in p.split("/") or p.startswith("-"):
        raise McError("경로(prefix) 형식이 올바르지 않습니다")
    return p


def build_args(action: str, bucket: Optional[str] = None, prefix: Optional[str] = None) -> list[str]:
    """허용 동작 → mc 인자(--json 포함). 형식이 틀리면 McError."""
    spec = ACTIONS.get((action or "").strip().lower())
    if spec is None:
        raise McError(f"지원하지 않는 동작: {action} (가능: {', '.join(ACTION_NAMES)})")
    tmpl, need_bucket, allow_prefix, _ = spec
    b = _validate_bucket(bucket, need_bucket)
    p = _validate_prefix(prefix) if allow_prefix else ""
    target = ALIAS + (f"/{b}" if b else "") + (f"/{p}" if b and p else "")
    return ["--json", "--no-color", *[a.replace("{target}", target) for a in tmpl]]


def host_env(endpoint: str, access_key: str, secret_key: str) -> str:
    """``MC_HOST_<alias>`` 값 — scheme://AK:SK@host[:port]. 키는 URL 인코딩."""
    url = (endpoint or "").strip().rstrip("/")
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.netloc:
        raise McError("엔드포인트는 http(s)://호스트[:포트] 형식이어야 합니다")
    host = parts.netloc.rsplit("@", 1)[-1]
    return f"{parts.scheme}://{quote(access_key, safe='')}:{quote(secret_key, safe='')}@{host}"


def _parse_lines(stdout: str) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for line in (stdout or "").splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            obj = json.loads(line)
        except ValueError:
            rows.append({"text": line[:500]})
            continue
        if isinstance(obj, dict):
            rows.append(obj)
    return rows


def _error_of(rows: list[dict[str, Any]]) -> str:
    for r in rows:
        if r.get("status") == "error":
            err = r.get("error") or {}
            if isinstance(err, dict):
                cause = (err.get("cause") or {}).get("message") if isinstance(err.get("cause"), dict) else ""
                return str(err.get("message") or "") + (f" — {cause}" if cause else "")
            return str(err)
    return ""


def run(*, endpoint: str, access_key: str, secret_key: str, action: str, bucket: Optional[str] = None,
        prefix: Optional[str] = None, mc_path: str = "mc", tls_verify: bool = True,
        timeout: int = DEFAULT_TIMEOUT) -> McResult:
    """mc 1회 실행(동기). 검증 실패는 McError, 실행 실패는 status=error 로 돌려준다."""
    args = build_args(action, bucket, prefix)
    if not access_key or not secret_key:
        raise McError("AIStor access key/secret key 가 등록되지 않았습니다(공통 서비스 ▸ 인스턴스 편집 ▸ 자격증명)")
    env_host = host_env(endpoint, access_key, secret_key)
    mc = (mc_path or "mc").strip() or "mc"
    if _CTRL_RE.search(mc) or " " in mc:
        raise McError("mc 경로 형식이 올바르지 않습니다")
    exe = shutil.which(mc)
    if exe is None:
        return McResult("error", action, error=f"mc 를 찾을 수 없습니다({mc}) — 백엔드 이미지에 mc 설치 또는 mc 경로 설정 확인")
    if not tls_verify:
        args.insert(0, "--insecure")
    display = " ".join([mc, *args])
    timeout = max(1, min(int(timeout or DEFAULT_TIMEOUT), MAX_TIMEOUT))
    cfg = tempfile.mkdtemp(prefix="pep-mc-")
    try:
        env = {"PATH": "/usr/local/bin:/usr/bin:/bin", "HOME": cfg, "MC_CONFIG_DIR": cfg,
               f"MC_HOST_{ALIAS}": env_host, "MC_DISABLE_PAGER": "1"}
        try:
            proc = subprocess.run([exe, *args], capture_output=True, text=True, timeout=timeout, env=env)
        except subprocess.TimeoutExpired:
            return McResult("error", action, command=display, error=f"제한 시간 {timeout}초 초과")
        except OSError as exc:
            return McResult("error", action, command=display, error=f"mc 실행 실패: {exc}")
    finally:
        shutil.rmtree(cfg, ignore_errors=True)
    def _scrub(text: str) -> str:  # mc 오류가 접속 URL 을 되울려도 키는 남기지 않는다
        for secret in {access_key, secret_key, quote(access_key, safe=""), quote(secret_key, safe="")}:
            if secret and len(secret) >= 4:  # 너무 짧은 값은 결과 글자를 망가뜨리므로 건너뛴다
                text = text.replace(secret, "***")
        return text

    proc.stdout, proc.stderr = _scrub(proc.stdout or ""), _scrub(proc.stderr or "")
    rows = _parse_lines(proc.stdout[:MAX_OUTPUT])
    err = _error_of(rows)
    if proc.returncode != 0 or err:
        msg = err or (proc.stderr or "").strip()[:300] or f"exit {proc.returncode}"
        return McResult("error", action, command=display, rows=rows[:MAX_ROWS], error=msg,
                        stderr=(proc.stderr or "")[:2000])
    return McResult("ok", action, command=display, rows=rows[:MAX_ROWS])


# ── 결과 → 사람이 읽는 줄 ─────────────────────────────────────────────

def _size(n: Any) -> str:
    try:
        v = float(n)
    except (TypeError, ValueError):
        return str(n or "")
    for unit in ("B", "KiB", "MiB", "GiB", "TiB", "PiB"):
        if v < 1024 or unit == "PiB":
            return f"{v:.0f}{unit}" if unit == "B" else f"{v:.1f}{unit}"
        v /= 1024
    return str(n)


def format_rows(action: str, rows: list[dict[str, Any]]) -> list[str]:
    out: list[str] = []
    for r in rows:
        if action in ("buckets", "ls"):
            kind = "dir" if r.get("type") == "folder" else "obj"
            out.append(f"{r.get('key', '')}\t{kind}\t{_size(r.get('size'))}\t{r.get('lastModified', '')}")
        elif action == "du":
            line = f"{r.get('prefix') or r.get('key') or '/'}\t{_size(r.get('size'))}\t객체 {r.get('objects', '')}"
            if r.get("versions"):
                line += f"\t버전 {r.get('versions')}"
            out.append(line)
        elif action == "info":
            info = r.get("info") or {}
            servers = info.get("servers") or []
            out.append(f"mode={info.get('mode', '')} region={info.get('region', '')} 서버 {len(servers)}대")
            for s in servers[:50]:
                drives = s.get("drives") or []
                bad = sum(1 for d in drives if (d.get("state") or "ok") != "ok")
                out.append(f"{s.get('endpoint', '')}\t{s.get('state', '')}\t{s.get('version', '')}\t드라이브 {len(drives)}(이상 {bad})")
        else:
            slim = {k: v for k, v in r.items() if k not in ("status",)}
            out.append(json.dumps(slim, ensure_ascii=False)[:800])
    return out


def bucket_names(rows: list[dict[str, Any]]) -> list[str]:
    return sorted(str(r.get("key", "")).rstrip("/") for r in rows if r.get("key"))
