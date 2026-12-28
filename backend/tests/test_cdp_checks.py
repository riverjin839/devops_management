"""CDP 호스트 검사 — 정의가 두 엔진에서 저장·실행되는지, 명령(실제 셸)과 판정, 고를 때만 도는지, 시드."""
import os
import subprocess

import pytest

from app.services import cdp_checks as CDP
from app.services.inspector import catalog as CAT
from app.services.inspector import evaluate as EV
from app.services.node_inspector import checks as C
from app.services.node_inspector import evaluate as E
from app.services.node_inspector import script as S
from app.services.node_inspector import seed as SEED
from app.services.node_inspector import ssh_parse as P

ITEMS = {i["key"]: i for i in CAT.cdp_items()}
CHECKS = {c["check_id"]: c for c in CDP.node_checks()}
OFF = {"cdp.cpu_cores_cml", "cdp.mem_gib_worker", "cdp.wildcard_dns"}
INSTALL_ONLY = {"cdp.varlib_free", "cdp.docker_free", "cdp.leftover", "cdp.iptables_clear", "cdp.ports_free"}


def rows():
    return [SEED._row_kwargs(s, 10) for s in SEED.DEFAULT_CHECKS]


def test_definitions_are_split_between_engines():
    assert len(CHECKS) == 21 and len(ITEMS) == 16
    assert set(CHECKS) - set(ITEMS) == INSTALL_ONLY
    assert {k for k, i in ITEMS.items() if not i["enabled"]} == {k for k, c in CHECKS.items() if not c["enabled"]} == OFF
    assert all(i["groups"] == ["cdp"] and "{" + "paths}" not in i["spec"]["command"] for i in ITEMS.values())


@pytest.mark.parametrize("cid", sorted(CHECKS))
def test_node_check_can_be_saved(cid):
    assert C.validate(SEED.default_spec(cid)) == {}


def test_cdp_runs_only_when_chosen():
    names = lambda *a: {c["check_id"] for c in C.select_for_run(rows(), *a) if c["group"] == "cdp"}  # noqa: E731
    for mode in C.MODES:
        assert names(mode) == set()
    assert names("prejoin", ["os", "disk"]) == set()
    assert names("prejoin", ["os", "cdp"]) == set(CHECKS) - OFF
    assert names("regular", ["cdp"]) == set()
    assert names("prejoin", None, ["cdp.java"]) == {"cdp.java"}
    others = [c for c in rows() if c["group"] != "cdp" and "prejoin" in c["modes"]]
    assert C.select_for_run(rows(), "prejoin") == others


# ── 명령(실제 셸) → 두 엔진의 판정이 같은가 ───────────────────────────────────

def run(cid, tmp_path, *, tools=None, replace=None):
    """PATH 앞에 가짜 명령을 두고 두 엔진의 명령을 돌려 판정한다."""
    for name, body in (tools or {}).items():
        f = tmp_path / name
        f.write_text(f"#!/bin/bash\n{body}\n")
        f.chmod(0o755)
    env = {**os.environ, "PATH": f"{tmp_path}:{os.environ['PATH']}"}

    def shell(cmd):
        for a, b in (replace or {}).items():
            assert a in cmd
            cmd = cmd.replace(a, str(b))
        return subprocess.run(["bash", "-c", cmd], env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                              text=True, timeout=10).stdout

    c = CHECKS[cid]
    out = shell(S.fill_placeholders(c["command"], S.placeholder_values(c, [])))
    ok, _ = E._compare(c["op"], c["expected"], P.parse(c["extract"], out, c["params"]))
    if cid in ITEMS:
        it = ITEMS[cid]
        r = EV.judge([{"name": "n", "raw": shell(it["spec"]["command"]), "rc": 0}], parse_kind=it["parse"],
                     parse_arg=it["parse_arg"], op=it["op"], expected=it["expected"], severity="fail")
        assert (r["status"] == "pass") is ok, r
    return ok


@pytest.mark.parametrize("os_id,version,kernel,ok", [
    ("rhel", "8.6", "4.18", False), ("rhel", "8.7", "4.18", True), ("rhel", "8.10", "4.18", True), ("rhel", "9.4", "5.14", True),
    ("rhel", "9.5", "5.14", False), ("ol", "8.9", "4.18.0-513.el8", True), ("ol", "8.10", "4.18.0-553.el8", False),
    ("ol", "9.3", "5.15.0-200.el9uek", False), ("rocky", "9.2", "5.14", False),
])
def test_os_release(tmp_path, os_id, version, kernel, ok):
    f = tmp_path / "os-release"
    f.write_text(f'ID="{os_id}"\nVERSION_ID="{version}"\n')
    assert run("cdp.os_release", tmp_path, tools={"uname": f"echo {kernel}"}, replace={"/etc/os-release": f}) is ok


def test_longhorn_parent_symlink(tmp_path):
    real = tmp_path / "real" / "longhorn"
    real.mkdir(parents=True)
    (tmp_path / "lib").symlink_to(tmp_path / "real")
    assert run("cdp.longhorn_link", tmp_path, replace={"/var/lib/longhorn": tmp_path / "lib" / "longhorn"}) is False
    assert run("cdp.longhorn_link", tmp_path, replace={"/var/lib/longhorn": real}) is True


def test_leftover_allows_empty_directory(tmp_path):
    d = tmp_path / "docker"
    d.mkdir()
    assert run("cdp.leftover", tmp_path, replace={"/docker": d}) is True
    (d / "overlay2").mkdir()
    assert run("cdp.leftover", tmp_path, replace={"/docker": d}) is False


ACCEPT = "echo '-P INPUT ACCEPT'; echo '-P FORWARD ACCEPT'; echo '-P OUTPUT ACCEPT'"


@pytest.mark.parametrize("cid,tools,ok", [
    ("cdp.cpu_cores", {"nproc": "echo 16"}, True),
    ("cdp.cpu_cores", {"nproc": "echo 8"}, False),
    ("cdp.docker_free", {"df": "echo head; echo 'fs 1 1 314572800 1% /docker'"}, True),
    ("cdp.docker_free", {"df": "echo head; echo 'fs 1 1 314572799 1% /docker'"}, False),
    ("cdp.docker_free", {"df": "echo 'df: /docker: No such file' >&2; exit 1"}, False),
    ("cdp.iptables_clear", {"iptables": ACCEPT}, True),
    ("cdp.iptables_clear", {"iptables": f"{ACCEPT}; echo '-A INPUT -j ACCEPT'"}, False),
    ("cdp.iptables_clear", {"iptables": "echo 'Permission denied' >&2; exit 4"}, False),
    ("cdp.nm_cloud_setup", {"systemctl": "echo disabled; echo disabled; exit 1"}, True),
    ("cdp.nm_cloud_setup", {"systemctl": "echo disabled; echo enabled"}, False),
    ("cdp.nm_cloud_setup", {"systemctl": "echo 'Failed to get unit file state' >&2; exit 1"}, True),
    ("cdp.nfs_utils", {"rpm": "echo nfs-utils"}, True),
    ("cdp.nfs_utils", {"rpm": "echo 'package nfs-utils is not installed'; exit 1"}, False),
    ("cdp.ports_free", {"ss": ":"}, True),
    ("cdp.ports_free", {"ss": "echo 'LISTEN 0 511 0.0.0.0:80 0.0.0.0:*'"}, False),
    ("cdp.ports_free", {"ss": "echo 'cannot open netlink' >&2; exit 1"}, False),
    ("cdp.docker_subnet", {"ip": "echo '172.17.0.0/16 dev docker0 proto kernel scope link'"}, True),
    ("cdp.docker_subnet", {"ip": "echo '172.17.4.0/24 via 10.0.0.1 dev eth0'"}, False),
    ("cdp.wildcard_dns", {"getent": '[ "$2" = pep-check.apps.ecs.example.com ] && echo "10.0.0.9 $2"'}, True),
    ("cdp.wildcard_dns", {"getent": "exit 2"}, False),
])
def test_command_verdicts(tmp_path, cid, tools, ok):
    assert run(cid, tmp_path, tools=tools) is ok


@pytest.mark.parametrize("cid,tool", [("cdp.gpu_driver", ("nvidia-smi", "echo 'GPU 0: NVIDIA A100'")),
                                      ("cdp.gpu_toolkit", ("nvidia-ctk", ":"))])
def test_gpu_checks_skip_nodes_without_gpu(tmp_path, cid, tool):
    dev = tmp_path / "pci" / "0000:01:00.0"
    dev.mkdir(parents=True)
    swap = {"/sys/bus/pci/devices": tmp_path / "pci"}
    (dev / "vendor").write_text("0x10de\n")
    (dev / "class").write_text("0x040300\n")   # NVIDIA 오디오 장치
    assert run(cid, tmp_path, replace=swap) is True
    (dev / "class").write_text("0x030200\n")
    assert run(cid, tmp_path, replace=swap) is False
    assert run(cid, tmp_path, tools=dict([tool]), replace=swap) is True


def test_domains_and_paths_come_from_params():
    c = {**CHECKS["cdp.wildcard_dns"], "params": {"domains": ["apps.a.io", "x; reboot"]}}
    assert "in apps.a.io 'x; reboot'; do" in S.fill_placeholders(c["command"], S.placeholder_values(c, []))
    assert "params" in C.validate({**SEED.default_spec("cdp.wildcard_dns"), "params": {"domains": "apps.a.io"}})


# ── 시드(실제 DB) ─────────────────────────────────────────────────────────────

@pytest.fixture
def db():
    from app.database import Base, SessionLocal, engine
    from app.main import _ensure_pgvector_extension

    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    s = SessionLocal()
    CAT.seed_defaults(s)
    try:
        yield s
    finally:
        s.rollback()
        s.close()


def test_seed_keeps_edits_and_deletions(db):
    from app.models.inspector import InspectorGroup, InspectorItem

    q = db.query(InspectorItem)
    assert db.query(InspectorGroup).filter_by(key="cdp").one().builtin
    edited, gone = q.filter_by(key="cdp.cpu_cores").one(), q.filter_by(key="cdp.java").one()
    snapshot = {c.name: getattr(gone, c.name) for c in InspectorItem.__table__.columns}
    edited.expected = "24"
    db.delete(gone)
    db.commit()
    try:
        assert CAT.seed_defaults(db) == 0
        assert q.filter_by(key="cdp.cpu_cores").one().expected == "24"
        assert q.filter_by(key="cdp.java").count() == 0
    finally:
        q.filter_by(key="cdp.cpu_cores").one().expected = "16"
        db.add(InspectorItem(**snapshot))
        db.commit()
