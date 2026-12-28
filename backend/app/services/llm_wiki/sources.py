"""위키 문서 소스 읽기 — git(HTTPS) · path(서버 디렉터리) · upload(화면 업로드).

반환은 ``[(상대 경로, 본문)]`` 이다. 동기화(``sync.py``)가 sha 로 바뀐 문서만 다시 자른다.

- git: ``git clone --depth 1`` 을 임시 디렉터리에 받는다. 토큰은 argv 에 넣지 않고 ``GIT_CONFIG_*`` 환경변수의
  ``http.extraHeader`` 로만 넘긴다(프로세스 목록·로그에 남지 않게). 실행 명령은 ``command_trace.record`` 로
  남는다(관리자만 보는 cmd 줄). HTTPS/HTTP URL 만 받는다 — SSH 키는 다루지 않는다.
- 토큰은 소스 행에 저장하지 않는다. ``credential_ref`` = ``credential:<이름>``(Settings ▸ AI·LLM ▸ 자격 증명) 또는
  ``env:<변수>`` 만 둔다.
"""
from __future__ import annotations

import base64
import fnmatch
import io
import os
import shutil
import subprocess
import tempfile
import zipfile
from pathlib import Path, PurePosixPath
from typing import Callable, Iterable, Optional

from sqlalchemy.orm import Session

from app.services import command_trace

TEXT_EXTS = (".md", ".markdown", ".mdx", ".txt")
MAX_FILE_BYTES = 2 * 1024 * 1024
MAX_FILES = 5000
GIT_TIMEOUT = 180

Log = Callable[[str, str], None]


class SourceError(Exception):
    """사용자에게 그대로 보여 줄 수 있는 소스 읽기 실패 사유."""


def _match(rel: str, includes: Iterable[str], excludes: Iterable[str]) -> bool:
    rel = rel.replace("\\", "/")
    inc = [g for g in includes if g] or ["**/*.md"]

    def hit(pattern: str) -> bool:
        if fnmatch.fnmatch(rel, pattern):
            return True
        # "**/x" 는 최상위 파일도 포함한다
        return pattern.startswith("**/") and fnmatch.fnmatch(rel, pattern[3:])

    if not any(hit(g) for g in inc):
        return False
    return not any(hit(g) for g in excludes if g)


def _decode(raw: bytes) -> Optional[str]:
    for enc in ("utf-8", "utf-8-sig", "cp949"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return None


def read_dir(root: Path, includes: list[str], excludes: list[str], log: Log) -> list[tuple[str, str]]:
    root = root.resolve()
    if not root.is_dir():
        raise SourceError(f"디렉터리를 찾을 수 없습니다: {root}")
    out: list[tuple[str, str]] = []
    skipped = 0
    for path in sorted(root.rglob("*")):
        if not path.is_file() or path.suffix.lower() not in TEXT_EXTS:
            continue
        # 심볼릭 링크로 루트 밖을 가리키는 파일은 읽지 않는다
        try:
            real = path.resolve()
            real.relative_to(root)
        except (ValueError, OSError):
            continue
        rel = str(PurePosixPath(path.relative_to(root).as_posix()))
        if any(part.startswith(".") for part in PurePosixPath(rel).parts):
            continue
        if not _match(rel, includes, excludes):
            continue
        if path.stat().st_size > MAX_FILE_BYTES:
            skipped += 1
            log("warn", f"건너뜀(2MiB 초과): {rel}")
            continue
        text = _decode(path.read_bytes())
        if text is None:
            skipped += 1
            log("warn", f"건너뜀(문자 인코딩을 읽을 수 없음): {rel}")
            continue
        out.append((rel, text))
        if len(out) >= MAX_FILES:
            log("warn", f"문서가 {MAX_FILES:,}개를 넘어 나머지는 읽지 않았습니다.")
            break
    return out


def resolve_secret(db: Session, ref: Optional[str]) -> Optional[str]:
    ref = (ref or "").strip()
    if not ref:
        return None
    if ref.startswith("env:"):
        return os.environ.get(ref[4:].strip()) or None
    if ref.startswith("credential:"):
        from app.models.llm_credential import LlmCredential

        name = ref[len("credential:"):].strip()
        row = db.query(LlmCredential).filter(LlmCredential.name == name).first()
        if row is None:
            raise SourceError(f"자격 증명 '{name}' 을 찾을 수 없습니다. Settings ▸ AI·LLM ▸ 자격 증명에서 등록하세요.")
        return row.api_key
    raise SourceError("credential_ref 는 credential:<이름> 또는 env:<변수> 형식이어야 합니다.")


def validate_git_url(url: str) -> str:
    url = (url or "").strip()
    if not (url.startswith("https://") or url.startswith("http://")):
        raise SourceError("git URL 은 https:// 또는 http:// 로 시작해야 합니다(SSH 는 지원하지 않습니다).")
    if "@" in url.split("://", 1)[1].split("/", 1)[0]:
        raise SourceError("URL 에 사용자 정보(아이디·토큰)를 넣지 마세요. 토큰은 자격 증명으로 등록합니다.")
    return url


def _git_env(token: Optional[str], username: str) -> dict[str, str]:
    env = {**os.environ, "GIT_TERMINAL_PROMPT": "0", "GIT_ASKPASS": "true"}
    if token:
        basic = base64.b64encode(f"{username}:{token}".encode()).decode()
        env.update({"GIT_CONFIG_COUNT": "1", "GIT_CONFIG_KEY_0": "http.extraHeader",
                    "GIT_CONFIG_VALUE_0": f"Authorization: Basic {basic}"})
    return env


def read_git(db: Session, config: dict, credential_ref: Optional[str], includes: list[str],
             excludes: list[str], log: Log) -> tuple[list[tuple[str, str]], str]:
    """(문서 목록, 커밋 sha)."""
    url = validate_git_url(str(config.get("url") or ""))
    branch = str(config.get("branch") or "").strip()
    subdir = str(config.get("subdir") or "").strip().strip("/")
    username = str(config.get("username") or "oauth2").strip() or "oauth2"
    if shutil.which("git") is None:
        raise SourceError("이 서버에 git 이 설치돼 있지 않습니다. 업로드 소스를 쓰거나 이미지에 git 을 추가하세요.")
    token = resolve_secret(db, credential_ref)
    tmp = tempfile.mkdtemp(prefix="llm-wiki-")
    try:
        cmd = ["git", "clone", "--depth", "1", "--single-branch"]
        if branch:
            cmd += ["--branch", branch]
        cmd += [url, tmp]
        command_trace.record("git", url, cmd)
        log("info", f"git clone {url}" + (f" ({branch})" if branch else ""))
        try:
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=GIT_TIMEOUT,
                                  env=_git_env(token, username))
        except subprocess.TimeoutExpired as e:
            raise SourceError(f"git clone 이 {GIT_TIMEOUT}초 안에 끝나지 않았습니다.") from e
        if proc.returncode != 0:
            err = command_trace.mask((proc.stderr or proc.stdout or "").strip())[-500:]
            raise SourceError(f"git clone 실패: {err or proc.returncode}")
        rev = subprocess.run(["git", "-C", tmp, "rev-parse", "HEAD"], capture_output=True, text=True, timeout=30)
        revision = (rev.stdout or "").strip()[:40]
        root = Path(tmp) / subdir if subdir else Path(tmp)
        if subdir and not root.resolve().is_relative_to(Path(tmp).resolve()):
            raise SourceError("subdir 가 저장소 밖을 가리킵니다.")
        return read_dir(root, includes, excludes, log), revision
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def read_path(config: dict, includes: list[str], excludes: list[str], log: Log) -> list[tuple[str, str]]:
    root = str(config.get("root") or "").strip()
    if not root:
        raise SourceError("path 소스에는 root(서버 디렉터리)가 필요합니다.")
    allowed = [p.strip() for p in os.environ.get("LLM_WIKI_PATH_ROOTS", "").split(",") if p.strip()]
    if allowed:
        rp = Path(root).resolve()
        if not any(rp.is_relative_to(Path(a).resolve()) for a in allowed):
            raise SourceError("root 가 허용된 디렉터리(LLM_WIKI_PATH_ROOTS) 밖에 있습니다.")
    command_trace.record("fs", "backend", ["read", root])
    return read_dir(Path(root), includes, excludes, log)


def read_upload(filename: str, raw: bytes, includes: list[str], excludes: list[str],
                log: Log) -> list[tuple[str, str]]:
    """업로드 1개 — .zip 이면 안의 문서들, 문서 파일이면 그 하나."""
    name = (filename or "upload.md").replace("\\", "/").split("/")[-1]
    if name.lower().endswith(".zip"):
        out: list[tuple[str, str]] = []
        try:
            zf = zipfile.ZipFile(io.BytesIO(raw))
        except zipfile.BadZipFile as e:
            raise SourceError("zip 파일을 읽을 수 없습니다.") from e
        total = 0
        for info in zf.infolist():
            if info.is_dir():
                continue
            rel = info.filename.replace("\\", "/").lstrip("/")
            parts = PurePosixPath(rel).parts
            if ".." in parts or any(p.startswith(".") or p == "__MACOSX" for p in parts):
                continue
            if PurePosixPath(rel).suffix.lower() not in TEXT_EXTS or not _match(rel, includes, excludes):
                continue
            if info.file_size > MAX_FILE_BYTES:
                log("warn", f"건너뜀(2MiB 초과): {rel}")
                continue
            total += info.file_size
            if total > 200 * 1024 * 1024:
                raise SourceError("zip 안 문서 합계가 200MiB 를 넘습니다.")
            text = _decode(zf.read(info))
            if text is None:
                log("warn", f"건너뜀(문자 인코딩을 읽을 수 없음): {rel}")
                continue
            out.append((rel, text))
            if len(out) >= MAX_FILES:
                break
        return out
    if PurePosixPath(name).suffix.lower() not in TEXT_EXTS:
        raise SourceError("업로드는 .zip 또는 .md/.markdown/.txt 파일만 받습니다.")
    if len(raw) > MAX_FILE_BYTES:
        raise SourceError("문서 파일이 2MiB 를 넘습니다.")
    text = _decode(raw)
    if text is None:
        raise SourceError("문자 인코딩을 읽을 수 없습니다.")
    return [(name, text)]
