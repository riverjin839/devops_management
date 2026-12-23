"""노드 메트릭 — 명령 해석·계산식·값 추출, 보고 처리와 API(실제 DB)."""
import os
import uuid

import pytest

os.environ["DATABASE_URL"] = os.environ.get("DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/k8s_monitor_test")
os.environ["REDIS_URL"] = os.environ.get("REDIS_URL", "redis://localhost:6379/0")

from app.services.node_metrics import catalog as K  # noqa: E402
from app.services.node_metrics import commands as C  # noqa: E402
from app.services.node_metrics import engine as E  # noqa: E402
from app.services.node_metrics import formula as F  # noqa: E402

FS = "block_size 4096\nblocks 1000\nblocks_free 300\nblocks_available 250\ninodes 100\ninodes_free 40\nread_only 0\n"
RAW = {
    "cpu_stat": "cpu  1000 0 500 8000 500 0 0 0 0 0\n",
    "cores": "8\n",
    "loadavg": "0.50 1.25 2.00 3/1234 999\n",
    "meminfo": "MemTotal: 1000 kB\nMemFree: 200 kB\nMemAvailable: 400 kB\nBuffers: 50 kB\nCached: 250 kB\nSwapTotal: 100 kB\n"
               "SwapFree: 60 kB\nDirty: 4 kB\nWriteback: 0 kB\nMapped: 7 kB\nCommitLimit: 600 kB\n",
    "vmstat": "pswpout 100\noom_kill 2\n",
    "kernel": "vm.dirty_ratio = 20\nvm.overcommit_ratio = 50\nfs.file-nr = 3000 0 900000\nfs.file-max = 900000\n"
              "kernel.random.entropy_avail = 256\nnet.netfilter.nf_conntrack_count = 90\nnet.netfilter.nf_conntrack_max = 100\n",
    "tcp_states": "established 12\nsyn-sent 0\nsyn-recv 1\nfin-wait-1 0\nfin-wait-2 0\ntime-wait 30\nclosed 0\nclose-wait 4\nlast-ack 0\n"
                  "listening 9\nclosing 0\n",
    "tcp_snmp": "Tcp: 1 200 120000 -1 10 20 0 0 12 5000 10000 100 0 3 0\n",
    "net_dev": "  eth0: 1000 10 0 0 0 0 0 0 2000 20 0 0 0 0 0 0\n bond0: 1000 10 0 0 0 0 0 0 2000 20 0 0 0 0 0 0\n",
    "uptime": "3600.50 7000.00\n",
    "clock": "server_offset_ms -12.500\nserver_latency_ms 3.000\n",
    "dns": "millis 4.200\naddresses 1\n",
    "agent_self": "cpu_user_seconds 1.00\ncpu_system_seconds 2.00\nmemory_bytes 4096\nvirtual_memory_bytes 8192\nfd_open 9\nfd_max 1024\n"
                  "sent_bytes 1000\nsent_ok 10\nsent_failed 0\nlast_send_ms 20.000\nlast_latency_ms 3.000\n",
    "health": "observed_seconds 1000\ngood_seconds 900\nconcerning_seconds 50\nbad_seconds 30\nunknown_seconds 20\ndisabled_seconds 0\n"
              "events_critical 1\nevents_warning 2\nevents_info 3\nalerts 2\n",
    "pods": "total 5\nrunning 2\npending 1\nfailed 1\nunready 2\nterminating 1\ncrashloop 1\nimage_pull 1\nrestarted 1\noom_killed 1\n",
    "pods_unready": "a/loop 20.0 CrashLoopBackOff\nb/pull 3.0 ImagePullBackOff\n",
    "pods_restarts": "a/loop 7 5.0 OOMKilled\n",
    "pods_cpu": "a/ok 0.25\n",
    "pods_memory": "a/ok 700\n",
    "pods_memory_limit": "a/ok/app 536870912 1073741824\n",
    "pods_volumes": "a/data 900 100 1000 5 50\n",
    "etcd": "",
}
LATER = {
    "cpu_stat": "cpu  1600 0 500 8200 700 0 0 0 0 0\n", "vmstat": "pswpout 700\noom_kill 3\n",
    "tcp_snmp": "Tcp: 1 200 120000 -1 10 20 0 0 12 6000 11000 130 0 3 0\n",
    "net_dev": "  eth0: 61000 70 0 0 0 0 0 0 2000 20 0 0 0 0 0 0\n bond0: 1000 10 120 0 0 0 0 0 2000 20 0 0 0 0 0 0\n",
}


def etcd_text(changes=3, fsync=(990, 1000, 4.0), **over):
    """etcd 3.5 의 /metrics 에서 읽는 줄."""
    fast, times, total = fsync
    lines = {"up": 1, "etcd_server_has_leader": 1, "etcd_server_is_leader": 0, "etcd_server_leader_changes_seen_total": changes,
             "etcd_server_heartbeat_send_failures_total": 0, "etcd_server_proposals_pending": 0, "etcd_server_proposals_failed_total": 0,
             "etcd_server_proposals_committed_total": "1.2e+06", "etcd_server_proposals_applied_total": 1199990, "etcd_server_slow_apply_total": 0,
             "etcd_server_quota_backend_bytes": "2.147483648e+09", "etcd_mvcc_db_total_size_in_bytes": 1073741824,
             "etcd_mvcc_db_total_size_in_use_in_bytes": 536870912, "etcd_debugging_mvcc_keys_total": 1500,
             'etcd_disk_wal_fsync_duration_seconds_bucket{le="0.016"}': fast, "etcd_disk_wal_fsync_duration_seconds_sum": total,
             "etcd_disk_wal_fsync_duration_seconds_count": times, 'etcd_disk_backend_commit_duration_seconds_bucket{le="0.032"}': 10,
             "etcd_disk_backend_commit_duration_seconds_sum": 1, "etcd_disk_backend_commit_duration_seconds_count": 10,
             "process_resident_memory_bytes": 1e8, "process_open_fds": 100, "process_max_fds": 1000, **over}
    return "".join(f"{k} {v}\n" for k, v in lines.items())


RAW["etcd"] = etcd_text()
LATER["etcd"] = etcd_text(4, (1080, 1100, 5.0))
DISK = {"/sys/block/sda/stat": " 100 5 800 1000 200 0 1600 4000 0 3000 5000\n", "/sys/block/nvme0n1/stat": " 1 0 8 1 1 0 8 1 0 1 1\n"}
DISK_LATER = {**DISK, "/sys/block/sda/stat": " 400 5 3200 1600 500 0 4000 7000 0 33000 65000\n"}
# 에이전트가 아니라 PEP 서버가 판정 기록에서 읽는 메트릭
SERVER_METRICS = sum(m["source_key"] == "health" for m in K.METRICS)
BOND = "MII Status: up\n\nSlave Interface: eth0\nMII Status: up\n\nSlave Interface: eth1\nMII Status: down\n"


def report(boot, disk=DISK, **over):
    reads = {s["key"]: C.parse(s["command"]) for s in K.SOURCES}
    raw = {**RAW, **over}
    sources = {k: {"rev": reads[k].rev, "items": [{"target": "", "raw": v}]} for k, v in raw.items()}
    sources["filesystem"] = {"rev": reads["filesystem"].rev, "items": [
        {"target": "/", "raw": FS}, {"target": "/var/lib/kubelet", "error": "에이전트에 연결되지 않은 경로입니다"}]}
    for key, items in (("block_stat", disk), ("nic_speed", {"/sys/class/net/eth0/speed": "25000\n"}), ("bonding", {"/proc/net/bonding/bond0": BOND})):
        sources[key] = {"rev": reads[key].rev, "items": [{"target": t, "raw": v} for t, v in items.items()]}
    return {"boot_sec": boot, "sources": sources}


# ── 명령 ─────────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("command,kind,targets,lines", [
    ("cat /proc/meminfo", "file", ["/proc/meminfo"], []),
    ("grep -e '^cpu ' -e '^ctxt' /proc/stat", "file", ["/proc/stat"], ["cpu ", "ctxt"]),
    ("grep -e '^ *eth' -e '^ *en' /proc/net/dev", "file", ["/proc/net/dev"], [" *eth", " *en"]),
    ("grep '^Tcp:' /proc/net/snmp", "file", ["/proc/net/snmp"], ["Tcp:"]),
    ("cat /sys/class/net/*/speed", "file", ["/sys/class/net/*/speed"], []),
    ("sysctl vm.swappiness fs.file-nr", "sysctl", ["vm.swappiness", "fs.file-nr"], []),
    ("stat -f / /data", "statfs", ["/", "/data"], []),
    ("getent hosts {node}", "dns", ["{node}"], []),
    ("nproc", "nproc", [], []),
    ("pep-agent self", "self", [], []),
    ("pep-agent pods unready", "pods", ["unready"], []),
    ("curl -s http://127.0.0.1:2381/metrics | grep -e '^etcd_server_' -e '^process_'", "http", ["http://127.0.0.1:2381/metrics"],
     ["etcd_server_", "process_"]),
    ("curl http://{host_ip}:9962/v1/metrics", "http", ["http://{host_ip}:9962/v1/metrics"], []),
])
def test_command_parse(command, kind, targets, lines):
    r = C.parse(command)
    assert (r.kind, r.targets, r.lines) == (kind, targets, lines)


@pytest.mark.parametrize("command", [
    "", "rm -rf /", "cat /etc/shadow", "cat /proc/../etc/passwd", "cat /proc/self/environ", "cat /proc/1/root/etc/shadow",
    "cat /proc/*/environ", "cat /proc/kmsg", "cat /sys/kernel/debug/x", "cat /proc/meminfo; id", "cat /proc/meminfo | sh",
    "cat $(id)", "cat", "cat -n /proc/stat", "grep cpu /proc/stat", "grep '^c.*' /proc/stat", "grep '^ *' /proc/stat", "grep '^ *a*' /proc/stat", "sysctl -w vm.swappiness=1",
    "stat /etc/passwd", "stat -f etc", "stat -f /data/*", "getent passwd root", "getent hosts 'a b'", "nproc --all", "pep-agent run",
    "cat /proc/stat\nid", "cat '/proc/stat", "pep-agent pods", "pep-agent pods all", "curl", "curl -s http://10.0.0.1:2381/metrics",
    "curl -s https://127.0.0.1:2379/metrics", "curl -s http://127.0.0.1:2381/debug/pprof", "curl -s http://127.0.0.1:2381/../metrics",
    "curl -s http://127.0.0.1:99999/metrics", "curl -X POST http://127.0.0.1:2381/metrics", "curl -s http://127.0.0.1:2381/metrics | sh",
    "curl -s http://127.0.0.1:2381/metrics | grep -e '^a' | sh", "curl -s http://127.0.0.1:2381/metrics | grep -e '^a' /etc/passwd",
])
def test_command_rejects(command):
    with pytest.raises(C.CommandError):
        C.parse(command)


def test_instance_and_check_command():
    r = C.parse("cat /sys/class/net/*/statistics/rx_bytes")
    assert C.instance_name(r, "/sys/class/net/eth0/statistics/rx_bytes") == "eth0"
    assert C.instance_name(C.parse("stat -f /"), "/") == "/"
    assert C.instance_name(C.parse("cat /proc/stat"), "/proc/stat") == ""
    r = C.parse("cat /proc/meminfo")
    assert C.extract_command("cat /proc/meminfo", r, "MemFree:", 2, "") == \
        "cat /proc/meminfo | awk 'index($0,\"MemFree:\")==1{print $2; exit}'"
    assert C.extract_command("cat /proc/meminfo", r, "", 2, "", 1) == "cat /proc/meminfo | awk '{print $1, $2}'"
    assert C.extract_command("cat /proc/meminfo", r, "Mem", 0, "") == \
        "cat /proc/meminfo | awk 'index($0,\"Mem\")==1{n++} END{print n+0}'"
    assert C.extract_command("pep-agent tcp", C.parse("pep-agent tcp"), "time-wait ", 2, "") == "ss -Htan state time-wait | wc -l"
    cmd = "curl -s http://127.0.0.1:2381/metrics | grep -e '^a_bucket'"
    assert C.extract_command(cmd, C.parse(cmd), 'a_bucket{le="0.1"} ', 2, "") == cmd + """ | awk 'index($0,"a_bucket{le=\\"0.1\\"} ")==1{print $2; exit}'"""
    assert C.extract_command(cmd, C.parse(cmd), "up ", 2, "") is None
    assert C.extract_command("pep-agent self", C.parse("pep-agent self"), "x", 2, "") is None


# ── 계산식 ───────────────────────────────────────────────────────────────────

def test_formula():
    ev = lambda t, prev={"a": 10.0}, sec=60.0: F.evaluate(F.parse(t), {"a": 70.0}, prev, sec)  # noqa: E731
    assert ev("rate(a) * 2") == 2 and ev("delta(a)") == 60 and ev("-a + max(1, 100)") == 30
    for text, prev in (("rate(a)", None), ("a / 0", None), ("rate(a)", {"a": 99.0}), ("rate(b)", {"a": 1.0})):
        with pytest.raises(F.FormulaError):
            ev(text, prev)


@pytest.mark.parametrize("text", ["", "a.b", "__import__('os')", "a ** 9", "[1]", "rate(rate(a))", "rate", "max(a)", "a if a else 1", "True",
                                  "f(a)", "a <", "rate(a, 1)", "'x'"])
def test_formula_rejects(text):
    with pytest.raises(F.FormulaError):
        F.parse(text)


def test_catalog_is_valid_and_computes_every_metric():
    """기본 메트릭 전부가 실제 원문 모양에서 값을 낸다 — 이름이 어긋난 줄이 하나라도 있으면 실패한다."""
    reads = {s["key"]: C.parse(s["command"]) for s in K.SOURCES}
    first, second = report(100.0)["sources"], report(160.0, DISK_LATER, **LATER)["sources"]
    got, by_name = {}, {}
    for m in K.METRICS:
        assert m["area"] in K.AREAS
        assert not F.names(F.parse(m["formula"])) - {f["name"] for f in m["fields"]}, m["key"]
        rows = E.compute(m, reads[m["source_key"]], second, first, 60.0)
        assert rows[0]["error"] is None, (m["key"], rows[0]["error"])
        got[m["key"]] = rows[0]["value"]
        by_name[m["key"]] = {r["instance"]: r["value"] for r in rows}
    assert got["cpu_percent"] == pytest.approx(60) and got["cpu_user_rate"] == pytest.approx(0.1)
    assert got["physical_memory_used"] == 500 * 1024 and got["memory_used_percent"] == pytest.approx(60)
    assert got["swap_out_rate"] == 10 and got["oom_kills"] == 1 and got["process_count"] == 1234
    assert got["capacity_used_percent"] == pytest.approx(100 * 700 / 950) and got["inode_used_percent"] == 60
    assert got["clock_offset"] == 12.5 and got["conntrack_used_percent"] == 90 and got["fd_open"] == 3000
    # sda: 60초 동안 읽기 300(0.6초·1.2MiB) + 쓰기 300(3초·1.2MiB), 바쁜 시간 30초
    assert by_name["utilization"] == {"sda": 50, "nvme0n1": 0} and by_name["await_time"] == {"sda": 6, "nvme0n1": 0}
    assert got["await_read_time"] == 2 and got["await_write_time"] == 10 and got["average_queue_length"] == 1
    assert got["average_request_size"] == 4096 and got["read_bytes_rate"] == 20480 and got["write_ios_rate"] == 5
    assert by_name["bytes_receive_rate"] == {"eth0": 1000, "bond0": 0} and by_name["errs_receive_rate"] == {"eth0": 0, "bond0": 2}
    assert by_name["speed"] == {"eth0": 25000} and by_name["bond_links_down"] == {"bond0": 1}
    assert got["health_good_rate"] == 90 and got["health_unknown_rate"] == 2 and got["events_important_rate"] == 2 and got["alerts_rate"] == 2
    assert got["tcp_connection_count_time_wait"] == 30 and got["tcp_retransmit_percent"] == pytest.approx(3)
    assert by_name["pod_unready_minutes"] == {"a/loop": 20, "b/pull": 3} and by_name["container_memory_limit_percent"] == {"a/ok/app": 50}
    assert by_name["pvc_used_percent"] == {"a/data": 90} and by_name["pvc_inode_used_percent"] == {"a/data": 10} and got["pods_oom_killed"] == 1
    assert got["etcd_up"] == 1 and got["etcd_leader_changes"] == 1 and got["etcd_proposals_behind"] == 10 and got["etcd_db_used_percent"] == 50
    # 100번 중 90번이 16ms 안, 모두 1초
    assert got["etcd_wal_fsync_slow_percent"] == 10 and got["etcd_wal_fsync_time"] == 10 and got["etcd_backend_commit_slow_percent"] == 0


def test_extract_errors():
    f = {"name": "v", "line": "a ", "word": 2, "sep": ""}
    for raw, message in (("b 1", "줄이 없습니다"), ("a", "줄이 없습니다"), ("a x", "숫자가 아닙니다"), ("a nan", "숫자가 아닙니다")):
        with pytest.raises(E.ExtractError, match=message):
            E.extract(raw, f)
    with pytest.raises(E.ExtractError, match="2번째 값이 없습니다"):
        E.extract("a ", f)


def test_per_line_and_count():
    read = C.parse("cat /proc/net/dev")
    raw = lambda text: {"net": {"rev": read.rev, "items": [{"target": "/proc/net/dev", "raw": text}]}}  # noqa: E731
    m = {"source_key": "net", "per_line": 1, "fields": [{"name": "v", "line": "", "word": 2, "sep": ""}], "formula": "delta(v)"}
    rows = E.compute(m, read, raw("Inter-| x\n eth0: 5\n eth1: 7\n\n"), raw(" eth1: 6\n eth0: 1\n"), 60.0)
    assert [(r["instance"], r["value"]) for r in rows] == [("Inter-|", None), ("eth0", 4), ("eth1", 1)]  # 줄 순서가 바뀌어도 이름으로 비교
    rows = E.compute({**m, "formula": "v"}, read, raw("".join(f"n{i} 1\n" for i in range(100))), None, None)
    assert len(rows) == E.LINES_MAX + 1 and "64줄까지만" in rows[-1]["error"]
    down = "MII Status: down\nSlave Interface: a\nMII Status: down\n"
    count = {"name": "n", "line": "MII Status: down", "word": 0, "sep": ""}
    assert E.extract(down, count) == 2 and E.extract("", count) == 0


# ── 실제 DB·API ──────────────────────────────────────────────────────────────

@pytest.fixture
def db():
    from app.database import Base, SessionLocal, engine

    try:
        engine.connect().close()
    except Exception:  # noqa: BLE001
        pytest.skip("PostgreSQL 이 필요합니다")

    Base.metadata.create_all(bind=engine)
    s = SessionLocal()
    from app.services.node_metrics import service as svc
    svc.seed(s)
    yield s
    s.rollback()
    from app.models.node_metric import NodeMetricDef, NodeMetricSource
    s.query(NodeMetricDef).delete()
    s.query(NodeMetricSource).delete()
    s.commit()
    s.close()


@pytest.fixture
def cluster(db):
    from app.models.cluster import Cluster

    c = Cluster(name=f"nm-{uuid.uuid4().hex[:8]}", api_endpoint="https://x:6443")
    db.add(c)
    db.commit()
    yield c
    db.delete(c)
    db.commit()


def values(db, cluster, node="w1"):
    from app.services.node_metrics import service as svc
    return {i["key"]: i["values"] for i in svc.node_detail(db, cluster.id, node)["items"]}


def test_ingest_rates_reboot_and_revision(db, cluster):
    from app.services.node_metrics import service as svc

    svc.ingest(db, svc.definitions(db), cluster.id, "w1", report(100.0))
    v = values(db, cluster)
    assert v["cpu_percent"][0]["value"] is None and "직전 보고" in v["cpu_percent"][0]["error"]
    assert v["conntrack_used_percent"][0]["level"] == "critical"
    assert [r["instance"] for r in v["capacity"]] == ["/", "/var/lib/kubelet"] and v["capacity"][1]["error"]

    svc.ingest(db, svc.definitions(db), cluster.id, "w1", report(160.0, **LATER))
    assert values(db, cluster)["cpu_percent"][0]["value"] == pytest.approx(60)
    # 3초 뒤 앞당긴 보고 — 직전 기준점을 옮기지 않는다
    svc.ingest(db, svc.definitions(db), cluster.id, "w1", report(163.0, **LATER))
    assert values(db, cluster)["oom_kills"][0]["value"] == 1
    # 재부팅 — 옛 누적값과 비교하지 않는다
    svc.ingest(db, svc.definitions(db), cluster.id, "w1", report(20.0))
    assert "직전 보고" in values(db, cluster)["cpu_percent"][0]["error"]
    # 옛 명령으로 읽은 원문은 쓰지 않는다
    stale = report(80.0)
    stale["sources"]["meminfo"]["rev"] = "old"
    svc.ingest(db, svc.definitions(db), cluster.id, "w1", stale)
    assert values(db, cluster)["swap_total"] == []

    table = svc.overview(db, cluster.id)
    assert [c["key"] for c in table["columns"]] == ["cpu_percent", "memory_used_percent", "capacity_used_percent"]
    points = svc.history(db, cluster.id, "w1", "capacity_used_percent", 60)["points"]
    assert len(points) == 5 and [v["instance"] for v in points[0]["values"]] == ["/"]


def test_report_reads_definitions_once_and_edits_apply_next(db, cluster):
    from sqlalchemy import event

    from app.database import SessionLocal
    from app.models.node_metric import NodeMetricDef
    from app.routers.node_param_watch import AgentReport, agent_report
    from app.services.node_metrics import service as svc

    seen: list[str] = []

    def record(conn, cursor, statement, *_):
        seen.extend(t for t in ("FROM node_metric_defs", "FROM node_metric_sources") if t in statement)

    def send(boot: float) -> dict:
        return agent_report(AgentReport(cluster=str(cluster.id), node="w1", metrics=report(boot)), db, None)

    event.listen(db.get_bind(), "before_cursor_execute", record)
    try:
        assert "kernel" in {s["key"] for s in send(100.0)["metric_sources"]}
    finally:
        event.remove(db.get_bind(), "before_cursor_execute", record)
    assert sorted(seen) == ["FROM node_metric_defs", "FROM node_metric_sources"]
    before = values(db, cluster)["conntrack_used_percent"][0]["value"]

    # 다른 파드·워커가 저장한 수정도 다음 보고에 쓴다
    with SessionLocal() as other:
        m = svc.metric_dict(other.get(NodeMetricDef, "conntrack_used_percent"))
        svc.save_metric(other, "conntrack_used_percent", {**m, "formula": f"({m['formula']}) * 2"}, "admin", create=False)
    send(160.0)
    assert values(db, cluster)["conntrack_used_percent"][0]["value"] == pytest.approx(before * 2)


def test_broken_report_does_not_raise(db, cluster):
    from app.services.node_metrics import service as svc

    assert svc.ingest(db, svc.definitions(db), cluster.id, "w9", {"boot_sec": None, "sources": {"x": 1, "meminfo": {"items": [3, {"raw": 5}]}}}) == SERVER_METRICS
    assert svc.ingest(db, svc.definitions(db), cluster.id, "w9", {"sources": "nope"}) == SERVER_METRICS
    assert "아직 없습니다" in values(db, cluster, "w9")["health_good_rate"][0]["error"]


def test_etcd_down_is_told_apart_from_nodes_without_etcd(db, cluster):
    from app.models.node_metric import NodeMetricState
    from app.services.node_metrics import service as svc

    down = "up 0\nerror Connection refused\n"
    send = lambda node, boot, text: svc.ingest(db, svc.definitions(db), cluster.id, node, report(boot, etcd=text))  # noqa: E731
    issues = lambda node: {i["key"]: i["level"] for i in db.query(NodeMetricState).filter_by(  # noqa: E731
        cluster_id=cluster.id, node=node).one().issues if i["key"].startswith("etcd_")}
    for boot in (100.0, 160.0, 220.0, 280.0):
        send("worker", boot, down)
    assert values(db, cluster, "worker")["etcd_up"] == [] and issues("worker") == {}
    assert svc.source_raw(db, cluster.id, "worker", "etcd")["waiting"].endswith("Connection refused")

    # 리더를 잃은 채로 멈췄다 — 리더 문제를 「복구」로 닫지 않고 응답 없음을 더한다. 재부팅해도 기억한다
    for boot in (100.0, 160.0, 220.0, 280.0):
        send("cp", boot, etcd_text(**{"etcd_server_has_leader": 0}))
    assert issues("cp") == {"etcd_has_leader": "critical"}
    for boot in (20.0, 80.0, 140.0, 200.0):
        send("cp", boot, down)
    assert issues("cp") == {"etcd_has_leader": "critical", "etcd_up": "critical"}
    v = values(db, cluster, "cp")
    assert v["etcd_up"][0] == {"instance": "", "value": 0, "error": None, "level": "critical"} and "Connection refused" in v["etcd_db_size"][0]["error"]
    for boot in (260.0, 320.0, 380.0, 440.0):
        send("cp", boot, etcd_text())
    assert issues("cp") == {}


def test_unreadable_pods_keep_the_last_verdict(db, cluster):
    from app.models.node_metric import NodeMetricState
    from app.services.node_metrics import service as svc

    def send(boot, item):
        rep = report(boot)
        rep["sources"]["pods_unready"]["items"] = [{"target": "unready", **item}]
        svc.ingest(db, svc.definitions(db), cluster.id, "w1", rep)
        return {(i["key"], i["instance"]) for i in db.query(NodeMetricState).filter_by(cluster_id=cluster.id).one().issues}

    key = ("pod_unready_minutes", "a/loop")
    for boot in (100.0, 160.0, 220.0, 280.0):
        found = send(boot, {"raw": "a/loop 20.0 CrashLoopBackOff\n"})
    assert key in found
    for boot in (340.0, 400.0, 460.0, 520.0):
        found = send(boot, {"error": "API 서버 에 연결할 수 없습니다"})
    assert key in found
    for boot in (580.0, 640.0, 700.0, 760.0):
        found = send(boot, {"raw": ""})
    assert key not in found


def test_old_agent_is_not_asked_and_screen_says_why(db, cluster):
    from app.models.node_param_watch import NodeParamAgent
    from app.services.node_metrics import service as svc

    new = {s["key"] for s in svc.agent_sources(svc.definitions(db), "2.3.0")}
    assert new - {s["key"] for s in svc.agent_sources(svc.definitions(db), "2.2.1")} == {k for k in new if k.startswith("pods") or k == "etcd"}
    agent = NodeParamAgent(cluster_id=cluster.id, node="w1", agent_version="2.2.1")
    db.add(agent)
    rep = report(100.0)
    rep["sources"] = {k: v for k, v in rep["sources"].items() if not k.startswith("pods") and k != "etcd"}
    svc.ingest(db, svc.definitions(db), cluster.id, "w1", rep)
    assert "2.3.0 이상" in svc.node_detail(db, cluster.id, "w1")["notice"]
    assert "2.3.0 이상" in svc.source_raw(db, cluster.id, "w1", "pods")["waiting"]
    agent.agent_version = "2.3.0"
    db.commit()
    assert svc.node_detail(db, cluster.id, "w1")["notice"] is None
    assert svc.source_raw(db, cluster.id, "w1", "pods")["waiting"] == "다음 보고부터 읽습니다"


def test_new_metric_reaches_agent_and_can_be_tested(db, cluster):
    from app.services.node_metrics import service as svc

    svc.save_source(db, "tcp", {"name": "TCP", "command": "grep -e '^TCP: ' /proc/net/sockstat", "description": ""}, "admin", create=True)
    m = {"name": "TCP 사용", "area": "custom", "source_key": "tcp", "per_line": None, "fields": [{"name": "inuse", "line": "TCP: ", "word": 3, "sep": ""}],
         "formula": "inuse", "unit": "개", "direction": "gte", "warn": 5.0, "crit": None, "alert": True, "in_table": True, "enabled": True, "description": ""}
    # 메트릭을 만들기 전에도 읽는다 — 원문을 보고 값을 고른다
    assert "tcp" in {s["key"] for s in svc.agent_sources(svc.definitions(db), "2.3.0")}
    svc.save_metric(db, "tcp_inuse", m, "admin", create=True)
    sent = next(s for s in svc.agent_sources(svc.definitions(db), "2.3.0") if s["key"] == "tcp")
    assert sent["targets"] == ["/proc/net/sockstat"] and sent["lines"] == ["TCP: "]

    rep = report(100.0)
    svc.ingest(db, svc.definitions(db), cluster.id, "w1", rep)
    assert svc.process(db, cluster.id, "w1", m)["waiting"] == "다음 보고부터 읽습니다"
    rep["sources"]["tcp"] = {"rev": sent["rev"], "items": [{"target": "/proc/net/sockstat", "raw": "TCP: inuse 7 orphan 0\n"}]}
    svc.ingest(db, svc.definitions(db), cluster.id, "w1", rep)
    p = svc.process(db, cluster.id, "w1", {**m, "formula": "inuse * 2"})  # 저장하지 않고 시험
    assert svc.source_raw(db, cluster.id, "w1", "tcp")["items"][0]["raw"].startswith("TCP: inuse 7")
    assert p["waiting"] is None and p["results"][0]["value"] == 14 and p["results"][0]["level"] == "warning"
    assert p["results"][0]["fields"] == [{"name": "inuse", "value": 7, "previous": None}]
    assert p["checks"][0]["command"].startswith("grep -e '^TCP: ' /proc/net/sockstat | awk")
    assert values(db, cluster)["tcp_inuse"][0]["value"] == 7

    with pytest.raises(ValueError, match="쓰는 메트릭"):
        svc.delete_source(db, "tcp")
    svc.delete_metric(db, "tcp_inuse")
    svc.delete_source(db, "tcp")
    with pytest.raises(ValueError, match="기본 메트릭"):
        svc.delete_metric(db, "cpu_percent")
    with pytest.raises(ValueError, match="꺼내지 않았습니다"):
        svc.save_metric(db, "bad", {**m, "source_key": "meminfo", "formula": "other"}, "admin", create=True)
    with pytest.raises(ValueError, match="줄마다"):
        svc.save_metric(db, "bad", {**m, "source_key": "meminfo", "per_line": 1}, "admin", create=True)
    with pytest.raises(ValueError, match="느슨"):
        svc.save_metric(db, "bad", {**m, "source_key": "meminfo", "warn": 9.0, "crit": 5.0}, "admin", create=True)


def test_edit_marks_changed_and_reset_restores(db):
    from app.models.node_metric import NodeMetricDef
    from app.services.node_metrics import service as svc

    before = svc.metric_dict(db.get(NodeMetricDef, "cpu_percent"))
    assert before["changed"] is False
    assert svc.metric_dict(svc.save_metric(db, "cpu_percent", {**before, "warn": 70.0}, "admin", create=False))["changed"] is True
    svc.seed(db)  # 재기동해도 고친 값은 그대로다
    assert db.get(NodeMetricDef, "cpu_percent").warn == 70
    svc.reset(db, "metric", "cpu_percent", "admin")
    assert svc.metric_dict(db.get(NodeMetricDef, "cpu_percent"))["changed"] is False


def test_mounts_reach_manifest_and_only_admin_writes(db, cluster, monkeypatch):
    from fastapi.testclient import TestClient

    from app.auth.deps import get_current_user
    from app.config import settings
    from app.main import app
    from app.models.user import User

    monkeypatch.setattr(settings, "node_param_ingest_token", "tok")
    user = User(username="nm-viewer", role="operator", hashed_password="x")
    app.dependency_overrides[get_current_user] = lambda: user
    client = TestClient(app)
    base = "/api/v1/node-metrics"
    try:
        body = {"name": "파일시스템", "command": "stat -f / /var/lib/containerd"}
        assert client.put(f"{base}/sources/filesystem", json=body).status_code == 403
        assert client.get(f"{base}/definitions").status_code == 200
        user.role = "admin"
        assert client.put(f"{base}/sources/filesystem", json={**body, "command": "cat /etc/passwd"}).status_code == 422
        r = client.put(f"{base}/sources/filesystem", json=body)
        assert r.status_code == 200 and r.json()["changed"] is True
        yaml_text = client.get(f"/api/v1/node-params/clusters/{cluster.id}/manifest").json()["yaml"]
        assert '"/host/var/lib/containerd"' in yaml_text and "nodes/stats" in yaml_text

        # 보고 응답이 읽기 목록과 서버 시각을 준다 → 다음 보고의 원문이 값이 된다
        send = lambda **kw: client.post("/api/v1/node-params/agent/report", headers={"Authorization": "Bearer tok"},  # noqa: E731
                                        json={"cluster": str(cluster.id), "node": "w1", "agent_version": "2.3.0", **kw})
        out = send().json()
        assert out["server_received"] <= out["server_sent"]
        assert {s["key"] for s in out["metric_sources"]} == {s["key"] for s in K.SOURCES} - {"health"}
        assert send(metrics=report(100.0)).json()["metrics"] > 40
        rows = client.get(f"{base}/clusters/{cluster.id}/nodes").json()["nodes"]
        assert rows[0]["node"] == "w1" and {c["key"]: c["value"] for c in rows[0]["cells"]}["memory_used_percent"] == pytest.approx(60)
        got = client.get(f"{base}/clusters/{cluster.id}/nodes/w1/process", params={"metric": "load_5"}).json()
        assert got["command"] == "cat /proc/loadavg" and got["results"][0]["value"] == 1.25
        assert client.put(f"{base}/settings", json={"enabled": False, "interval_sec": 30}).json() == {
            "enabled": False, "history_hours": 6, "interval_sec": 30}
        assert send().json()["metric_sources"] == []
    finally:
        client.put(f"{base}/settings", json={"enabled": True, "interval_sec": 60})
        app.dependency_overrides.clear()
