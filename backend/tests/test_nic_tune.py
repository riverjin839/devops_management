"""NIC 튜닝 창 — 명령 성격 판정, 실행 전 확인, 이중화 없는 NIC 보호, LACP 빈칸 이유(실제 DB, 가짜 SSH)."""
import os
import uuid

import pytest

os.environ["DATABASE_URL"] = os.environ.get(
    "DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/k8s_monitor_test"
)
os.environ["REDIS_URL"] = os.environ.get("REDIS_URL", "redis://localhost:6379/0")

from app.database import Base, SessionLocal, engine  # noqa: E402
from app.main import _ensure_pgvector_extension  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.cluster import Cluster  # noqa: E402
from app.models.node_nic import NodeNicState  # noqa: E402
from app.models.user import User  # noqa: E402
from app.routers import nic_tune as R  # noqa: E402
from app.services import nic_tune as NT  # noqa: E402
from app.services import ssh_runner  # noqa: E402
from app.services.nic_watch import inventory as I  # noqa: E402
from app.services.nic_watch import ssh_collect as NS  # noqa: E402
from app.services.nic_watch.settings import normalize  # noqa: E402
from app.services.ssh_runner import SSHResult  # noqa: E402

ARM = ("systemd-run --collect --unit=pep-nic-rollback-ens1f0 --on-active=300s /bin/sh -c "
       "'ethtool -G ens1f0 rx 1024 tx 1024; ethtool -L ens1f0 combined 32'")


@pytest.mark.parametrize("cmd,level", [
    ("ethtool ens1f0", "read"), ("ethtool -g ens1f0", "read"), ("sudo -n ethtool -l ens1f0", "read"),
    ("cat /proc/net/bonding/bond0", "read"), ("ethtool -S ens1f0 | grep drop", "read"),
    ("ip -s link show ens1f0", "read"), ("ip link", "read"), ("nmcli connection show bond0", "read"),
    ("systemctl status pep-nic-rollback.timer", "read"), (ARM, "read"),
    ("ethtool -G ens1f0 rx 8192", "link"), ("ethtool -L ens1f1 combined 63", "link"), ("ethtool -r ens1f0", "link"),
    ("ethtool -g ens1f0; ethtool -G ens1f0 rx 1", "danger"), ("cat x | ethtool -G ens1f0 rx 1", "danger"),
    ("ip link set ens1f0 down", "danger"), ("reboot", "danger"), ("nmcli connection up bond0", "danger"),
    ("echo 0 > /sys/class/net/bond0/bonding/miimon", "danger"), ("$(echo reboot)", "danger"),
    (ARM.replace("combined 32", "combined 32; reboot"), "danger"),
    ("systemctl stop pep-nic-rollback-ens1f0.timer", "stop"), ("systemctl stop pep-nic-rollback-ens9.timer", "change"),
    ("nmcli connection modify ens1f0 ethtool.ring-rx 8192", "change"), ("cat $(foo)", "change"), ("rm -rf /tmp/x", "change"),
])
def test_classify(cmd, level):
    assert NT.classify(cmd, "ethtool", "ens1f0").level == level


def test_classify_reads_target_iface():
    assert NT.classify("ethtool -G ens9 rx 1", "ethtool", "ens1f0").iface == "ens9"


def test_arm_only_accepts_this_iface():
    assert not NT.is_arm_command(ARM, "ethtool", "ens1f1")


def _ssh_text(rx, ch, bonded=True, extra_bond=""):
    out = []
    if bonded:
        out += ["@@IF bond0", "bonding=1", "bond.mode=802.3ad 4", "bond.miimon=100", "bond.lacp_rate=fast 1",
                "bond.slaves=ens1f0 ens1f1", *([extra_bond] if extra_bond else []), "@@PROC",
                "Slave Interface: ens1f0", "MII Status: up", "Aggregator ID: 1",
                "Slave Interface: ens1f1", "MII Status: up", "Aggregator ID: 1", "@@END"]
    out += ["@@IF ens1f0", "operstate=up", "device=1", *(["master=bond0"] if bonded else []),
            "@@ETH g", "Pre-set maximums:", "RX: 8192", "TX: 8192", "Current hardware settings:", f"RX: {rx}", f"TX: {rx}", "@@END",
            "@@ETH l", "Pre-set maximums:", "Combined: 63", "Current hardware settings:", f"Combined: {ch}", "@@END"]
    if bonded:
        out += ["@@IF ens1f1", "operstate=up", "device=1", "master=bond0",
                "@@ETH g", "Pre-set maximums:", "RX: 8192", "TX: 8192", "Current hardware settings:", "RX: 4096", "TX: 4096", "@@END"]
    return "\n".join(out) + "\n"


def test_active_aggregator_falls_back_to_sysfs():
    text = _ssh_text(1024, 32, extra_bond="bond.ad_aggregator=1\nbond.ad_partner_mac=00:1C:73:AA:BB:CC\nbond.ad_num_ports=2")
    bond = NS.parse_output(text, normalize(None))["interfaces"][0]["bond"]
    assert bond["active"] == {"aggregator_id": 1, "ports": 2, "partner_mac": "00:1c:73:aa:bb:cc"}
    assert "ad_partner_mac" in NS.build_script(["lo"])


def test_rows_tell_why_lacp_is_blank():
    ifaces = [{"name": "ens1f0", "kind": "physical", "operstate": "up", "master": "team0"},
              {"name": "ens2f0", "kind": "physical", "operstate": "up", "master": None}]
    rows = I.build_rows([{"node": "w1", "interfaces": ifaces, "host_ip": "10.1.1.1"}], normalize(None))
    assert [(r["bond"], r["upper"], r["host_ip"]) for r in rows] == [(None, "team0", "10.1.1.1"), (None, None, "10.1.1.1")]


class FakeNode:
    def __init__(self):
        self.rx, self.ch, self.bonded, self.timer, self.ran, self.hosts = 1024, 32, True, False, [], set()

    def exec(self, target, cmd, **_kw):
        self.hosts.add(target.host)
        out = ""
        if "@@IF" in cmd:
            out = _ssh_text(self.rx, self.ch, self.bonded)
        elif "@@TIMER" in cmd:
            out = f"@@TIMER {'active' if self.timer else 'inactive'}\n@@CONN ens1f0\n@@PROP ethtool.ring-rx={self.rx}\n"
        else:
            self.ran.append(cmd)
            if "ethtool -G" in cmd and "systemd-run" not in cmd:
                self.rx = 8192
        return SSHResult(host=target.host, status="ok", exit_code=0, stdout=out, stderr="", duration_ms=1, error=None)


@pytest.fixture
def world(monkeypatch):
    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    tag = uuid.uuid4().hex[:8]
    cluster = Cluster(name=f"tune-{tag}", api_endpoint="https://c:6443")
    op = User(username=f"tune-op-{tag}", hashed_password="x", role="operator")
    db.add_all([cluster, op])
    db.flush()
    db.add(NodeNicState(cluster_id=cluster.id, node="w1", host_ip="10.9.1.1", interfaces=[]))
    db.commit()
    node = FakeNode()
    monkeypatch.setattr(ssh_runner, "_exec_ssh", node.exec)
    monkeypatch.setattr(R, "STATE_RETRY_SEC", 0)

    from fastapi.testclient import TestClient

    from app.auth.deps import get_current_user
    from app.main import app

    app.dependency_overrides[get_current_user] = lambda: op
    client = TestClient(app)

    def call(path, **body):
        return client.post(f"/api/v1/nic-tune/clusters/{cluster.id}/{path}",
                           json={"node": "w1", "iface": "ens1f0", "password": "s3cret", **body})

    yield call, node, db, cluster, op
    app.dependency_overrides.pop(get_current_user, None)
    db.rollback()
    db.query(AuditLog).filter(AuditLog.actor_user_id == op.id).delete(synchronize_session=False)
    db.query(Cluster).filter(Cluster.id == cluster.id).delete(synchronize_session=False)
    db.query(User).filter(User.id == op.id).delete(synchronize_session=False)
    db.commit()
    db.close()


def test_state_uses_reported_address(world):
    call, node, *_ = world
    st = call("state").json()
    assert node.hosts == {"10.9.1.1"} and st["host"] == "10.9.1.1"
    assert (st["ring_rx"], st["ring_rx_max"], st["channels"], st["channels_max"]) == (1024, 8192, 32, 63)
    assert st["bond"] == "bond0" and st["redundant"] and not st["rollback_active"]
    assert st["nm_props"] == [{"name": "ethtool.ring-rx", "value": "1024"}]
    assert call("state", node="nope").status_code == 404


def test_state_returns_every_nic_of_the_node(world):
    call, *_ = world
    nics = {r["iface"]: r for r in call("state").json()["nics"]}
    assert set(nics) == {"ens1f0", "ens1f1"}
    assert all(r["bond"] == "bond0" and r["mode"] == "802.3ad" and r["reported_at"] for r in nics.values())
    assert (nics["ens1f0"]["ring_rx"], nics["ens1f1"]["ring_rx"]) == (1024, 4096)


def test_link_command_waits_for_confirm_then_updates_sheet(world):
    call, node, db, cluster, op = world
    cmd = "ethtool -G ens1f0 rx 8192 tx 8192"
    need = call("run", command=cmd).json()
    assert need["result"] is None and need["confirmation"]["redundant"] and not need["confirmation"]["need_typed"]
    assert node.ran == []
    done = call("run", command=cmd, confirm=True).json()
    assert done["result"]["exit_code"] == 0 and done["state"]["ring_rx"] == 8192 and len(node.ran) == 1
    row = db.query(NodeNicState).filter(NodeNicState.cluster_id == cluster.id).one()
    db.refresh(row)
    assert next(i for i in row.interfaces if i["name"] == "ens1f0")["ring"]["rx"] == 8192
    log = db.query(AuditLog).filter(AuditLog.actor_user_id == op.id, AuditLog.action == "nic.tune.run").one()
    assert log.details["command"] == cmd and "s3cret" not in str(log.details)


def test_non_redundant_needs_timer_and_typed_name(world):
    call, node, *_ = world
    node.bonded = False
    cmd = "ethtool -G ens1f0 rx 8192"
    assert call("run", command=cmd).json()["confirmation"]["blocked"]
    assert call("run", command=cmd, confirm=True, confirm_iface="ens1f0").status_code == 409
    node.timer = True
    assert call("run", command=cmd, confirm=True).status_code == 422
    # 이 창의 타이머는 ens1f0 만 되돌린다 — 다른 인터페이스는 보호되지 않은 것으로 본다
    other = call("run", command="ethtool -G ens9 rx 8192").json()["confirmation"]
    assert other["blocked"] and not other["rollback_active"]
    assert node.ran == []
    assert call("run", command=cmd, confirm=True, confirm_iface="ens1f0").json()["state"]["ring_rx"] == 8192


def test_disabled_switch_and_multiline(world, monkeypatch):
    call, *_ = world
    assert call("run", command="ls\nreboot").status_code == 422
    monkeypatch.setenv("PEP_NODE_SSH_ENABLED", "false")
    assert call("state").status_code == 403
