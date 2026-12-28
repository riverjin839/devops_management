"""클러스터 정의 ↔ YAML 파일. 정의 1개 = 파일 1개.

같은 값은 항상 같은 글자로 쓴다 — 그래야 GitLab 이 주는 blob 해시와 직접 비교할 수 있다. 접속 정보·점검 결과·수정자는 넣지 않는다.
"""
from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass
from typing import Any, Mapping, Optional

import yaml
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy.orm import Session

from app.models.inspector import InspectorSchedule
from app.services.command_mask import MASK, mask_command
from app.services.inspector import catalog as CAT
from app.services.inspector import item_input as II
from app.services.node_metrics import service as NM
from app.services.node_metrics.inputs import MetricInput, SourceInput

FORMAT = 1
MANIFEST = "pep.yaml"
MAX_BYTES = 256 * 1024
_PATH = re.compile(r"(metrics/defs|metrics/sources|inspector/items|inspector/groups|inspector/schedules)/([a-z0-9][a-z0-9._-]*)\.yaml")


class FileError(ValueError):
    """화면에 그대로 보일 파일 오류."""


class _MetricFile(MetricInput):
    seq: int = Field(default=1000, ge=0, le=1_000_000)


class _GroupFile(BaseModel):
    name: str = Field(min_length=1, max_length=64)
    hint: str = Field(default="", max_length=300)
    sort_order: int = Field(default=1000, ge=0, le=1_000_000)
    items: list[str] = Field(default_factory=list, max_length=1000)


class _ScheduleFile(BaseModel):
    cron: str = Field(min_length=1, max_length=120)
    enabled: bool = True
    affects_status: bool = True


@dataclass(frozen=True)
class Kind:
    key: str
    label: str
    model: type[BaseModel]
    fields: Mapping[str, str]      # 파일에 쓰는 순서대로 {값: 화면 이름}


# 저장 순서이기도 하다 — 메트릭은 읽기 명령이, 그룹은 항목이, 정기 실행은 그룹이 먼저 있어야 한다
KINDS: dict[str, Kind] = {
    "metrics/sources": Kind("source", "읽기 명령", SourceInput, {"name": "이름", "command": "명령", "description": "설명"}),
    "metrics/defs": Kind("metric", "메트릭", _MetricFile, {
        "name": "이름", "area": "영역", "source_key": "읽기 명령", "per_line": "줄마다", "fields": "값", "formula": "계산식", "unit": "단위",
        "direction": "방향", "warn": "경고", "crit": "위험", "alert": "알림", "in_table": "노드 표", "enabled": "켜짐", "description": "설명",
        "seq": "순서"}),
    "inspector/items": Kind("item", "항목", II.ItemBody, {
        "title": "이름", "area": "영역", "executor": "실행기", "spec": "명령", "target": "대상", "node_glob": "노드", "parse": "해석",
        "parse_arg": "해석 인자", "op": "조건", "expected": "기준값", "severity": "심각도", "hint": "설명", "remediation": "조치", "enabled": "켜짐",
        "sort_order": "순서"}),
    "inspector/groups": Kind("group", "그룹", _GroupFile, {"name": "이름", "hint": "설명", "sort_order": "순서", "items": "항목"}),
    "inspector/schedules": Kind("schedule", "정기 실행", _ScheduleFile, {"cron": "주기", "enabled": "켜짐", "affects_status": "상태 반영"}),
}
_FOLDER = {k.key: folder for folder, k in KINDS.items()}


def split(path: str) -> Optional[tuple[Kind, str]]:
    m = _PATH.fullmatch(path)
    return (KINDS[m[1]], m[2]) if m else None


def path_of(kind: str, key: str) -> str:
    return f"{_FOLDER[kind]}/{key}.yaml"


def order(path: str) -> tuple[int, str]:
    return list(KINDS).index(path.rsplit("/", 1)[0]), path


# ── 쓰기 ─────────────────────────────────────────────────────────────────────

class _Dumper(yaml.SafeDumper):
    pass


_Dumper.add_representer(str, lambda d, s: d.represent_scalar("tag:yaml.org,2002:str", s, style="|" if "\n" in s else None))


def _plain(v: Any) -> Any:
    """85.0 → 85, 빈 값(None)인 중첩 키는 뺀다. 중첩 키는 정렬한다 — JSONB 는 넣은 순서를 지키지 않는다."""
    if isinstance(v, float) and v.is_integer():
        return int(v)
    if isinstance(v, dict):
        return {k: _plain(v[k]) for k in sorted(v, key=str) if v[k] is not None}
    if isinstance(v, list):
        return [_plain(x) for x in v]
    return v


def _obj(kind: Kind, value: Mapping[str, Any]) -> dict[str, Any]:
    out = {f: _plain(value[f]) for f in kind.fields}
    if kind.key == "group":
        out["items"] = sorted(set(out["items"]))
    if "description" in out:
        out["description"] = out["description"] or ""
    return out


def dump(key: str, obj: Mapping[str, Any]) -> str:
    return yaml.dump({"key": key, **obj}, Dumper=_Dumper, sort_keys=False, allow_unicode=True, width=4096)


def text_of(path: str, obj: Mapping[str, Any]) -> str:
    return dump(split(path)[1], obj)


def blob(text: str) -> str:
    """Git 이 파일 내용에 매기는 해시."""
    data = text.encode()
    return hashlib.sha1(b"blob %d\0" % len(data) + data, usedforsecurity=False).hexdigest()


@dataclass(frozen=True)
class Entry:
    obj: dict[str, Any]
    updated_by: Optional[str]
    updated_at: Any


def export(db: Session, cluster_id: Any, targets: list[str]) -> dict[str, Entry]:
    """{경로: 정의} — 공통 정의에 클러스터별 차이를 합친, 이 클러스터가 실제로 쓰는 값."""
    out: dict[str, Entry] = {}

    def add(kind: str, key: str, value: Mapping[str, Any]) -> None:
        out[path_of(kind, key)] = Entry(_obj(KINDS[_FOLDER[kind]], value), value.get("updated_by"), value.get("updated_at"))

    if "metrics" in targets:
        for s in NM.cluster_sources(db, cluster_id).values():
            add("source", s["key"], s)
        for m in NM.cluster_metrics(db, cluster_id):
            add("metric", m["key"], m)
    if {"items", "groups"} & set(targets):
        view = CAT.cluster_view(db, cluster_id)
        for it in view.items if "items" in targets else []:
            add("item", it.key, {**vars(it), "spec": II.own_spec(it.executor, it.spec)})
        for g in view.groups if "groups" in targets else []:
            add("group", g.key, {**vars(g), "items": [it.key for it in view.items if g.key in it.groups]})
    if "schedules" in targets:
        for sch in db.query(InspectorSchedule).filter(InspectorSchedule.cluster_id == cluster_id):
            add("schedule", sch.group_key, {f: getattr(sch, f) for f in ("cron", "enabled", "affects_status", "updated_by", "updated_at")})
    return out


def in_targets(path: str, targets: list[str]) -> bool:
    found = split(path)
    return bool(found) and {"source": "metrics", "metric": "metrics", "item": "items", "group": "groups", "schedule": "schedules"}[found[0].key] in targets


# ── 비밀값 ───────────────────────────────────────────────────────────────────

# 셸·Ansible 이 실행할 때 채우는 참조는 비밀값이 아니다.
_REF = re.compile(r"""["']?(?:\{\{.*?\}\}|\$\([^()]*\)|\$\{?\w+\}?)["']?""")
# 인증서 개인키는 값이 아니라 파일 경로로 준다.
_KEY_FILE = re.compile(r"""(--[\w-]*(?:client|private|server|peer|signing|account)-key(?:=|\s+))["']?/[\w./-]+["']?""")
_SECRETS = (
    re.compile(r"""(?:password|passwd|secret|token|(?:api|access|secret)[_-]?key)["']?\s*[:=]\s*["'][^"'*]{4,}["']""", re.IGNORECASE),
    # 따옴표 없는 YAML 값. ``secret:`` 은 K8S Secret 이름일 때가 많아 뺀다.
    re.compile(r"""^[\s-]*(?:\w[\w-]*)?(?:password|passwd|token|api[_-]?key):\s+(?!null$|true$|false$)[^\s"'*]{4,}$""", re.IGNORECASE),
    # 줄 중간에 있거나 K8S 에서 이름을 가리키기도 하는 키(``secretKey: password``)는 값에 숫자가 있을 때만 — 설명 문장·파일 경로는 통과한다.
    re.compile(r"""(?:password|passwd|token|(?:api|access|secret)[_-]?key|client[_-]?secret)["']?(?::\s+|=)(?!/\w[\w.-]*/)(?=[!-~]{4})(?=[^\s"'*]*\d)[^\s"'*]{4,}""", re.IGNORECASE),
    re.compile(r"""(?:-H|--header)[=\s]*["']?[\w-]*(?:token|secret|api-?key)[\w-]*:\s*[^\s"'*]{4,}""", re.IGNORECASE),
    re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----|\bglpat-[\w-]{10,}"),
)


def _unescape(line: str) -> list[str]:
    """YAML 이 따옴표로 감싼 값을 원래 줄로 되돌린다 — ``''`` 는 ``'``, 탭이나 줄 끝 공백이 있으면 여러 줄이 ``\\n`` 으로 이어진 한 줄이다."""
    return re.sub(r"""\\+(["'])""", r"\1", line).replace("''", "'").replace("\\t", "\t").replace("\\n", "\n").split("\n")


def _has_secret(line: str) -> bool:
    line = _KEY_FILE.sub(rf"\1{MASK}", _REF.sub(MASK, line))
    return mask_command(line) != line or any(p.search(line) for p in _SECRETS)


def secret_lines(text: str) -> list[int]:
    """비밀값으로 보이는 글자가 있는 줄 번호(1부터)."""
    return [n for n, line in enumerate(text.splitlines(), 1) if any(map(_has_secret, _unescape(line)))]


# ── 읽기 ─────────────────────────────────────────────────────────────────────

class _Loader(yaml.SafeLoader):
    """같은 키를 두 번 쓰거나 별칭(&·*)을 쓴 파일은 받지 않는다."""

    def compose_node(self, parent: Any, index: Any) -> Any:
        if self.check_event(yaml.AliasEvent):
            raise FileError("별칭(*)은 쓸 수 없습니다")
        return super().compose_node(parent, index)

    def construct_mapping(self, node: Any, deep: bool = False) -> dict:
        keys = [self.construct_object(k, deep=True) for k, _ in node.value]
        twice = next((k for i, k in enumerate(keys) if k in keys[:i]), None)
        if twice is not None:
            raise FileError(f"같은 값을 두 번 적었습니다: {twice}")
        return super().construct_mapping(node, deep)


def load(text: str) -> dict[str, Any]:
    if len(text.encode()) > MAX_BYTES:
        raise FileError(f"파일이 {MAX_BYTES // 1024:,}KB 를 넘습니다")
    try:
        data = yaml.load(text, Loader=_Loader)  # noqa: S506 — SafeLoader 를 더 좁힌 것
    except FileError:
        raise
    except (yaml.YAMLError, TypeError, ValueError, RecursionError) as exc:
        mark = getattr(exc, "problem_mark", None)
        raise FileError(f"YAML 문법 오류{f' ({mark.line + 1}줄)' if mark else ''}") from exc
    if not isinstance(data, dict):
        raise FileError("「이름: 값」 모양이 아닙니다")
    return data


def parse(path: str, text: str, current: Optional[Mapping[str, Any]]) -> dict[str, Any]:
    """파일 → 정의. 적지 않은 값은 지금 PEP 값을 그대로 둔다."""
    kind, key = split(path)
    data = load(text)
    if data.pop("key", key) != key:
        raise FileError("파일 이름과 key 가 다릅니다")
    unknown = [str(k) for k in data if k not in kind.fields]
    if unknown:
        raise FileError(f"모르는 값: {', '.join(unknown[:5])}")
    data = {**(current or {}), **data}
    try:
        value = kind.model.model_validate({k: v for k, v in data.items() if v is not None}).model_dump()
    except ValidationError as exc:
        raise FileError(_explain(kind, exc)) from exc
    if kind.key == "item":
        value["spec"] = II.own_spec(value["executor"], value["spec"])
        value["node_glob"] = (value["node_glob"] or "").strip() or None
        value["sort_order"] = value["sort_order"] if value["sort_order"] is not None else 1000
    return _obj(kind, value)


def _explain(kind: Kind, exc: ValidationError) -> str:
    e = exc.errors()[0]
    name = ".".join(str(p) for p in e["loc"]) or "파일"
    label = kind.fields.get(str(e["loc"][0])) if e["loc"] else None
    why = {"missing": "빠졌습니다", "string_type": "글자여야 합니다 — 따옴표로 감싸세요", "bool_type": "true 또는 false 여야 합니다",
           "bool_parsing": "true 또는 false 여야 합니다", "int_parsing": "정수여야 합니다", "float_parsing": "숫자여야 합니다",
           "int_type": "정수여야 합니다", "float_type": "숫자여야 합니다", "list_type": "목록이어야 합니다", "dict_type": "「이름: 값」 모양이어야 합니다",
           "string_too_long": f"{(e.get('ctx') or {}).get('max_length')}자를 넘습니다"}.get(e["type"], e["msg"])
    return f"{f'{label}({name})' if label else name}: {why}"


# ── 요약 ─────────────────────────────────────────────────────────────────────

def _short(v: Any) -> str:
    if isinstance(v, bool):
        return "켜짐" if v else "꺼짐"
    if v is None or v == "":
        return "없음"
    text = str(v).splitlines()[0]
    return text if len(text) <= 40 else text[:39] + "…"


def summary(path: str, old: Optional[Mapping[str, Any]], new: Optional[Mapping[str, Any]]) -> str:
    if old is None or new is None:
        lost_ssh = new is None and split(path)[0].key == "schedule"
        return "추가" if old is None else "빠짐 — 저장된 SSH 접속 정보도 지워짐" if lost_ssh else "빠짐"
    kind = split(path)[0]
    parts = []
    for f, label in kind.fields.items():
        a, b = old[f], new[f]
        if a == b:
            continue
        if f == "items":
            add, gone = len(set(b) - set(a)), len(set(a) - set(b))
            parts.append(label + "".join(f" {s}{n}" for s, n in (("+", add), ("−", gone)) if n))
        elif isinstance(a, (dict, list)) or isinstance(b, (dict, list)) or f in ("hint", "description", "remediation"):
            parts.append(label)
        else:
            parts.append(f"{label} {_short(a)} → {_short(b)}")
    return " · ".join(parts[:3]) + (f" 외 {len(parts) - 3:,}" if len(parts) > 3 else "")


def name_of(path: str, *objs: Optional[Mapping[str, Any]]) -> str:
    obj = next((o for o in objs if o), {})
    return obj.get("title") or obj.get("name") or split(path)[1]


# ── 저장 ─────────────────────────────────────────────────────────────────────

def manifest(cluster: Any) -> str:
    return yaml.dump({"format": FORMAT, "cluster": {"id": str(cluster.id), "name": cluster.name}}, Dumper=_Dumper, sort_keys=False, allow_unicode=True)


def check_manifest(text: str, cluster: Any) -> None:
    data = load(text)
    if not isinstance(data.get("format"), int) or data["format"] > FORMAT:
        raise FileError(f"{MANIFEST} 형식 버전을 읽을 수 없습니다: {data.get('format')} — PEP 를 올려야 합니다")
    owner = data.get("cluster") if isinstance(data.get("cluster"), dict) else {}
    if owner.get("id") != str(cluster.id):
        raise FileError(f"다른 클러스터의 브랜치입니다: {owner.get('name') or owner.get('id') or '알 수 없음'}")
