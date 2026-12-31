"""레이어(tar) 흘려 읽기와 겹치기 — 파일 내용은 고른 하나만 메모리에 담는다."""
from __future__ import annotations

import gzip
import io
import tarfile
import time
import zlib
from typing import Any, Callable, Iterable, Iterator, Optional

from app.services.image_files.registry import ImageFilesError

MAX_ENTRIES = 500_000
MAX_UNPACKED = 20 * 1024 ** 3   # 압축 폭탄 방지 — 레이어 하나를 푼 크기
_MAX_HEADER = 1024 * 1024
_HEADER_TYPES = (tarfile.XHDTYPE, tarfile.XGLTYPE, tarfile.SOLARIS_XHDTYPE, tarfile.GNUTYPE_LONGNAME, tarfile.GNUTYPE_LONGLINK)
_BROKEN = (tarfile.TarError, zlib.error, gzip.BadGzipFile, EOFError)
_WH, _OPAQUE = ".wh.", ".wh..wh..opq"

# (경로, 종류 f·d·l·h·o, 크기, 링크 대상)
Entry = tuple[str, str, int, str]


class _Member(tarfile.TarInfo):
    def _proc_member(self, tar):  # noqa: ANN001 — 확장 머리글은 tarfile 이 통째로 메모리에 올린다
        if self.type in _HEADER_TYPES and self.size > _MAX_HEADER:
            raise tarfile.ReadError("tar 머리글이 너무 큼")
        return super()._proc_member(tar)


class _Chunks(io.RawIOBase):
    def __init__(self, chunks: Iterator[bytes], on_bytes: Callable[[int], None]) -> None:
        self._chunks, self._left, self._on_bytes = chunks, b"", on_bytes

    def readable(self) -> bool:
        return True

    def readinto(self, buf) -> int:  # noqa: ANN001
        while not self._left:
            chunk = next(self._chunks, None)
            if chunk is None:
                return 0
            self._on_bytes(len(chunk))
            self._left = chunk
        n = min(len(buf), len(self._left))
        buf[:n], self._left = self._left[:n], self._left[n:]
        return n


class _Limited:
    """푼 크기·시간 상한."""

    def __init__(self, src: Any, deadline: float) -> None:
        self._src, self._left, self._deadline = src, MAX_UNPACKED, deadline

    def read(self, n: int) -> bytes:
        data = self._src.read(n)
        self._left -= len(data)
        if self._left < 0:
            raise ImageFilesError("레이어를 푼 크기가 20 GB 를 넘음", 422)
        if time.monotonic() > self._deadline:
            raise ImageFilesError("이미지를 읽는 시간이 너무 오래 걸려 멈춤", 504)
        return data


def _clean(name: str) -> str:
    parts = [p for p in name.split("/") if p not in ("", ".")]
    return "" if ".." in parts else "/".join(parts)


def unsupported(layer: dict[str, Any]) -> Optional[str]:
    media = layer.get("mediaType") or ""
    if "zstd" in media:
        return "zstd 압축"
    if "nondistributable" in media or "foreign" in media:
        return "레지스트리에 없는 레이어"
    return None


def _members(chunks: Iterator[bytes], deadline: float, on_bytes: Callable[[int], None]) -> Iterator[tuple[tarfile.TarFile, tarfile.TarInfo]]:
    raw = io.BufferedReader(_Chunks(chunks, on_bytes), 64 * 1024)
    # GzipFile 은 여러 조각으로 이어 붙인 gzip(eStargz)도 끝까지 읽는다 — tarfile 의 r|gz 는 첫 조각에서 멈춘다
    src = gzip.GzipFile(fileobj=raw) if raw.peek(2)[:2] == b"\x1f\x8b" else raw
    with tarfile.open(fileobj=_Limited(src, deadline), mode="r|", tarinfo=_Member) as tar:
        while (m := tar.next()) is not None:
            tar.members = []  # 스트림에서는 되돌아가지 않으므로 지난 항목을 쌓아 두지 않는다
            yield tar, m


def read_index(chunks: Iterator[bytes], deadline: float, on_bytes: Callable[[int], None] = lambda _n: None) -> list[Entry]:
    out: list[Entry] = []
    sizes: dict[str, int] = {}
    try:
        for _, m in _members(chunks, deadline, on_bytes):
            path = _clean(m.name)
            if not path:
                continue
            if m.islnk():
                target = _clean(m.linkname)
                out.append((path, "h", sizes.get(target, 0), target))
            elif m.issym():
                out.append((path, "l", 0, m.linkname))
            elif m.isreg():
                sizes[path] = m.size
                out.append((path, "f", m.size, ""))
            else:
                out.append((path, "d" if m.isdir() else "o", 0, ""))
            if len(out) > MAX_ENTRIES:
                raise ImageFilesError(f"파일이 {MAX_ENTRIES:,}개를 넘음", 422)
    except _BROKEN as e:
        raise ImageFilesError(f"레이어를 읽을 수 없음 — {str(e)[:150]}") from e
    return out


def read_file(open_chunks: Callable[[], Any], path: str, limit: int, deadline: float) -> tuple[bytes, int]:
    """(앞에서 ``limit`` 바이트까지, 전체 크기). 하드링크면 같은 레이어의 원래 파일을 읽는다."""
    for _ in range(2):
        with open_chunks() as chunks:
            try:
                for tar, m in _members(chunks, deadline, lambda _n: None):
                    if _clean(m.name) != path:
                        continue
                    if m.islnk():
                        path = _clean(m.linkname)
                        break
                    if not m.isreg():
                        raise ImageFilesError("파일이 아님", 422)
                    return tar.extractfile(m).read(limit), m.size
                else:
                    raise ImageFilesError("레이어에 이 파일이 없음", 404)
            except _BROKEN as e:
                raise ImageFilesError(f"레이어를 읽을 수 없음 — {str(e)[:150]}") from e
    raise ImageFilesError("링크 대상을 찾을 수 없음", 404)


def merge(layers: Iterable[list[Entry]]) -> list[tuple[str, str, int, str, int]]:
    """아래 레이어부터 겹쳐 컨테이너가 처음 보는 파일 목록을 만든다. 마지막 칸은 레이어 번호(0부터)."""
    files: dict[str, tuple[str, int, str, int]] = {}
    for i, entries in enumerate(layers):
        gone: set[str] = set()    # 이 경로와 그 아래
        emptied: set[str] = set()  # 이 폴더의 아래만
        added: list[Entry] = []
        for e in entries:
            parent, _, name = e[0].rpartition("/")
            if name == _OPAQUE:
                emptied.add(parent)
            elif name.startswith(_WH):
                gone.add(f"{parent}/{name[len(_WH):]}".lstrip("/"))
            else:
                added.append(e)
                if e[1] != "d" and files.get(e[0], ("",))[0] == "d":
                    gone.add(e[0])
        if gone or emptied:
            files = {p: v for p, v in files.items() if p not in gone and not _under(p, gone, emptied)}
        for path, kind, size, link in added:
            files[path] = (kind, size, link, i)
    return [(p, *files[p]) for p in sorted(files)]


def _under(path: str, gone: set[str], emptied: set[str]) -> bool:
    while path:
        path = path.rpartition("/")[0]
        if path in gone or path in emptied:
            return True
    return False


def commands(config: dict[str, Any], count: int) -> list[str]:
    """레이어마다 그것을 만든 빌드 명령. 개수가 안 맞으면 빈 글."""
    made = [h.get("created_by") or "" for h in config.get("history") or [] if not h.get("empty_layer")]
    if len(made) != count:
        return [""] * count
    return [c.replace("/bin/sh -c #(nop) ", "").replace("/bin/sh -c ", "RUN ").strip()[:500] for c in made]
