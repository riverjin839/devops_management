"""드롭 추적 설정 — 명령 틀은 화면에서 고치지만, 다른 사람의 SSH 계정·특권 파드로 도는 명령이라 프로그램과 옵션을 제한한다."""
from __future__ import annotations

import re
import shlex
from typing import Any

from sqlalchemy.orm import Session

from app.models.app_setting import AppSetting
from app.services.tcpdump_multi import TcpdumpMultiError

SETTINGS_KEY = "drop_trace.settings"
PWRU_MAX_LINES = 5000

DEFAULTS: dict[str, Any] = {
    "kernel_source": "auto",        # auto | pod | ssh | off
    "kernel_nodes": "arrived",      # arrived | all
    "max_sec": 60,
    "pwru_image": "docker.io/cilium/pwru:v1.0.12",
    "pod_namespace": "kube-system",
    "cilium_namespace": "kube-system",
    "cilium_daemonset": "cilium",
    "tcpdump_cmd": "tcpdump -i {iface} -n -tt -l 'host {client_ip} and tcp port {port}'",
    "cilium_cmd": "cilium-dbg monitor --type drop",
    "pwru_cmd": "pwru --output-tuple --output-meta 'host {client_ip} and tcp port {port}'",
    # -s: 노드에 남는 nstat 이력 파일을 건드리지 않는다(다른 사람이 보는 증가량이 바뀌지 않게)
    "nstat_cmd": "nstat -azs TcpExtIPReversePathFilter IpInAddrErrors TcpExtListenDrops",
}

_SHELL_BAD = re.compile(r"[;`$|&<>\\\n]")
_VARS = {"{client_ip}", "{port}", "{iface}"}
# tcpdump 의 파일 쓰기·읽기·명령 실행 옵션(-w -r -F -C -G -W -z -Z -V)
_TCPDUMP_BAD_FLAGS = set("wrFCGWzZV")
_PWRU_BAD = ("--output-file", "--ready-file", "--output-limit-lines", "--help", "--version", "-h")


def _split(label: str, cmd: str) -> list[str]:
    if _SHELL_BAD.search(cmd):
        raise TcpdumpMultiError(f"{label} 명령에 쓸 수 없는 문자가 있습니다 (; ` $ | & < > \\).")
    unknown = set(re.findall(r"\{[^}]*\}?", cmd)) - _VARS
    if unknown:
        raise TcpdumpMultiError(f"{label} 명령의 {sorted(unknown)[0]} 은(는) 채울 수 없는 값입니다 ({{client_ip}} {{port}} {{iface}}).")
    try:
        words = shlex.split(cmd)
    except ValueError as e:
        raise TcpdumpMultiError(f"{label} 명령의 따옴표가 맞지 않습니다.") from e
    if not words:
        raise TcpdumpMultiError(f"{label} 명령이 비어 있습니다.")
    return words


def validate(cfg: dict[str, Any]) -> None:
    words = _split("tcpdump", cfg["tcpdump_cmd"])
    if words[0] != "tcpdump":
        raise TcpdumpMultiError("tcpdump 명령은 tcpdump 로 시작해야 합니다.")
    for w in words[1:]:
        if w.startswith("--") or (w.startswith("-") and set(w[1:]) & _TCPDUMP_BAD_FLAGS):
            raise TcpdumpMultiError(f"tcpdump 옵션 {w} 은(는) 쓸 수 없습니다 — 파일·명령 실행 옵션은 막습니다.")
    kernel = _split("커널", cfg["pwru_cmd"])
    if kernel[0].rsplit("/", 1)[-1] != "pwru":
        raise TcpdumpMultiError("커널 명령은 pwru(또는 /경로/pwru)로 시작해야 합니다.")
    bad = next((w for w in kernel[1:] if w.startswith(_PWRU_BAD)), None)
    if bad:
        raise TcpdumpMultiError(f"pwru 옵션 {bad} 은(는) 쓸 수 없습니다 — 파일 쓰기·줄 상한은 서버가 정합니다.")
    for label, key in (("tcpdump", "tcpdump_cmd"), ("커널", "pwru_cmd")):
        # 출발지를 좁히지 않으면 노드의 모든 패킷이 걸린다
        if "{client_ip}" not in cfg[key]:
            raise TcpdumpMultiError(f"{label} 명령의 필터에 {{client_ip}} 가 있어야 합니다.")
    if not re.fullmatch(r"(cilium-dbg|cilium) monitor( [\w=,.-]+)*", cfg["cilium_cmd"].strip()):
        raise TcpdumpMultiError("Cilium 명령은 cilium-dbg monitor 로 시작해야 합니다.")
    if not re.fullmatch(r"nstat( -[aznsrpj]+)*( [\w*]+)+", cfg["nstat_cmd"].strip()):
        raise TcpdumpMultiError("카운터 명령은 'nstat -azs 카운터이름 …' 형식이어야 합니다.")


def port_expr(ports: list[int]) -> str:
    uniq = sorted(set(ports))
    return str(uniq[0]) if len(uniq) == 1 else "(" + " or ".join(map(str, uniq)) + ")"


def render(template: str, *, client_ip: str, ports: list[int], iface: str = "any") -> str:
    return (template.replace("{client_ip}", client_ip).replace("{port}", port_expr(ports)).replace("{iface}", iface))


def render_pwru(template: str, *, client_ip: str, ports: list[int]) -> list[str]:
    program, *rest = shlex.split(render(template, client_ip=client_ip, ports=ports))
    return [program, "--output-limit-lines", str(PWRU_MAX_LINES), *rest]


def _all(db: Session) -> tuple[AppSetting | None, dict[str, Any]]:
    row = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
    return row, dict(row.value) if row and isinstance(row.value, dict) else {}


def load(db: Session, cluster_id: Any) -> dict[str, Any]:
    saved = _all(db)[1].get(str(cluster_id)) or {}
    return {**DEFAULTS, **{k: v for k, v in saved.items() if k in DEFAULTS}}


def save(db: Session, cluster_id: Any, cfg: dict[str, Any]) -> None:
    validate(cfg)
    row, value = _all(db)
    value[str(cluster_id)] = cfg
    if row is None:
        db.add(AppSetting(key=SETTINGS_KEY, value=value))
    else:
        row.value = value
    db.commit()
