"""인스펙터 설정 ↔ 저장소 파일 — 클러스터 브랜치 하나에 그 클러스터에서 실제로 도는 내용을 담는다.

    cluster.yaml · schedules.yaml · groups/<key>.yaml · items/<key>.yaml

양쪽을 같은 모양(``dump``)으로 다시 써서 비교한다 — GitLab 에서 고칠 때 생긴 주석·따옴표·키 순서 차이는 변경으로 치지 않는다.
클러스터별 기준값(``cluster_params``)은 항목의 ``params`` 에 합쳐 쓴다. kubeconfig·API 주소·SSH 접속 정보는 쓰지 않는다.
"""
from __future__ import annotations

import difflib
import hashlib
import re
from dataclasses import dataclass
from typing import Any, Optional

import yaml
from sqlalchemy.orm import Session

from app.models.cluster import Cluster
from app.models.inspector import InspectorSchedule
from app.services.command_mask import MASK, mask_command
from app.services.inspector import catalog as CAT

CLUSTER_FILE, SCHEDULES_FILE = "cluster.yaml", "schedules.yaml"
_ITEM = ("key", "title", "area", "executor", "spec", "target", "node_glob", "parse", "parse_arg", "op", "expected",
         "severity", "groups", "hint", "remediation", "enabled")
_GROUP = ("key", "name", "hint", "order")
_CLUSTER = ("name", "region", "operation_level")
_SCHEDULE = ("cron", "enabled", "affects_status")
_FIELDS = {"item": _ITEM, "group": _GROUP, "cluster": _CLUSTER}
# YAML 이 숫자·불리언으로 읽는 값(`expected: 80`)도 글자로 다루는 칸.
_TEXT = {"key", "title", "area", "executor", "target", "node_glob", "parse", "parse_arg", "op", "expected", "severity", "hint",
         "remediation", "name", "region", "operation_level", "cron"}

# 바뀐 칸을 화면에 적을 때의 이름 — 없는 키(내장 점검 기준값 등)는 키 그대로.
_LABEL = {
    "title": "이름", "name": "이름", "area": "영역", "executor": "EXECUTOR", "command": "명령", "tasks": "작업",
    "source": "코드", "path": "경로", "target": "대상", "node_glob": "대상 노드", "parse": "출력 해석", "parse_arg": "해석 인자",
    "op": "연산자", "expected": "기준값", "severity": "심각도", "groups": "그룹", "hint": "설명", "remediation": "조치 명령",
    "enabled": "사용", "order": "순서", "region": "지역", "operation_level": "운영레벨", "cron": "주기", "affects_status": "상태 반영",
}


class FileError(ValueError):
    """저장소 파일을 읽을 수 없는 사유."""


@dataclass
class Doc:
    kind: str                       # item | group | cluster | schedule
    name: str
    text: str
    data: dict[str, Any]
    updated_by: Optional[str] = None
    updated_at: Optional[str] = None


class _Dumper(yaml.SafeDumper):
    pass


_Dumper.add_representer(str, lambda d, s: d.represent_scalar("tag:yaml.org,2002:str", s, style="|" if "\n" in s else None))


class _Loader(yaml.SafeLoader):
    def compose_node(self, parent: Any, index: Any) -> Any:
        # 앵커 참조를 풀면 작은 파일이 메모리를 다 쓸 수 있다.
        if self.check_event(yaml.events.AliasEvent):
            raise FileError("YAML 앵커 참조(*)는 쓸 수 없습니다.")
        return super().compose_node(parent, index)


def _keep_text(node: Any) -> None:
    """글자 칸의 따옴표 없는 숫자·날짜·불리언을 적힌 그대로 글자로 읽게 한다."""
    for k, v in node.value if isinstance(node, yaml.MappingNode) else ():
        if k.value in _TEXT and isinstance(v, yaml.ScalarNode) and v.tag != "tag:yaml.org,2002:null":
            v.tag = "tag:yaml.org,2002:str"


def _load(text: str, *, nested: bool) -> Any:
    loader = _Loader(text)
    try:
        node = loader.get_single_node()
        for n in [v for _k, v in node.value] if nested and isinstance(node, yaml.MappingNode) else [node]:
            _keep_text(n)
        return loader.construct_document(node) if node else None
    finally:
        loader.dispose()


def dump(data: dict[str, Any]) -> str:
    return yaml.dump(data, Dumper=_Dumper, allow_unicode=True, sort_keys=False, width=1000)


def _pick(data: dict[str, Any], fields: tuple[str, ...]) -> dict[str, Any]:
    """정한 순서로, 빈 값은 뺀다. ``false``·``0`` 은 값이다."""
    return {k: data[k] for k in fields if k in data and data[k] not in (None, "", [], {})}


def _item(data: dict[str, Any]) -> dict[str, Any]:
    out = _pick({**data, "enabled": data.get("enabled", True)}, _ITEM)
    if isinstance(out.get("spec"), dict):
        out["spec"] = {k: _sorted(v) for k, v in sorted(out["spec"].items()) if v not in (None, "", {})}
    if CAT.is_builtin_spec(out.get("executor"), out.get("spec")):
        for k in ("parse", "parse_arg", "op", "expected"):
            out.pop(k, None)
    if isinstance(out.get("groups"), list):
        out["groups"] = sorted(str(g) for g in out["groups"])
    return out


def _sorted(v: Any) -> Any:
    return {k: _sorted(v[k]) for k in sorted(v, key=str)} if isinstance(v, dict) else v


def _schedules(data: dict[str, Any]) -> dict[str, Any]:
    return {str(k): _pick({"enabled": True, "affects_status": True, **data[k]}, _SCHEDULE) for k in sorted(data, key=str)}


# ── PEP → 파일 ────────────────────────────────────────────────────────────────

def _effective_spec(it: Any, cluster_id: Any) -> dict[str, Any]:
    spec = {k: v for k, v in (it.spec or {}).items() if k != "cluster_params"}
    own = CAT.cluster_params(it.spec, cluster_id)
    if own:
        spec["params"] = {**(spec.get("params") or {}), **own}
    return spec


def _iso(v: Any) -> Optional[str]:
    return v.isoformat() if v else None


def local_docs(db: Session, cluster: Cluster) -> dict[str, Doc]:
    docs: dict[str, Doc] = {}

    def add(path: str, kind: str, name: str, data: dict[str, Any], by: Optional[str] = None, at: Any = None) -> None:
        docs[path] = Doc(kind, name, dump(data), data, by, _iso(at))

    add(CLUSTER_FILE, "cluster", cluster.name, _pick({k: getattr(cluster, k) for k in _CLUSTER}, _CLUSTER))
    schedules = db.query(InspectorSchedule).filter(InspectorSchedule.cluster_id == cluster.id).all()
    if schedules:
        last = max(schedules, key=lambda s: s.updated_at)
        add(SCHEDULES_FILE, "schedule", "정기 실행",
            _schedules({s.group_key: {k: getattr(s, k) for k in _SCHEDULE} for s in schedules}), last.updated_by, last.updated_at)
    for g in CAT.load_groups(db):
        add(f"groups/{g.key}.yaml", "group", g.name,
            _pick({"key": g.key, "name": g.name, "hint": g.hint, "order": g.sort_order}, _GROUP), None, g.updated_at)
    for it in CAT.load_items(db):
        if CAT.applies_to(it, cluster.id):
            data = {k: getattr(it, k) for k in _ITEM if k != "spec"} | {"spec": _effective_spec(it, cluster.id)}
            add(f"items/{it.key}.yaml", "item", it.title, _item(data), it.updated_by, it.updated_at)
    return docs


# ── 파일 → 같은 모양 ──────────────────────────────────────────────────────────

def kind_of(path: str) -> Optional[str]:
    """인스펙터가 읽는 파일의 종류. 그 밖의 파일(README 등)은 ``None``."""
    if path == CLUSTER_FILE:
        return "cluster"
    if path == SCHEDULES_FILE:
        return "schedule"
    folder, _, name = path.partition("/")
    if name.endswith(".yaml") and "/" not in name:
        return {"items": "item", "groups": "group"}.get(folder)
    return None


def parse(path: str, raw: bytes) -> Doc:
    kind = kind_of(path)
    try:
        data = _load(raw.decode("utf-8"), nested=kind == "schedule")
    except FileError:
        raise
    except UnicodeDecodeError:
        raise FileError("UTF-8 파일이 아닙니다.") from None
    except (yaml.YAMLError, RecursionError, ValueError, TypeError) as e:
        mark = getattr(e, "problem_mark", None)
        raise FileError(f"YAML 오류{f' — {mark.line + 1}번째 줄' if mark else ''}") from None
    if not isinstance(data, dict):
        raise FileError("「이름: 값」 형식의 YAML 이 아닙니다.")
    if kind == "schedule":
        if not all(isinstance(v, dict) for v in data.values()):
            raise FileError("그룹마다 cron·enabled·affects_status 를 적어야 합니다.")
        unknown = {k for v in data.values() for k in v} - set(_SCHEDULE)
    else:
        unknown = set(data) - set(_FIELDS[kind])
    if unknown:
        raise FileError(f"알 수 없는 칸: {', '.join(sorted(map(str, unknown))[:5])}")
    if kind in ("item", "group") and data.get("key") != path.partition("/")[2].removesuffix(".yaml"):
        raise FileError("파일 이름과 key 가 다릅니다.")
    data = _item(data) if kind == "item" else _schedules(data) if kind == "schedule" else _pick(data, _FIELDS[kind])
    name = "정기 실행" if kind == "schedule" else data.get("title") or data.get("name") or path
    return Doc(kind, str(name), dump(data), data)


# 셸·Python 이 실행할 때 채우는 참조는 비밀값이 아니다.
_REF_RE = re.compile(r"""["']?(?:\$\([^()]*\)|\$\{?\w+\}?)["']?""")
_ASSIGN_RE = re.compile(r"""(?:password|passwd|secret|token|api_?key)["']?\s*[:=]\s*["'][^"'*]{4,}["']""", re.IGNORECASE)
_KEY_RE = re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----|\bglpat-[\w-]{10,}")


def secret_lines(text: str) -> list[int]:
    """비밀값으로 보이는 글자가 있는 줄 번호(1부터)."""
    out = []
    for n, line in enumerate(text.splitlines(), 1):
        line = _REF_RE.sub(MASK, line)
        if mask_command(line) != line or _ASSIGN_RE.search(line) or _KEY_RE.search(line):
            out.append(n)
    return out


def blob_id(text: str, like: str) -> str:
    """git 이 이 내용에 붙이는 blob id — 내려받지 않고 같은 파일인지 본다. SHA-256 저장소는 id 가 64자다."""
    raw = text.encode("utf-8")
    algo = hashlib.sha256 if len(like) == 64 else hashlib.sha1
    return algo(b"blob %d\0" % len(raw) + raw).hexdigest()


# ── 비교 ──────────────────────────────────────────────────────────────────────

def _flat(v: Any, at: tuple[str, ...] = ()) -> dict[tuple[str, ...], Any]:
    if isinstance(v, dict):
        return {p: x for k, sub in v.items() for p, x in _flat(sub, (*at, str(k))).items()}
    return {at: v}


def _show(v: Any) -> str:
    if v is None:
        return "없음"
    if isinstance(v, bool):
        return "켬" if v else "끔"
    s = ", ".join(map(str, v)) if isinstance(v, list) else str(v)
    return s if len(s) <= 40 and "\n" not in s else ""


def summarize(git: dict[str, Any], pep: dict[str, Any]) -> str:
    """바뀐 칸 — 하나면 값까지, 여럿이면 이름만."""
    a, b = _flat(git), _flat(pep)
    changed = [p for p in dict.fromkeys((*a, *b)) if a.get(p) != b.get(p)]
    if len(changed) == 1:
        p = changed[0]
        before, after = _show(a.get(p)), _show(b.get(p))
        name = _LABEL.get(p[-1], p[-1])
        return f"{name} {before} → {after}" if before and after else f"{name} 변경"
    names = list(dict.fromkeys(_LABEL.get(p[-1], p[-1]) for p in changed))
    return ", ".join(names[:3]) + (f" 외 {len(names) - 3}" if len(names) > 3 else "")


def unified(git: str, pep: str) -> str:
    return "\n".join(list(difflib.unified_diff(git.splitlines(), pep.splitlines(), lineterm="", n=5))[2:])
