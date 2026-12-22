"""team(teamd)·OVS 본딩 LACP — 수집 셸을 가짜 sysfs·명령으로 실제 실행해 파서·시트 행·에이전트 보고 유지까지 확인."""
import json
import os
import subprocess
import uuid
from datetime import datetime, timedelta

import pytest

os.environ["DATABASE_URL"] = os.environ.get(
    "DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/k8s_monitor_test"
)
os.environ["REDIS_URL"] = os.environ.get("REDIS_URL", "redis://localhost:6379/0")

from app.services.nic_watch import inventory as I  # noqa: E402
from app.services.nic_watch import lag as LG  # noqa: E402
from app.services.nic_watch import ssh_collect as NS  # noqa: E402
from app.services.nic_watch.settings import normalize  # noqa: E402

CFG = normalize(None)


def _port(agg, selected, partner="00:1c:73:aa:bb:cc"):
    return {"link": {"up": True}, "runner": {"aggregator": {"id": agg, "selected": selected},
                                             "partner_lacpdu_info": {"system": partner}, "state": "current"}}


TEAM_STATE = json.dumps({
    "ports": {"ens1f0": _port(4, True), "ens1f1": _port(5, False, "00:00:00:00:00:00")},
    "runner": {"active": True, "fast_rate": True}, "setup": {"runner_name": "lacp"}}, indent=4)
TEAM_CONFIG = json.dumps({"device": "team0", "runner": {"name": "lacp", "tx_hash": ["eth", "ipv4"]}}, indent=4)
BOND_SHOW = """---- bond1 ----
bond_mode: balance-tcp
updelay: 0 ms
lacp_status: negotiated
active-backup primary: <none>

{m} ens2f0: enabled
  active {m}
  may_enable: true

{m} ens2f1: disabled
  may_enable: false
"""
LACP_SHOW = """---- bond1 ----
\tstatus: active negotiated
\tsys_id: 98:03:9b:00:00:01
\taggregation key: 1
\tlacp_time: slow

{m}: ens2f0: current attached
\tport_id: 2
\tactor sys_id: 98:03:9b:00:00:01
\tpartner sys_id: 00:1c:73:aa:bb:cc
\tpartner key: 32769

{m}: ens2f1: defaulted detached
\tport_id: 3
\tpartner sys_id: 00:00:00:00:00:00
"""


@pytest.fixture()
def node(tmp_path):
    """sysfs 를 흉내 낸 디렉터리와 명령들 — ``run(...)`` 이 수집 스크립트를 sh 로 돌려 해석한다."""
    net, bins = tmp_path / "net", tmp_path / "bin"
    bins.mkdir()

    def nic(name, master=None, device=True, sub=None):
        d = net / name
        d.mkdir(parents=True)
        (d / "operstate").write_text("up\n")
        if device:
            (d / "device").mkdir()
        if sub:
            (d / sub).mkdir()
        if master:
            (d / "master").symlink_to(net / master)

    def cmd(name, body):
        p = bins / name
        p.write_text("#!/bin/sh\n" + body)
        p.chmod(0o755)

    def run():
        script = NS.build_script(["lo"], ethtool="ethtool").replace("/sys/class/net", str(net))
        out = subprocess.run(["sh", "-c", script], capture_output=True, text=True, timeout=30,
                             env={"PATH": f"{bins}:/usr/bin:/bin"})
        return NS.parse_output(out.stdout, CFG)

    cmd("ethtool", '[ "$2" = team0 ] && echo "driver: team"; [ "$2" = vrf0 ] && echo "driver: vrf"; exit 0\n')
    return nic, cmd, run


def _by(parsed):
    return {i["name"]: i for i in parsed["interfaces"]}


def test_team_lacp_collected(node):
    nic, cmd, run = node
    nic("team0", device=False)
    nic("ens1f0", "team0")
    nic("ens1f1", "team0")
    cmd("teamdctl", f"[ \"$2\" = state ] && cat <<'E'\n{TEAM_STATE}\nE\n[ \"$2\" = config ] && cat <<'E'\n{TEAM_CONFIG}\nE\nexit 0\n")
    parsed = run()
    lag = _by(parsed)["ens1f0"]["lag"]
    assert lag == {"driver": "team", "name": "team0", "mode": "802.3ad", "lacp_rate": "fast", "hash_policy": "eth+ipv4",
                   "aggregator_id": 4, "selected": True, "partner_mac": "00:1c:73:aa:bb:cc"}
    assert parsed["errors"] == []
    rows = {r["iface"]: r for r in I.build_rows([{"node": "w1", "interfaces": parsed["interfaces"]}], CFG)}
    ok = rows["ens1f0"]
    assert (ok["bond"], ok["upper"], ok["lag_driver"], ok["lacp_rate"], ok["aggregator_id"]) == ("team0", None, "team", "fast", 4)
    assert not {f["code"] for f in ok["flags"]} & {"bond_mode", "hash_policy", "miimon_off", "lacp_rate", "lacp_aggregator"}
    assert {"lacp_aggregator", "lacp_no_partner"} <= {f["code"] for f in rows["ens1f1"]["flags"]}


@pytest.mark.parametrize("word", ["slave", "member"])
def test_ovs_lacp_collected(node, word):
    nic, cmd, run = node
    nic("ovs-system", device=False)
    for n in ("ens2f0", "ens2f1", "eno1"):
        nic(n, "ovs-system")
    cmd("ovs-appctl", f"[ \"$1\" = bond/show ] && cat <<'E'\n{BOND_SHOW.format(m=word)}E\n"
                      f"[ \"$1\" = lacp/show ] && cat <<'E'\n{LACP_SHOW.format(m=word)}E\nexit 0\n")
    parsed = run()
    rows = {r["iface"]: r for r in I.build_rows([{"node": "w1", "interfaces": parsed["interfaces"]}], CFG)}
    r = rows["ens2f0"]
    assert (r["bond"], r["mode"], r["hash_policy"], r["lacp_rate"], r["partner_mac"]) == (
        "bond1", "802.3ad", "balance-tcp", "slow", "00:1c:73:aa:bb:cc")
    assert {f["code"] for f in r["flags"]} == {"lacp_rate"}
    assert {"lacp_aggregator", "lacp_no_partner"} <= {f["code"] for f in rows["ens2f1"]["flags"]}
    assert (rows["eno1"]["bond"], rows["eno1"]["upper"], rows["eno1"]["upper_error"]) == (None, "ovs-system", LG.NOT_BONDED)
    assert parsed["errors"] == []


def test_failures_keep_reason_and_other_uppers_are_not_asked(node):
    nic, cmd, run = node
    nic("team0", device=False)
    nic("br0", device=False, sub="bridge")
    nic("vrf0", device=False)
    nic("ens1f0", "team0")
    nic("ens1f1", "br0")
    nic("ens2f0", "vrf0")
    nic("ovs-system", device=False)
    nic("ens2f1", "ovs-system")
    cmd("teamdctl", 'echo "Failed to connect to daemon: Permission denied" >&2; exit 1\n')
    parsed = run()
    by = _by(parsed)
    assert by["ens1f0"]["lag"]["error"] == "teamdctl: Failed to connect to daemon: Permission denied"
    assert by["ens2f1"]["lag"]["error"] == "ovs-appctl: 노드에 명령이 없음"
    assert "lag" not in by["ens1f1"] and "lag" not in by["ens2f0"]
    assert len(parsed["errors"]) == 2


def test_command_paths_are_settings():
    cfg = normalize({"teamdctl_path": "/opt/bin/teamdctl", "ovs_appctl_path": "x; rm -rf /"})
    assert (cfg["teamdctl_path"], cfg["ovs_appctl_path"]) == ("/opt/bin/teamdctl", "ovs-appctl")
    script = NS.build_script([], teamdctl=cfg["teamdctl_path"], ovs_appctl="a;b")
    assert "sec state /opt/bin/teamdctl" in script and "a;b" not in script


def test_agent_report_keeps_ssh_value_until_upper_changes():
    from app.database import Base, SessionLocal, engine
    from app.models import Cluster
    from app.models.node_nic import NodeNicState
    from app.services.nic_watch import service as svc

    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    cluster = Cluster(id=uuid.uuid4(), name=f"lag-{uuid.uuid4().hex[:8]}", api_endpoint="https://x")
    db.add(cluster)
    db.commit()
    t = datetime(2026, 12, 22, 1, 0)
    lag = {"driver": "team", "name": "team0", "mode": "802.3ad", "lacp_rate": "fast", "aggregator_id": 4, "selected": True}
    nic = {"name": "ens1f0", "kind": "physical", "operstate": "up", "master": "team0"}

    def send(minutes, source, **over):
        at = t + timedelta(minutes=minutes)
        svc.ingest(db, cluster, "w1", "10.0.0.1", None, at.isoformat(), {"interfaces": [{**nic, **over}]}, now=at, source=source)
        return db.query(NodeNicState).filter(NodeNicState.cluster_id == cluster.id).one().interfaces[0].get("lag")

    try:
        assert send(0, "ssh", lag=lag)["at"] == t.isoformat()
        kept = send(10, "agent")
        assert kept["mode"] == "802.3ad" and kept["at"] == t.isoformat()
        assert send(20, "agent", master="bond0") is None
    finally:
        db.rollback()
        db.query(NodeNicState).filter(NodeNicState.cluster_id == cluster.id).delete()
        db.delete(cluster)
        db.commit()
        db.close()
