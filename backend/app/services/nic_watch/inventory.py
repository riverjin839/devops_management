"""K8S MANAGER ▸ NIC 탭 — 클러스터의 물리 NIC 인벤토리 시트(노드·인터페이스·본딩/LACP·제조사·ring·채널)와 일 스냅샷.

실시간 보기는 ``node_nic_states`` 의 마지막 보고를, 기준일 보기는 그날 00:30(KST)에 뜬 ``node_nic_daily_snapshots`` 를 읽는다.
두 보기가 같은 판정을 쓰도록 판정은 여기서 행 단위로 계산한다(전체 경고 판정 ``analyze.py`` 는 카운터 증가율까지 보므로 쓰지 않는다).
기준 값(본딩 모드·해시·LACP rate)은 NIC 감시 실효 설정(``service.effective_settings``)을 그대로 쓴다.
"""
from __future__ import annotations

from collections import Counter
from datetime import date, datetime, timedelta
from typing import Any, Optional
from zoneinfo import ZoneInfo

from sqlalchemy.orm import Session

from app.models.cluster import Cluster
from app.models.node_nic import NodeNicState
from app.models.node_nic_daily import NodeNicDailySnapshot
from app.services.nic_watch.service import effective_settings

KST = ZoneInfo("Asia/Seoul")
DAYS_LISTED = 30
LEVEL_ORDER = {"ok": 0, "info": 1, "warning": 2, "critical": 3}

# PCI vendor ID → 제조사. 목록에 없으면 드라이버 이름으로, 그것도 없으면 ID 를 그대로 보인다.
PCI_VENDORS = {
    "0x15b3": "Mellanox", "0x8086": "Intel", "0x14e4": "Broadcom", "0x1077": "QLogic", "0x10df": "Emulex",
    "0x19a2": "Emulex", "0x1924": "Solarflare", "0x177d": "Cavium", "0x1d0f": "Amazon", "0x1af4": "virtio",
    "0x15ad": "VMware", "0x10ec": "Realtek", "0x1137": "Cisco", "0x19e5": "Huawei", "0x1dd8": "AMD Pensando",
    "0x1022": "AMD", "0x8088": "Wangxun", "0x1590": "HPE",
}
DRIVER_VENDORS = {
    "mlx5_core": "Mellanox", "mlx4_en": "Mellanox", "ice": "Intel", "i40e": "Intel", "ixgbe": "Intel", "igb": "Intel",
    "e1000e": "Intel", "iavf": "Intel", "ixgbevf": "Intel", "bnxt_en": "Broadcom", "tg3": "Broadcom", "bnx2x": "Broadcom",
    "qede": "QLogic", "sfc": "Solarflare", "ena": "Amazon", "virtio_net": "virtio", "vmxnet3": "VMware",
    "hinic": "Huawei", "enic": "Cisco", "r8169": "Realtek",
}
ZERO_MAC = "00:00:00:00:00:00"


def vendor_name(pci: Optional[dict[str, Any]], driver: Optional[dict[str, Any]]) -> Optional[str]:
    vid = ((pci or {}).get("vendor") or "").lower()
    if vid in PCI_VENDORS:
        return PCI_VENDORS[vid]
    drv = (driver or {}).get("driver") or ""
    return DRIVER_VENDORS.get(drv) or vid or None


def _slim_iface(it: dict[str, Any]) -> dict[str, Any]:
    """스냅샷에 남길 필드만(카운터·offload 제외)."""
    b = it.get("bond") or {}
    lacp = it.get("lacp") or {}
    return {
        "name": it.get("name"), "kind": it.get("kind"), "operstate": it.get("operstate"), "carrier": it.get("carrier"),
        "speed": it.get("speed"), "master": it.get("master"), "ring": it.get("ring"), "channels": it.get("channels"),
        "driver": it.get("driver"), "pci": it.get("pci"), "lag": it.get("lag"),
        "lacp": {k: lacp.get(k) for k in ("aggregator_id", "partner_mac", "mii_status")} if lacp else None,
        "bond": ({"mode": b.get("mode"), "xmit_hash_policy": b.get("xmit_hash_policy"), "lacp_rate": b.get("lacp_rate"),
                  "miimon": b.get("miimon"), "slaves": b.get("slaves") or [],
                  "active": {k: (b.get("active") or {}).get(k) for k in ("aggregator_id", "partner_mac")}}
                 if it.get("kind") == "bond" else None),
    }


def _inventory_ifaces(ifaces: Any) -> list[dict[str, Any]]:
    return [_slim_iface(i) for i in (ifaces or []) if isinstance(i, dict) and i.get("kind") in ("physical", "bond")]


def _channels(ch: Optional[dict[str, Any]]) -> tuple[Optional[int], Optional[int]]:
    if not ch:
        return None, None
    if ch.get("combined_max"):
        return ch.get("combined"), ch.get("combined_max")
    return ch.get("rx"), ch.get("rx_max")


def _flag(out: list[dict[str, Any]], level: str, code: str, title: str) -> None:
    out.append({"level": level, "code": code, "title": title})


def _node_rows(node: str, ifaces: list[dict[str, Any]], cfg: dict[str, Any], host_ip: Optional[str] = None) -> list[dict[str, Any]]:
    by_name = {i["name"]: i for i in ifaces if i.get("name")}
    rows = []
    for it in ifaces:
        if it.get("kind") != "physical":
            continue
        master = it.get("master")
        bond_if = by_name.get(master) if master else None
        b = (bond_if or {}).get("bond") or {}
        lacp = it.get("lacp") or {}
        lag = it.get("lag") or {}
        bonded = bool(lag.get("mode")) or bond_if is not None
        if lag.get("mode"):
            b = {**lag, "xmit_hash_policy": lag.get("hash_policy")}
            lacp = lag
        ring = it.get("ring") or {}
        ch_cur, ch_max = _channels(it.get("channels"))
        drv = it.get("driver") or {}
        flags: list[dict[str, Any]] = []
        if it.get("operstate") not in (None, "up") or it.get("carrier") == 0:
            _flag(flags, "critical", "link_down", f"링크 {it.get('operstate') or 'down'}")
        if any(ring.get(k) is not None and ring.get(f"{k}_max") and ring[k] < ring[f"{k}_max"] for k in ("rx", "tx")):
            _flag(flags, "warning", "ring_below_max", "Ring 이 하드웨어 최대보다 작음")
        if ch_cur is not None and ch_max and ch_cur < ch_max:
            _flag(flags, "info", "channel_below_max", "채널이 최대보다 적음")
        if bonded:
            mode = b.get("mode")
            if cfg.get("expected_bond_mode") and mode and mode != cfg["expected_bond_mode"]:
                _flag(flags, "warning", "bond_mode", f"본딩 모드 {mode} — 기준 {cfg['expected_bond_mode']}")
            if bond_if is not None and not b.get("miimon"):
                _flag(flags, "warning", "miimon_off", "miimon 0 — 링크 감시 꺼짐")
            if mode == "802.3ad":
                if cfg.get("expected_lacp_rate") and b.get("lacp_rate") and b["lacp_rate"] != cfg["expected_lacp_rate"]:
                    _flag(flags, "warning", "lacp_rate", f"LACP rate {b['lacp_rate']} — 기준 {cfg['expected_lacp_rate']}")
                # team·OVS 의 해시는 이름 체계가 달라 본딩 기준과 비교하지 않는다
                if (bond_if is not None and cfg.get("expected_hash_policy") and b.get("xmit_hash_policy")
                        and b["xmit_hash_policy"] != cfg["expected_hash_policy"]):
                    _flag(flags, "warning", "hash_policy", f"해시 {b['xmit_hash_policy']} — 기준 {cfg['expected_hash_policy']}")
                active_agg = (b.get("active") or {}).get("aggregator_id")
                if active_agg is not None and lacp.get("aggregator_id") not in (None, active_agg):
                    _flag(flags, "critical", "lacp_aggregator", f"활성 Aggregator {active_agg} 밖 — 집계 실패")
                if lag.get("selected") is False:
                    _flag(flags, "critical", "lacp_aggregator", "LACP 묶음에 들어가지 못함 — 집계 실패")
                if (lacp.get("partner_mac") or "").lower() == ZERO_MAC:
                    _flag(flags, "critical", "lacp_no_partner", "스위치와 LACP 협상 안 됨")
        rows.append({
            "node": node, "host_ip": host_ip, "iface": it["name"], "operstate": it.get("operstate"), "speed": it.get("speed"),
            "bond": lag["name"] if lag.get("mode") else (master if bond_if is not None else None),
            # LACP 를 읽지 못한 상위와 그 이유 — 칸이 비는 까닭을 화면이 보인다
            "upper": None if bonded else master, "upper_error": lag.get("error"),
            "lag_driver": lag.get("driver") if lag.get("mode") else None, "lag_at": lag.get("at") if lag.get("mode") else None,
            "mode": b.get("mode"),
            "lacp_rate": b.get("lacp_rate"), "hash_policy": b.get("xmit_hash_policy"), "miimon": b.get("miimon"),
            "aggregator_id": lacp.get("aggregator_id"), "active_aggregator_id": (b.get("active") or {}).get("aggregator_id"),
            "partner_mac": lacp.get("partner_mac"),
            "vendor": vendor_name(it.get("pci"), drv), "pci_vendor": (it.get("pci") or {}).get("vendor"),
            "pci_device": (it.get("pci") or {}).get("device"),
            "driver": drv.get("driver"), "driver_version": drv.get("version"), "firmware": drv.get("firmware"),
            "bus": drv.get("bus"),
            "ring_rx": ring.get("rx"), "ring_rx_max": ring.get("rx_max"), "ring_tx": ring.get("tx"), "ring_tx_max": ring.get("tx_max"),
            "channels": ch_cur, "channels_max": ch_max,
            "flags": flags,
        })
    return rows


# 전일 대비 「변경」 칸이 비교하는 값 — (키, 화면 이름)
CHANGE_FIELDS = (
    ("vendor", "제조사"), ("driver", "드라이버"), ("firmware", "FW"), ("bond", "Bond"), ("mode", "모드"),
    ("lacp_rate", "Rate"), ("hash_policy", "해시"), ("miimon", "miimon"),
    ("ring_rx", "RX"), ("ring_tx", "TX"), ("channels", "채널"),
)


def _changes(row: dict[str, Any], base: Optional[dict[str, Any]], base_known: bool) -> list[dict[str, Any]]:
    if base is None:
        return [{"field": "iface", "label": "새 NIC", "from": None, "to": row["iface"]}] if base_known else []
    # team·OVS 값을 처음 읽은 날은 바뀐 것이 아니다
    known = not row["lag_driver"] or base["lag_driver"]
    return [{"field": k, "label": label, "from": base.get(k), "to": row.get(k)}
            for k, label in CHANGE_FIELDS
            if base.get(k) != row.get(k) and row.get(k) is not None and (known or base.get(k) is not None)]


def build_rows(states: list[dict[str, Any]], cfg: dict[str, Any],
               base_states: Optional[list[dict[str, Any]]] = None) -> list[dict[str, Any]]:
    """states: [{node, interfaces, collected_at?}] → 행. ``base_states`` 가 있으면 그 값과 비교한 ``changes`` 를 붙인다."""
    rows = [{**r, "reported_at": st["collected_at"].isoformat() if st.get("collected_at") else None}
            for st in sorted(states, key=lambda s: s["node"])
            for r in _node_rows(st["node"], _inventory_ifaces(st["interfaces"]), cfg, st.get("host_ip"))]
    # 제조사가 클러스터 다수와 다른 NIC
    vendors = Counter(r["vendor"] for r in rows if r["vendor"])
    if len(vendors) > 1:
        major = vendors.most_common(1)[0][0]
        for r in rows:
            if r["vendor"] and r["vendor"] != major:
                _flag(r["flags"], "warning", "vendor_diff", f"제조사 다름 — 다수 {major}")
    base_idx: dict[tuple[str, str], dict[str, Any]] = {}
    base_nodes: set[str] = set()
    for st in base_states or []:
        base_nodes.add(st["node"])
        for r in _node_rows(st["node"], _inventory_ifaces(st["interfaces"]), cfg):
            base_idx[(r["node"], r["iface"])] = r
    for r in rows:
        r["level"] = max((f["level"] for f in r["flags"]), key=lambda x: LEVEL_ORDER[x], default="ok")
        r["changes"] = (_changes(r, base_idx.get((r["node"], r["iface"])), r["node"] in base_nodes)
                        if base_states is not None else [])
    return rows


def today_kst(now: Optional[datetime] = None) -> date:
    return (now or datetime.utcnow()).replace(tzinfo=ZoneInfo("UTC")).astimezone(KST).date()


def _snapshot_states(db: Session, cluster_id: Any, day: date) -> list[dict[str, Any]]:
    rows = (db.query(NodeNicDailySnapshot)
            .filter(NodeNicDailySnapshot.cluster_id == cluster_id, NodeNicDailySnapshot.day == day).all())
    return [{"node": r.node, "interfaces": r.interfaces or [], "collected_at": r.collected_at} for r in rows]


def _latest_day(db: Session, cluster_id: Any, before: date, inclusive: bool) -> Optional[date]:
    q = db.query(NodeNicDailySnapshot.day).filter(NodeNicDailySnapshot.cluster_id == cluster_id)
    q = q.filter(NodeNicDailySnapshot.day <= before if inclusive else NodeNicDailySnapshot.day < before)
    hit = q.order_by(NodeNicDailySnapshot.day.desc()).first()
    return hit[0] if hit else None


def cluster_inventory(db: Session, cluster: Cluster, day: Optional[date] = None,
                      now: Optional[datetime] = None) -> dict[str, Any]:
    """``day`` 가 없으면 실시간(마지막 보고) — 변경은 가장 최근 일 스냅샷 대비. 있으면 그날 스냅샷 — 변경은 그 전 스냅샷 대비."""
    cfg = effective_settings(db, cluster)
    today = today_kst(now)
    live = db.query(NodeNicState).filter(NodeNicState.cluster_id == cluster.id).all()
    host_ips = {r.node: r.host_ip for r in live}
    if day is None:
        states = [{"node": r.node, "interfaces": r.interfaces or [], "collected_at": r.received_at} for r in live]
        base_day = _latest_day(db, cluster.id, today, inclusive=True)
    else:
        states = _snapshot_states(db, cluster.id, day)
        base_day = _latest_day(db, cluster.id, day, inclusive=False)
    for st in states:
        st["host_ip"] = host_ips.get(st["node"])
    base = _snapshot_states(db, cluster.id, base_day) if base_day else None
    rows = build_rows(states, cfg, base)
    stamps = [s["collected_at"] for s in states if s.get("collected_at")]
    days = [d for (d,) in (db.query(NodeNicDailySnapshot.day).filter(NodeNicDailySnapshot.cluster_id == cluster.id)
                           .filter(NodeNicDailySnapshot.day >= today - timedelta(days=DAYS_LISTED))
                           .distinct().order_by(NodeNicDailySnapshot.day.desc()).all())]
    count = Counter(r["level"] for r in rows)
    return {
        "cluster_id": str(cluster.id),
        "day": day.isoformat() if day else None,
        "base_day": base_day.isoformat() if base_day else None,
        "days": [d.isoformat() for d in days],
        "reported_at": max(stamps).isoformat() if stamps else None,
        "expected": {"bond_mode": cfg.get("expected_bond_mode"), "hash_policy": cfg.get("expected_hash_policy"),
                     "lacp_rate": cfg.get("expected_lacp_rate")},
        "summary": {
            "nodes": len({s["node"] for s in states}), "nics": len(rows),
            "critical": count.get("critical", 0), "warning": count.get("warning", 0), "info": count.get("info", 0),
            "vendors": sorted({r["vendor"] for r in rows if r["vendor"]}),
        },
        "rows": rows,
    }


def take_daily_snapshot(db: Session, now: Optional[datetime] = None) -> dict[str, Any]:
    """모든 클러스터의 노드별 마지막 NIC 보고를 오늘(KST) 날짜 스냅샷으로 남긴다(같은 날 다시 돌면 덮어쓴다)."""
    day = today_kst(now)
    written = 0
    for st in db.query(NodeNicState).all():
        ifaces = _inventory_ifaces(st.interfaces)
        if not ifaces:
            continue
        row = (db.query(NodeNicDailySnapshot)
               .filter(NodeNicDailySnapshot.cluster_id == st.cluster_id, NodeNicDailySnapshot.day == day,
                       NodeNicDailySnapshot.node == st.node).first())
        if row is None:
            row = NodeNicDailySnapshot(cluster_id=st.cluster_id, day=day, node=st.node)
            db.add(row)
        row.collected_at = st.collected_at or st.received_at
        row.interfaces = ifaces
        written += 1
    db.commit()
    return {"day": day.isoformat(), "nodes": written}
