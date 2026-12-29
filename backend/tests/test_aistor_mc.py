"""AIStor mc 실행기 — 허용 동작만·옵션 주입 거부·키는 env 로만·fail-safe, 어시스턴트 도구 aistor_mc, 시드 기능."""
import asyncio
import json
import os
import stat
import uuid
from types import SimpleNamespace as NS

import pytest

from app.services import aistor_mc as M
from app.services import command_trace
from app.services.assistant import executors, runner, skills, tools


def _run(coro):
    return asyncio.new_event_loop().run_until_complete(coro)


# ── 인자 만들기 ──────────────────────────────────────────────────────────

def test_build_args_only_whitelisted_actions():
    assert M.build_args("buckets") == ["--json", "--no-color", "ls", "pep"]
    assert M.build_args("du", "ml-data", "train/2026") == ["--json", "--no-color", "du", "--depth", "1", "pep/ml-data/train/2026"]
    assert M.build_args("info") == ["--json", "--no-color", "admin", "info", "pep"]
    assert M.build_args("versioning", "ml-data")[-3:] == ["version", "info", "pep/ml-data"]
    # 경로를 받지 않는 동작은 prefix 를 버린다
    assert M.build_args("quota", "ml-data", "x")[-1] == "pep/ml-data"
    for bad in ("rm", "mb", "cp", "admin user add", "", "rb"):
        with pytest.raises(M.McError):
            M.build_args(bad)


@pytest.mark.parametrize("bucket,prefix", [
    ("--recursive", None), ("ML_Data", None), ("a", None), ("ok-bucket", "-r"), ("ok-bucket", "../x"),
    ("ok-bucket", "a\nb"), ("../etc", None),
])
def test_build_args_rejects_option_injection_and_bad_names(bucket, prefix):
    with pytest.raises(M.McError):
        M.build_args("ls", bucket, prefix)


def test_bucket_required_for_object_actions():
    for action in ("ls", "stat", "versioning", "quota", "ilm"):
        with pytest.raises(M.McError, match="bucket"):
            M.build_args(action)


def test_host_env_encodes_keys_and_strips_userinfo():
    v = M.host_env("https://u:old@minio.aistor.svc:9000/", "AK/1", "s@c:r#t")
    assert v == "https://AK%2F1:s%40c%3Ar%23t@minio.aistor.svc:9000"
    with pytest.raises(M.McError):
        M.host_env("minio:9000", "a", "b")


# ── 실행 (가짜 mc) ───────────────────────────────────────────────────────

def _fake_mc(tmp_path, body: str) -> str:
    path = tmp_path / "mc"
    path.write_text("#!/bin/sh\n" + body)
    path.chmod(path.stat().st_mode | stat.S_IEXEC)
    return str(path)


def test_run_passes_keys_only_via_env_and_parses_json(tmp_path):
    mc = _fake_mc(tmp_path, 'echo "{\\"status\\":\\"success\\",\\"key\\":\\"ml-data/\\",\\"size\\":0,'
                            '\\"type\\":\\"folder\\",\\"argv\\":\\"$*\\",\\"host\\":\\"$MC_HOST_pep\\"}"\n')
    command_trace.install()
    sink: list = []
    token = command_trace._sink.set(sink.append)
    try:
        res = M.run(endpoint="https://minio:9000", access_key="AKXID", secret_key="SKSECRET", action="buckets",
                    mc_path=mc, tls_verify=False)
    finally:
        command_trace._sink.reset(token)
    assert res.status == "ok", res
    row = res.rows[0]
    assert row["argv"] == "--insecure --json --no-color ls pep"
    assert row["host"] == "https://***:***@minio:9000"          # 결과로 되울린 키도 가린다
    assert "SKSECRET" not in res.command and "AKXID" not in res.command
    assert sink and "ls pep" in sink[0] and "SKSECRET" not in "".join(sink)  # 관리자 명령 로그에 키 없음
    assert M.bucket_names(res.rows) == ["ml-data"]
    assert M.format_rows("buckets", res.rows)[0].startswith("ml-data/\tdir")


def test_run_reports_mc_error_and_missing_binary(tmp_path):
    mc = _fake_mc(tmp_path, 'echo \'{"status":"error","error":{"message":"Access Denied."}}\'\nexit 1\n')
    res = M.run(endpoint="https://minio", access_key="a", secret_key="b", action="info", mc_path=mc)
    assert res.status == "error" and "Access Denied" in res.error
    res = M.run(endpoint="https://minio", access_key="a", secret_key="b", action="info", mc_path="/nope/mc")
    assert res.status == "error" and "mc 를 찾을 수 없습니다" in res.error
    with pytest.raises(M.McError, match="secret key"):
        M.run(endpoint="https://minio", access_key="", secret_key="", action="info", mc_path=mc)


# ── 어시스턴트 도구 ──────────────────────────────────────────────────────

def test_tool_registered_read_only_with_args_doc():
    assert "aistor_mc" in tools.TOOL_NAMES
    assert next(t for t in tools.TOOLS if t.name == "aistor_mc").access == "read"
    assert "aistor_mc" in runner.TOOL_ARGS and "aistor_mc" in executors.ASYNC


class _Q:
    def __init__(self, row):
        self._row = row

    def filter(self, *a, **k):
        return self

    def first(self):
        return self._row


class _Ctx(executors.Ctx):
    def __init__(self, cluster, cred):
        self.db = NS(query=lambda *a: _Q(cred), rollback=lambda: None)
        self.user = NS(role="viewer", username="v")
        self.default_cluster_id = None
        self.default_namespace = None
        self._c = cluster

    def cluster(self, name_or_id):
        return self._c


def test_aistor_tool_uses_registered_instance(monkeypatch, tmp_path):
    c = NS(id=uuid.uuid4(), name="prod-a")
    inst = NS(id=uuid.uuid4(), name="aistor-main", endpoint_url="https://minio.aistor.svc", tls_verify=True,
              params={"mc_path": _fake_mc(tmp_path, 'echo \'{"status":"success","key":"logs/","size":2048,"type":"folder"}\'\n')})
    other = NS(id=uuid.uuid4(), name="aistor-dr")
    monkeypatch.setattr(executors, "_aistor_instance", lambda ctx, cluster, name: (inst, [inst, other]))
    ctx = _Ctx(c, NS(username="AK", secret="SK"))
    out = _run(executors.run_tool(ctx, "aistor_mc", {"cluster": "prod-a", "action": "buckets"}))
    assert out.status == "ok", out
    assert "logs/" in out.text and "aistor-dr" in out.text and out.summary == "버킷 목록 1건"
    assert out.command.endswith("ls pep") and "SK" not in out.command
    # 형식 오류는 mc 를 부르지 않고 사유로
    out = _run(executors.run_tool(ctx, "aistor_mc", {"cluster": "prod-a", "action": "rm", "bucket": "logs"}))
    assert out.status == "error" and "지원하지 않는 동작" in out.summary


@pytest.fixture
def db():
    import app.models  # noqa: F401
    from app.database import Base, SessionLocal, engine

    names = ["clusters", "common_service_instances", "common_service_credentials", "common_service_links"]
    need, stack = set(), [Base.metadata.tables[n] for n in names]
    while stack:
        t = stack.pop()
        if t.name not in need:
            need.add(t.name)
            stack.extend(fk.column.table for fk in t.foreign_keys)
    Base.metadata.create_all(bind=engine, tables=[Base.metadata.tables[n] for n in need])
    session = SessionLocal()
    yield session
    session.rollback()
    session.close()


def test_aistor_instance_resolution_host_or_linked(db):
    from app.models.cluster import Cluster
    from app.models.common_service import CommonServiceInstance, CommonServiceLink

    tag = uuid.uuid4().hex[:8]
    c = Cluster(name=f"aistor-{tag}", api_endpoint="https://k:6443")
    db.add(c)
    db.flush()
    ctx = NS(db=db)
    with pytest.raises(executors.ToolError, match="공통 서비스"):
        executors._aistor_instance(ctx, c, None)
    hosted = CommonServiceInstance(service_type="aistor", name=f"b-{tag}", host_kind="k8s", cluster_id=c.id)
    linked = CommonServiceInstance(service_type="aistor", name=f"a-{tag}", host_kind="external")
    other = CommonServiceInstance(service_type="nexus", name=f"n-{tag}", host_kind="k8s", cluster_id=c.id)
    db.add_all([hosted, linked, other])
    db.flush()
    db.add(CommonServiceLink(instance_id=linked.id, cluster_id=c.id))
    db.flush()
    first, rows = executors._aistor_instance(ctx, c, None)
    assert [r.name for r in rows] == [f"a-{tag}", f"b-{tag}"] and first.name == f"a-{tag}"
    assert executors._aistor_instance(ctx, c, f"b-{tag}")[0].id == hosted.id
    with pytest.raises(executors.ToolError, match="찾을 수 없습니다"):
        executors._aistor_instance(ctx, c, "zzz")


def test_seed_skill_valid():
    spec = next(s for s in skills.DEFAULT_SKILLS if s["slug"] == "aistor-buckets")
    assert set(spec["tools"]) <= tools.TOOL_NAMES
    assert not skills.WRITE_VERB_RE.search(spec["body"])


def test_common_service_collector(monkeypatch):
    from app.services.common_services import collectors as CO

    calls = []

    def fake_run(**kw):
        calls.append(kw["action"])
        if kw["action"] == "buckets":
            return M.McResult("ok", "buckets", "mc ls pep", [{"key": "b1/"}, {"key": "a1/"}])
        return M.McResult("ok", "info", "mc admin info pep", [{"info": {"mode": "online", "servers": [
            {"endpoint": "m-0:9000", "version": "2026-11-01", "state": "online", "drives": [{}, {}]}]}}])

    monkeypatch.setattr(M, "run", fake_run)
    ctx = CO.Ctx(inst=NS(endpoint_url="https://minio", tls_verify=True), params={"mc_path": "mc", "timeout_sec": 30},
                 creds={"app_api": {"username": "AK", "secret": "SK"}})
    CO.collect_aistor(ctx)
    assert calls == ["buckets", "info"]
    assert ctx.components["buckets"]["flat"] == {"a1": "true", "b1": "true"} or set(ctx.components["buckets"]["flat"]) == {"a1", "b1"}
    assert any("m-0:9000" in k for k in ctx.components["server"]["flat"])
    json.dumps(ctx.components)  # 저장 가능한 형태
    assert os.environ.get("MC_HOST_pep") is None
