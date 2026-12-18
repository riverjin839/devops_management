"""K8S MANAGER ▸ NIC 탭 — PCI 제조사 수집·인벤토리 행 판정·일 스냅샷과 전일 대비 변경(실제 DB) 테스트."""
import os
import uuid
from datetime import date, datetime

import pytest

os.environ["DATABASE_URL"] = os.environ.get(
    "DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/k8s_monitor_test"
)
os.environ["REDIS_URL"] = os.environ.get("REDIS_URL", "redis://localhost:6379/0")

from app.node_param_agent import nic as N  # noqa: E402
from app.services.nic_watch import inventory as I  # noqa: E402
from app.services.nic_watch.settings import DEFAULTS  # noqa: E402

CFG = {k: DEFAULTS[k] for k in ("expected_bond_mode", "expected_hash_policy", "expected_lacp_rate")}


def _phys(name, *, master="bond0", rx=8192, ch=63, vendor="0x15b3", agg=1, pmac="00:1c:73:aa:bb:cc", fw="22.39"):
    return {"name": name, "kind": "physical", "operstate": "up", "carrier": 1, "speed": 25000, "master": master,
            "ring": {"rx": rx, "rx_max": 8192, "tx": 8192, "tx_max": 8192},
            "channels": {"combined": ch, "combined_max": 63},
            "driver": {"driver": "mlx5_core", "version": "5.15", "firmware": fw, "bus": "0000:3b:00.0"},
            "pci": {"vendor": vendor, "device": "0x1017"},
            "lacp": {"aggregator_id": agg, "partner_mac": pmac}}


def _bond(rate="fast", hash_policy="layer3+4", miimon=100):
    return {"name": "bond0", "kind": "bond", "operstate": "up", "master": None,
            "bond": {"mode": "802.3ad", "xmit_hash_policy": hash_policy, "lacp_rate": rate, "miimon": miimon,
                     "slaves": ["ens1f0", "ens1f1"], "active": {"aggregator_id": 1, "partner_mac": "00:1c:73:aa:bb:cc"}}}


def test_read_pci_ids_and_vendor_name(tmp_path):
    d = tmp_path / "ens1f0"
    (d / "device").mkdir(parents=True)
    assert N.read_pci_ids(d) is None
    (d / "device" / "vendor").write_text("0x15b3\n")
    (d / "device" / "device").write_text("0x1017\n")
    assert N.read_pci_ids(d) == {"vendor": "0x15b3", "device": "0x1017"}
    assert I.vendor_name({"vendor": "0x8086"}, None) == "Intel"
    assert I.vendor_name(None, {"driver": "bnxt_en"}) == "Broadcom"
    assert I.vendor_name({"vendor": "0xabcd"}, {"driver": "unknown"}) == "0xabcd"
    assert I.vendor_name(None, None) is None


def test_ssh_script_reports_pci():
    from app.services.nic_watch import ssh_collect as NS
    from app.services.nic_watch.settings import normalize

    out = "@@IF ens1f0\noperstate=up\ndevice=1\npci_vendor=0x8086\npci_device=0x1593\n"
    r = NS.parse_output(out, normalize(None))
    assert r["interfaces"][0]["pci"] == {"vendor": "0x8086", "device": "0x1593"}
    assert "pci_vendor=" in NS.build_script(["lo"])


def test_rows_flags_and_bond_lacp_columns():
    healthy = {"node": "w1", "interfaces": [_bond(), _phys("ens1f0"), _phys("ens1f1")]}
    bad = {"node": "w2", "interfaces": [
        _bond(rate="slow", hash_policy="layer2", miimon=0),
        _phys("ens1f0", rx=1024, ch=8, vendor="0x8086", agg=2),
        _phys("ens1f1", pmac="00:00:00:00:00:00"),
        {"name": "bond0.100", "kind": "vlan", "master": None}]}
    rows = I.build_rows([bad, healthy], CFG)
    assert [(r["node"], r["iface"]) for r in rows] == [("w1", "ens1f0"), ("w1", "ens1f1"), ("w2", "ens1f0"), ("w2", "ens1f1")]
    assert all(r["level"] == "ok" and r["flags"] == [] for r in rows[:2])
    r = rows[2]
    assert r["bond"] == "bond0" and r["mode"] == "802.3ad" and r["lacp_rate"] == "slow" and r["miimon"] == 0
    assert r["vendor"] == "Intel" and r["channels"] == 8 and r["channels_max"] == 63
    codes = {f["code"] for f in r["flags"]}
    assert {"ring_below_max", "channel_below_max", "lacp_rate", "hash_policy", "miimon_off",
            "lacp_aggregator", "vendor_diff"} <= codes
    assert r["level"] == "critical"
    assert "lacp_no_partner" in {f["code"] for f in rows[3]["flags"]}
    assert rows[0]["changes"] == []  # 비교 기준 없음


def test_unbonded_nic_and_changes_vs_base():
    base = [{"node": "w1", "interfaces": [_bond(), _phys("ens1f0"), _phys("ens1f1")]}]
    cur = [{"node": "w1", "interfaces": [_bond(), _phys("ens1f0", rx=1024, fw="22.40"), _phys("ens1f1"),
                                        _phys("eno1", master=None)]},
           {"node": "w9", "interfaces": [_phys("eno1", master=None)]}]
    rows = {(r["node"], r["iface"]): r for r in I.build_rows(cur, CFG, base)}
    ch = {c["field"]: (c["from"], c["to"]) for c in rows[("w1", "ens1f0")]["changes"]}
    assert ch == {"ring_rx": (8192, 1024), "firmware": ("22.39", "22.40")}
    assert rows[("w1", "eno1")]["bond"] is None and rows[("w1", "eno1")]["changes"][0]["field"] == "iface"
    assert rows[("w9", "eno1")]["changes"] == []  # 기준에 없던 노드는 '새 NIC' 로 채우지 않는다


@pytest.fixture
def db():
    from app.database import Base, SessionLocal, engine
    from app.main import _ensure_pgvector_extension

    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    session = SessionLocal()
    yield session
    session.close()


@pytest.fixture
def cluster(db):
    from app.models.cluster import Cluster
    from app.models.node_nic import NodeNicState
    from app.models.node_nic_daily import NodeNicDailySnapshot

    c = Cluster(name=f"nicinv-{uuid.uuid4().hex[:8]}", api_endpoint="https://nic:6443")
    db.add(c)
    db.commit()
    yield c
    db.rollback()
    for m in (NodeNicDailySnapshot, NodeNicState):
        db.query(m).filter(m.cluster_id == c.id).delete(synchronize_session=False)
    db.query(Cluster).filter(Cluster.id == c.id).delete(synchronize_session=False)
    db.commit()


def test_daily_snapshot_day_view_and_live_changes(db, cluster):
    from app.models.node_nic_daily import NodeNicDailySnapshot
    from app.services.nic_watch import service as svc

    def report(at, rx):
        rep = {"interfaces": [_bond(), _phys("ens1f0", rx=rx), _phys("ens1f1")], "errors": []}
        svc.ingest(db, cluster, "w1", "10.0.0.1", "1.3.0", at.isoformat(), rep, now=at, source="ssh")

    d1 = datetime(2026, 12, 16, 15, 30)  # 12/17 00:30 KST
    report(d1, 8192)
    assert I.take_daily_snapshot(db, now=d1)["day"] == "2026-12-17"
    I.take_daily_snapshot(db, now=d1)  # 같은 날 다시 돌면 덮어쓴다
    assert db.query(NodeNicDailySnapshot).filter(NodeNicDailySnapshot.cluster_id == cluster.id).count() == 1

    d2 = datetime(2026, 12, 17, 15, 30)  # 12/18 00:30 KST
    report(d2, 1024)
    I.take_daily_snapshot(db, now=d2)
    snap = db.query(NodeNicDailySnapshot).filter(NodeNicDailySnapshot.day == date(2026, 12, 18),
                                                 NodeNicDailySnapshot.cluster_id == cluster.id).one()
    assert {i["name"] for i in snap.interfaces} == {"bond0", "ens1f0", "ens1f1"}
    assert "counters" not in snap.interfaces[0] and "features" not in snap.interfaces[0]

    day = I.cluster_inventory(db, cluster, date(2026, 12, 18), now=d2)
    assert day["day"] == "2026-12-18" and day["base_day"] == "2026-12-17"
    assert day["days"] == ["2026-12-18", "2026-12-17"]
    r = next(x for x in day["rows"] if x["iface"] == "ens1f0")
    assert r["changes"] == [{"field": "ring_rx", "label": "RX", "from": 8192, "to": 1024}]
    assert day["summary"]["nodes"] == 1 and day["summary"]["nics"] == 2 and day["summary"]["warning"] == 1

    live = I.cluster_inventory(db, cluster, now=d2)
    assert live["day"] is None and live["base_day"] == "2026-12-18" and live["reported_at"]
    assert all(x["changes"] == [] for x in live["rows"])
    assert live["expected"]["lacp_rate"] == DEFAULTS["expected_lacp_rate"]


def test_inventory_endpoint(db, cluster):
    from fastapi.testclient import TestClient

    from app.auth.deps import get_current_user
    from app.main import app
    from app.models.user import User

    app.dependency_overrides[get_current_user] = lambda: User(username="t", role="admin")
    try:
        client = TestClient(app)
        r = client.get(f"/api/v1/nic-watch/clusters/{cluster.id}/inventory")
        assert r.status_code == 200, r.text
        assert r.json()["rows"] == []
        assert client.get(f"/api/v1/nic-watch/clusters/{cluster.id}/inventory?day=bad").status_code == 422
        assert client.get(f"/api/v1/nic-watch/clusters/{uuid.uuid4()}/inventory").status_code == 404
    finally:
        app.dependency_overrides.pop(get_current_user, None)
