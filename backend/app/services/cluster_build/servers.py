"""설치할 서버 — DC 인벤토리와 노드 서버스펙을 이름으로 합친 목록, 그리고 로그인해 보는 접속 확인."""
from __future__ import annotations

import ipaddress
from concurrent.futures import as_completed
from typing import Any, Callable

from sqlalchemy.orm import Session

from app.models.cluster import Cluster
from app.models.dc_inventory import DcDevice, DcInterface, DcIpAddress, DcRack
from app.models.node_server_spec import NodeServerSpec
from app.services import command_trace
from app.services.cluster_build import plan as PLAN

# 노드 IP 로 쓸 만한 순서. BMC 는 쓰지 않는다
_PURPOSE = ("private-a", "private-b", "public-a", "public-b", "other")

SCRIPT = """echo "uid=$(id -u)"
echo "cpu=$(nproc)"
awk '/^MemTotal/ {printf "mem=%d\\n", ($2 + 524288) / 1048576}' /proc/meminfo
. /etc/os-release 2>/dev/null && echo "os=${PRETTY_NAME:-$NAME}"
"""


def catalog(db: Session, visible: Callable[[Any], bool]) -> list[dict[str, Any]]:
    """[{name, address, rack, cpu, memory_gb, os, used_by}] — 이름순. ``used_by`` 가 있으면 다른 클러스터가 쓰는 서버."""
    clusters = {c.id: c for c in db.query(Cluster)}
    label = lambda cid: clusters[cid].name if visible(cid) else "다른 클러스터"  # noqa: E731
    node_of = {ip: c.id for c in clusters.values() for ip in PLAN.node_addresses(c.node_ips)}
    racks = dict(db.query(DcRack.id, DcRack.name).all())
    ips: dict[Any, tuple[int, str]] = {}
    for device, purpose, role, address in db.query(DcInterface.device_id, DcInterface.purpose, DcIpAddress.role, DcIpAddress.address) \
            .join(DcIpAddress, DcIpAddress.interface_id == DcInterface.id):
        if role == "primary" and purpose in _PURPOSE:
            ips[device] = min(ips.get(device, (99, "")), (_PURPOSE.index(purpose), str(ipaddress.ip_interface(str(address)).ip)))
    rows: dict[str, dict[str, Any]] = {}
    for d in db.query(DcDevice).filter(DcDevice.role == "server", DcDevice.status != "decommission"):
        rows[d.hostname.lower()] = {"address": ips.get(d.id, (0, None))[1], "rack": racks.get(d.rack_id), "cpu": None, "memory_gb": None, "os": d.os_version, "cluster_id": d.cluster_id}
    for s in db.query(NodeServerSpec).filter(NodeServerSpec.status != "decommission"):
        r = rows.setdefault(s.hostname.lower(), {"address": None, "rack": None, "os": None, "cluster_id": None})
        r |= {"address": s.internal_ip or r["address"], "rack": r["rack"] or s.rack, "cpu": s.cpu_cores, "memory_gb": s.memory_gb, "os": s.os_image or r["os"],
              "cluster_id": s.cluster_id or r["cluster_id"]}
    out = []
    for name, r in sorted(rows.items()):
        cid = r.pop("cluster_id") or node_of.get(r["address"])
        out.append({"name": name, **r, "used_by": label(cid) if cid in clusters else None})
    return out


def login(hosts: list[dict[str, str]], creds: Any) -> list[dict[str, Any]]:
    """서버마다 로그인해 관리자 권한과 사양을 읽는다. 사양은 저장하지 않는다."""
    from app.services.node_inspector.ssh_collect import collect_node

    def one(h: dict[str, str]) -> dict[str, Any]:
        res = collect_node(h["name"], h["address"], creds, SCRIPT, connect_timeout=8, exec_timeout=20, want_clock=False)
        got = dict(ln.split("=", 1) for ln in res["output"].splitlines() if "=" in ln)
        err = res["error"]
        if err and "Unable to connect" in err:
            err = "PEP 에서 SSH 포트에 접속할 수 없음"
        if not err and got.get("uid") != "0":
            err = "관리자(root) 권한 없음" + (f" — {res['stderr'].strip().splitlines()[-1][:160]}" if res["stderr"].strip() else "")
        num = lambda k: int(got[k]) if got.get(k, "").isdigit() else None  # noqa: E731
        return {"name": h["name"], "ok": not err, "error": err, "cpu": num("cpu"), "memory_gb": num("mem"), "os": got.get("os")}
    with command_trace.ContextThreadPoolExecutor(max_workers=min(20, len(hosts))) as pool:
        return [f.result() for f in as_completed([pool.submit(one, h) for h in hosts])]
