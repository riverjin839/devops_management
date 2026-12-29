"""Kubespray 구성 읽기 — 인벤토리(INI·YAML)와 group_vars·host_vars·extra vars 를 **글자로만** 읽는다.

Git 에 있는 스크립트형 인벤토리나 템플릿은 실행하지 않는다. ``{{ … }}`` 는 적힌 그대로 둔다.
"""
from __future__ import annotations

import posixpath
import re
import shlex
from dataclasses import dataclass, field
from typing import Any, Iterable, Optional

import yaml

CP, ETCD, NODE = "kube_control_plane", "etcd", "kube_node"
ROLE_GROUPS = (CP, ETCD, NODE)
ALIASES = {"kube-master": CP, "kube-node": NODE, "k8s-cluster": "k8s_cluster"}
VAULT = "(Vault 암호화)"
MASKED = "(가림)"
MAX_HOSTS = 5000

_RANGE = re.compile(r"\[(\w+):(\w+)(?::(\d+))?\]")
_SECRET_KEY = re.compile(r"(password|passwd|secret|token|private_?key|credential|api_?key|access_?key|encryption_key|certificate_key)", re.I)
# 비밀값이 아니라 비밀값의 이름·위치·설정을 가리키는 변수
_NOT_SECRET = re.compile(r"(_(name|names|path|file|dir|ttl|enabled|auth|namespace|type|algorithm|mode|url|length|user|username|expiration|rotation|id)|_data)$", re.I)
_PEM = re.compile(r"-----BEGIN [A-Z ]*(PRIVATE KEY|CERTIFICATE)-----")


class ConfigError(ValueError):
    pass


class _Loader(yaml.SafeLoader):
    pass


_Loader.add_constructor("!vault", lambda _l, _n: VAULT)
_Loader.add_multi_constructor("!", lambda loader, _suffix, node: str(getattr(node, "value", "")))


def load_yaml(text: str, where: str) -> Any:
    if text.lstrip().startswith("$ANSIBLE_VAULT"):
        return {VAULT: VAULT}
    try:
        return yaml.load(text, Loader=_Loader)  # noqa: S506 — SafeLoader 하위 클래스
    except yaml.YAMLError as e:
        mark = getattr(e, "problem_mark", None)
        raise ConfigError(f"{where}{f' {mark.line + 1}행' if mark else ''}: YAML 오류 — {getattr(e, 'problem', None) or 'YAML 형식이 아님'}") from e


@dataclass
class Inventory:
    hosts: dict[str, dict[str, Any]] = field(default_factory=dict)    # 호스트 → 인벤토리에 적은 변수
    groups: dict[str, list[str]] = field(default_factory=dict)        # 그룹 → 직접 속한 호스트
    children: dict[str, list[str]] = field(default_factory=dict)
    group_vars: dict[str, dict[str, Any]] = field(default_factory=dict)
    duplicates: list[str] = field(default_factory=list)               # 다른 주소로 두 번 적은 호스트

    def members(self, group: str, _seen: Optional[set[str]] = None) -> list[str]:
        seen = _seen if _seen is not None else set()
        if group in seen:
            return []
        seen.add(group)
        out = list(self.groups.get(group, []))
        for c in self.children.get(group, []):
            out += self.members(c, seen)
        return list(dict.fromkeys(out))

    def add_host(self, group: str, host: str, hv: dict[str, Any]) -> None:
        have = self.hosts.setdefault(host, {})
        if hv.get("ansible_host") and have.get("ansible_host") not in (None, hv["ansible_host"]):
            self.duplicates.append(host)
        have.update(hv)
        if host not in self.groups.setdefault(group, []):
            self.groups[group].append(host)
        if len(self.hosts) > MAX_HOSTS:
            raise ConfigError(f"호스트가 {MAX_HOSTS:,}개를 넘습니다")


def _group(name: str) -> str:
    return ALIASES.get(name, name)


def _expand(pattern: str) -> list[str]:
    m = _RANGE.search(pattern)
    if not m:
        return [pattern]
    a, b, step = m[1], m[2], int(m[3] or 1)
    if a.isdigit() and b.isdigit():
        if int(b) - int(a) > MAX_HOSTS or step < 1:
            raise ConfigError(f"호스트 범위가 너무 큽니다: {pattern}")
        vals = [str(i).zfill(len(a)) for i in range(int(a), int(b) + 1, step)]
    elif len(a) == len(b) == 1:
        vals = [chr(i) for i in range(ord(a), ord(b) + 1, max(1, step))]
    else:
        raise ConfigError(f"호스트 범위를 읽을 수 없습니다: {pattern}")
    return [x for v in vals for x in _expand(pattern[:m.start()] + v + pattern[m.end():])]


def _scalar(text: str) -> Any:
    """INI 변수 값 — Ansible 처럼 참·거짓과 정수만 바꾸고 나머지는 글자."""
    if text in ("True", "true", "False", "false"):
        return text.lower() == "true"
    return int(text) if re.fullmatch(r"-?(0|[1-9]\d*)", text) else text


def _kv(token: str, where: str) -> tuple[str, Any]:
    k, sep, v = token.partition("=")
    if not sep or not re.fullmatch(r"[A-Za-z_]\w*", k.strip()):
        raise ConfigError(f"{where}: 이름=값 모양이 아님 — {token[:60]}")
    return k.strip(), _scalar(v.strip())


def parse_ini(text: str, where: str) -> Inventory:
    inv, group, mode = Inventory(), "ungrouped", "hosts"
    for no, raw in enumerate(text.splitlines(), 1):
        line, at = raw.strip(), f"{where} {no}행"
        if not line or line[0] in "#;":
            continue
        if line.startswith("["):
            m = re.fullmatch(r"\[([^\]:]+)(?::(children|vars))?\]\s*(?:[#;].*)?", line)
            if not m:
                raise ConfigError(f"{at}: 그룹 이름을 읽을 수 없음 — {line[:60]}")
            group, mode = _group(m[1].strip()), m[2] or "hosts"
            (inv.children if mode == "children" else inv.groups).setdefault(group, [])
            continue
        if mode == "vars":
            k, v = _kv(line, at)
            if isinstance(v, str) and len(v) > 1 and v[0] == v[-1] and v[0] in "'\"":
                v = v[1:-1]
            inv.group_vars.setdefault(group, {})[k] = v
            continue
        try:
            tokens = shlex.split(line, comments=True)
        except ValueError as e:
            raise ConfigError(f"{at}: 따옴표가 맞지 않음") from e
        if not tokens:
            continue
        if mode == "children":
            inv.children[group].append(_group(tokens[0]))
            continue
        hv = dict(_kv(t, at) for t in tokens[1:])
        for h in _expand(tokens[0]):
            inv.add_host(group, h, hv)
    return inv


def parse_yaml(text: str, where: str) -> Inventory:
    doc = load_yaml(text, where)
    if not isinstance(doc, dict):
        raise ConfigError(f"{where}: 인벤토리 모양이 아님")
    inv = Inventory()

    def walk(name: str, body: Any, depth: int = 0) -> None:
        if depth > 20:
            raise ConfigError(f"{where}: 그룹이 너무 깊음")
        name = _group(str(name))
        inv.groups.setdefault(name, [])
        body = body or {}
        if not isinstance(body, dict):
            raise ConfigError(f"{where}: 그룹 {name} 을 읽을 수 없음")
        for h, hv in (body.get("hosts") or {}).items():
            for one in _expand(str(h)):
                inv.add_host(name, one, dict(hv or {}))
        if body.get("vars"):
            inv.group_vars.setdefault(name, {}).update(body["vars"])
        for c, sub in (body.get("children") or {}).items():
            kids = inv.children.setdefault(name, [])
            if _group(str(c)) not in kids:
                kids.append(_group(str(c)))
            walk(c, sub, depth + 1)

    for g, body in doc.items():
        walk(g, body)
    return inv


def parse_inventory(text: str, path: str) -> Inventory:
    if text.startswith("#!"):
        raise ConfigError("스크립트형 인벤토리는 읽지 않습니다 — INI 나 YAML 파일을 쓰세요")
    inv = parse_yaml(text, path) if path.endswith((".yml", ".yaml")) else parse_ini(text, path)
    inv.children.setdefault("k8s_cluster", [])
    for g in (CP, NODE):
        if g not in inv.children["k8s_cluster"]:
            inv.children["k8s_cluster"].append(g)
    return inv


@dataclass
class Config:
    """커밋 하나의 구성. ``sources`` 는 변수마다 마지막으로 값을 준 파일."""
    sha: str
    inventory_path: str
    inventory: Inventory
    vars: dict[str, Any]
    sources: dict[str, str]
    host_vars: dict[str, dict[str, Any]]
    leaked: list[str]                   # Git 에 들어가면 안 되는 생성 파일(credentials/, artifacts/)
    secrets: list[tuple[str, str]]      # (파일, 변수) — 평문 비밀값
    files: list[str]

    def role(self, group: str) -> list[str]:
        return self.inventory.members(group)

    def nodes(self) -> dict[str, dict[str, Any]]:
        """{노드: {internal_ip, address, roles, port}} — 접속은 ansible_host, 노드 IP 는 ip."""
        out: dict[str, dict[str, Any]] = {}
        members = {g: set(self.role(g)) for g in ROLE_GROUPS}
        for h, base in self.inventory.hosts.items():
            roles = [g for g in ROLE_GROUPS if h in members[g]]
            if not roles:
                continue
            hv = {**self.host_vars.get(h, {}), **base}
            addr = str(hv.get("ansible_host") or hv.get("ansible_ssh_host") or h)
            out[h] = {"internal_ip": addr, "node_ip": str(hv.get("ip") or hv.get("access_ip") or addr), "roles": roles,
                      "port": hv.get("ansible_port") or self.vars.get("ansible_port")}
        return out


def group_files(files: Iterable[str], inventory_path: str) -> list[tuple[str, str]]:
    """[(그룹, 경로)] — 적용 순서대로. all → 바깥 그룹 → 안쪽 그룹."""
    base = posixpath.join(posixpath.dirname(inventory_path), "group_vars")
    out = []
    for p in sorted(files):
        if not p.startswith(base + "/") or posixpath.basename(p).startswith("."):
            continue
        head = p[len(base) + 1:].split("/")[0]
        name, ext = posixpath.splitext(head)
        if ext in ("", ".yml", ".yaml") and (p.endswith((".yml", ".yaml")) or p == posixpath.join(base, head)):
            out.append((_group(name if p == posixpath.join(base, head) else head), p))
    rank = {"all": 0, "k8s_cluster": 1}
    return sorted(out, key=lambda x: (rank.get(x[0], 2), x[0], x[1]))


def is_leak(path: str) -> bool:
    parts = path.split("/")[:-1]
    return "credentials" in parts or ("artifacts" in parts and path.endswith((".conf", "kubeconfig", "kubectl.sh")))


def plain_secrets(data: Any, prefix: str = "") -> list[str]:
    """평문 비밀값이 든 변수 이름(점 표기)."""
    out: list[str] = []
    if isinstance(data, dict):
        for k, v in data.items():
            name = f"{prefix}{k}"
            if isinstance(v, (dict, list)):
                out += plain_secrets(v, name + ".")
            elif is_plain_secret(str(k), v):
                out.append(name)
    elif isinstance(data, list):
        for i, v in enumerate(data):
            out += plain_secrets(v, f"{prefix}{i}.")
    return out


def is_plain_secret(key: str, value: Any) -> bool:
    if not isinstance(value, str) or not value.strip() or value == VAULT or "{{" in value:
        return False
    return bool(re.search(r"-----BEGIN [A-Z ]*PRIVATE KEY-----", value) or (_SECRET_KEY.search(key) and not _NOT_SECRET.search(key)))


def masked(key: str, value: Any) -> Any:
    """화면에 보일 값 — 비밀값으로 보이면 가린다."""
    if isinstance(value, dict):
        return {k: masked(str(k), v) for k, v in value.items()}
    if isinstance(value, list):
        return [masked(key, v) for v in value]
    if is_plain_secret(key, value) or (isinstance(value, str) and _PEM.search(value)):
        return MASKED
    return value


def build_config(sha: str, texts: dict[str, str], all_files: list[str], inventory_path: str, extra_vars_path: Optional[str]) -> Config:
    if inventory_path not in texts:
        raise ConfigError(f"구성 파일 없음 — {inventory_path}")
    inv = parse_inventory(texts[inventory_path], inventory_path)
    vals: dict[str, Any] = {}
    src: dict[str, str] = {}
    secrets: list[tuple[str, str]] = [(inventory_path, f"{h}.{k}") for h, hv in inv.hosts.items() for k, v in hv.items() if is_plain_secret(k, v)]

    def put(data: Any, path: str) -> None:
        if data is None:
            return
        if not isinstance(data, dict):
            raise ConfigError(f"{path}: 변수 목록이 아님")
        for k, v in data.items():
            if k != VAULT:
                vals[str(k)], src[str(k)] = v, path

    def scan(data: Any, path: str) -> None:
        secrets.extend((path, n) for n in plain_secrets(data))

    # Ansible 순서 — 인벤토리에 적은 그룹 변수, group_vars 파일, 마지막에 extra vars
    shown = {"all", "k8s_cluster", CP, ETCD, NODE}
    for g in ("all", "k8s_cluster", ETCD, NODE, CP):
        put(inv.group_vars.get(g), inventory_path)
        scan(inv.group_vars.get(g), inventory_path)
    for g, path in group_files(texts, inventory_path):
        data = load_yaml(texts[path], path)
        scan(data, path)
        if g in shown:
            put(data, path)
    host_vars: dict[str, dict[str, Any]] = {}
    base = posixpath.join(posixpath.dirname(inventory_path), "host_vars") + "/"
    for path in sorted(p for p in texts if p.startswith(base)):
        data = load_yaml(texts[path], path)
        scan(data, path)
        if isinstance(data, dict):
            host_vars.setdefault(posixpath.splitext(path[len(base):].split("/")[0])[0] if path.count("/") == base.count("/") else path[len(base):].split("/")[0], {}).update(data)
    if extra_vars_path:
        if extra_vars_path not in texts:
            raise ConfigError(f"구성 파일 없음 — {extra_vars_path}")
        data = load_yaml(texts[extra_vars_path], extra_vars_path)
        scan(data, extra_vars_path)
        put(data, extra_vars_path)
    return Config(sha=sha, inventory_path=inventory_path, inventory=inv, vars=vals, sources=src, host_vars=host_vars,
                  leaked=[p for p in all_files if is_leak(p)], secrets=secrets, files=sorted(texts))


def wanted(files: Iterable[str], inventory_path: str, extra_vars_path: Optional[str]) -> list[str]:
    """실행과 화면에 필요한 파일만 — 인벤토리, group_vars, host_vars, extra vars."""
    folder = posixpath.dirname(inventory_path)
    keep = tuple(posixpath.join(folder, d) + "/" for d in ("group_vars", "host_vars", "patches"))
    return [p for p in files if p in (inventory_path, extra_vars_path) or (p.startswith(keep) and not is_leak(p))]


def edit_ini_hosts(text: str, *, add: Optional[dict[str, str]] = None, remove: Optional[str] = None) -> str:
    """INI 인벤토리에서 워커 줄만 더하거나 지운다 — 다른 줄과 주석은 그대로 둔다."""
    lines = text.splitlines()
    if remove:
        lines = [ln for ln in lines if ln.strip().split(" ")[0].split("\t")[0] != remove]
    if add:
        at = next((i for i, ln in enumerate(lines) if re.match(r"\s*\[(kube_node|kube-node)\]", ln)), None)
        if at is None:
            raise ConfigError("인벤토리에 [kube_node] 그룹이 없습니다")
        end = next((i for i in range(at + 1, len(lines)) if lines[i].lstrip().startswith("[")), len(lines))
        while end > at + 1 and not lines[end - 1].strip():
            end -= 1
        lines[end:end] = [f"{h} ansible_host={ip}" for h, ip in add.items()]
    return "\n".join(lines) + "\n"


def set_var(text: str, key: str, value: str) -> str:
    """YAML 파일의 맨 바깥 변수 1개를 바꾼다 — 주석과 순서를 지키려고 줄 단위로 고친다. 없으면 끝에 더한다."""
    line = f"{key}: {value}"
    out, n = re.subn(rf"(?m)^{re.escape(key)}:[^\n]*$", lambda _m: line, text, count=1)
    if n:
        # 여러 줄 값이면 한 줄만 바꿔서는 깨진다
        if yaml.load(out, Loader=_Loader).get(key) != yaml.safe_load(value):  # noqa: S506
            raise ConfigError(f"{key} 는 여러 줄 값이라 GitLab 에서 고쳐야 합니다")
        return out
    return (text.rstrip("\n") + "\n" if text.strip() else "") + line + "\n"


def set_worker_or_cp(text: str, host: str, control_plane: bool) -> str:
    """INI 인벤토리에서 호스트의 줄을 컨트롤 플레인이나 워커 그룹으로 옮긴다. 다른 줄은 그대로 둔다."""
    lines = text.splitlines()
    row = next((ln for ln in lines if ln.split()[:1] == [host] and "ansible_host" in ln), None)
    if row is None:
        raise ConfigError(f"{host} 의 줄을 찾을 수 없습니다")
    lines = [ln for ln in lines if ln.split()[:1] != [host]]
    want = (CP, "kube-master") if control_plane else (NODE, "kube-node")
    at = next((i for i, ln in enumerate(lines) if ln.strip() in [f"[{g}]" for g in want]), None)
    if at is None:
        raise ConfigError(f"인벤토리에 [{want[0]}] 그룹이 없습니다")
    end = at + 1
    while end < len(lines) and lines[end].strip() and not lines[end].lstrip().startswith("["):
        end += 1
    return "\n".join([*lines[:end], row, *lines[end:]]) + "\n"
