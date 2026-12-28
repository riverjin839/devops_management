"""클러스터 콘솔 ▸ Ansible ▸ 모듈 실행(ad-hoc)·프리셋 설정.

- 모듈 1개짜리 플레이북 생성(인자가 YAML 구조를 깨지 못한다)
- 시작(202 + run_id, 인자 비밀값은 기록에 가림, 실제 인자는 스레드로만) · 같은 클러스터 중복 409 · 진행 조회 · 취소
- 설정: 기본값 · 프리셋 저장(id 중복 422) · 관리자 설정(조회 모듈 정리)
- 실제 ansible-core 로 호스트별 출력 캡처
"""
import json
import os
import sys
import uuid
from datetime import datetime, timedelta

import pytest
from pydantic import ValidationError

os.environ.setdefault(
    "DATABASE_URL",
    "postgresql://postgres:postgres@localhost:5432/k8s_monitor_test",
)

from fastapi import HTTPException  # noqa: E402

from app.database import Base, SessionLocal, engine  # noqa: E402
from app.main import _ensure_pgvector_extension, _run_migrations  # noqa: E402
from app.models import AnsibleAdhocRun, AppSetting, Cluster  # noqa: E402
from app.models.user import User  # noqa: E402
from app.routers import ansible_console as router  # noqa: E402
from app.schemas.ansible_console import (  # noqa: E402
    AdhocRunRequest, AnsibleConsoleSettingsUpdate, AnsiblePreset, AnsiblePresetsUpdate,
)
from app.services import ansible_adhoc, playbook_executor  # noqa: E402
from app.services.cluster_access import ClusterScope  # noqa: E402
from app.services.playbook_executor import PlaybookResult  # noqa: E402

OPEN = ClusterScope(frozenset())


@pytest.fixture(scope="module", autouse=True)
def _ensure_schema():
    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    _run_migrations()
    yield


@pytest.fixture
def db():
    session = SessionLocal()
    try:
        yield session
    finally:
        session.rollback()
        session.close()


@pytest.fixture
def cluster(db):
    c = Cluster(name=f"adhoc-{uuid.uuid4().hex[:8]}", api_endpoint="https://10.0.0.1:6443")
    db.add(c)
    db.commit()
    yield c
    db.rollback()
    db.query(AnsibleAdhocRun).filter(AnsibleAdhocRun.cluster_id == c.id).delete()
    db.delete(c)
    db.commit()


@pytest.fixture
def clean_settings(db):
    db.query(AppSetting).filter(AppSetting.key == ansible_adhoc.SETTINGS_KEY).delete()
    db.commit()
    yield
    db.query(AppSetting).filter(AppSetting.key == ansible_adhoc.SETTINGS_KEY).delete()
    db.commit()


@pytest.fixture
def admin():
    return User(id=uuid.uuid4(), username="admin-test", role="admin")


@pytest.fixture(autouse=True)
def _no_audit(monkeypatch):
    monkeypatch.setattr(router.audit_logger, "record", lambda *a, **k: None)


# ── 플레이북 생성 ─────────────────────────────────────────────────────────────


def test_task_playbook_keeps_args_inside_one_task():
    play = json.loads(ansible_adhoc.task_playbook("command", "echo 'a: b'\n- hosts: evil", True))[0]
    assert play["hosts"] == "all" and play["become"] is True and play["gather_facts"] is False
    assert play["tasks"] == [{"name": play["tasks"][0]["name"], "command": "echo 'a: b'\n- hosts: evil"}]
    assert json.loads(ansible_adhoc.task_playbook("ping", "", False))[0]["tasks"][0]["ping"] is None
    obj = json.loads(ansible_adhoc.task_playbook("copy", '{"dest": "/tmp/x", "content": "y"}', False))[0]
    assert obj["tasks"][0]["copy"] == {"dest": "/tmp/x", "content": "y"}


@pytest.mark.parametrize("module", ["-m shell", "a b", "ping;id", "", "ansible..builtin"])
def test_request_rejects_bad_module(module):
    with pytest.raises(ValidationError):
        AdhocRunRequest(module=module)


# ── 실행 ────────────────────────────────────────────────────────────────────


def test_start_masks_args_and_passes_real_args_to_thread(db, cluster, admin, monkeypatch):
    captured = {}
    monkeypatch.setattr(router.ansible_adhoc, "start_background_run", lambda run_id, creds: captured.update(run_id=run_id, creds=creds))
    res = router.start_adhoc_run(
        cluster.id,
        AdhocRunRequest(module="command", args="mysql --password=s3cret -e 'select 1'", limit="worker-*", ssh_password="pw"),
        request=None, db=db, actor=admin,
    )
    assert res.status == "running" and captured["run_id"] == res.run_id
    assert captured["creds"]["args"].endswith("--password=s3cret -e 'select 1'")
    assert captured["creds"]["ssh_password"] == "pw"
    run = db.query(AnsibleAdhocRun).filter(AnsibleAdhocRun.id == res.run_id).one()
    assert "s3cret" not in (run.args or "") and run.target == "worker-*"

    with pytest.raises(HTTPException) as exc:
        router.start_adhoc_run(cluster.id, AdhocRunRequest(module="ping"), request=None, db=db, actor=admin)
    assert exc.value.status_code == 409


def test_perform_uses_real_args_and_stores_outputs(db, cluster, monkeypatch):
    seen = {}

    def fake_run(**kw):
        seen.update(kw)
        kw["on_event"]("info", "TASK [command uptime]")
        return PlaybookResult(
            status="healthy", message="OK", duration_ms=5,
            stats={"hosts": {"n1": {"ok": 1}}, "outputs": [{"host": "n1", "rc": 0, "stdout": "up 3 days", "stderr": ""}]},
        )

    monkeypatch.setattr(ansible_adhoc, "run_playbook", fake_run)
    monkeypatch.setattr(ansible_adhoc, "cluster_node_hosts", lambda _c: ["10.0.0.5"])
    run = ansible_adhoc.begin_run(db, cluster, module="command", args="uptime", target=None, become=True,
                                  check_mode=False, user_id=None, username="ops")
    ansible_adhoc.perform_run(db, run, args="uptime", ssh_username="root", flush_interval=0)
    assert json.loads(seen["playbook_content"])[0]["tasks"][0]["command"] == "uptime"
    assert seen["capture_output"] is True and seen["inventory_hosts"] == ["10.0.0.5"]
    assert seen["extra_vars"] == {"ansible_user": "root", "ansible_become": True}
    prog = router.get_adhoc_run(run.id, since=0, db=db, scope=OPEN)
    assert prog.finished and prog.status == "healthy"
    assert prog.stats["outputs"][0]["stdout"] == "up 3 days"
    assert any(line[2] == "TASK [command uptime]" for line in prog.log_lines)
    assert [r.id for r in router.list_adhoc_runs(cluster.id, limit=10, db=db).data] == [run.id]

    with pytest.raises(HTTPException) as exc:
        router.get_adhoc_run(run.id, since=0, db=db, scope=ClusterScope(frozenset({cluster.id})))
    assert exc.value.status_code == 404


def test_cancel_sets_flag_and_stale_run_is_reaped(db, cluster, admin):
    run = ansible_adhoc.begin_run(db, cluster, module="ping", args="", target=None, become=False,
                                  check_mode=False, user_id=None, username=None)
    prog = router.cancel_adhoc_run(run.id, request=None, db=db, actor=admin, scope=OPEN)
    assert prog.cancel_requested and prog.cancelled_by == "admin-test" and prog.status == "running"

    run.started_at = datetime.utcnow() - timedelta(hours=3)
    db.commit()
    prog = router.get_adhoc_run(run.id, since=0, db=db, scope=OPEN)
    assert prog.finished and prog.status == "critical" and "중단" in prog.message
    assert ansible_adhoc.active_run(db, cluster.id) is None


# ── 설정 ────────────────────────────────────────────────────────────────────


def test_settings_defaults_presets_and_admin_fields(db, admin, clean_settings):
    s = router.get_settings(db=db, _user=admin)
    assert "ping" in s["read_modules"] and any(p["module"] == "systemd" for p in s["presets"])

    presets = [AnsiblePreset(id="df", name="디스크", module="ansible.builtin.command", args="df -h")]
    saved = router.update_presets(AnsiblePresetsUpdate(presets=presets), request=None, db=db, actor=admin)
    assert [p["id"] for p in saved["presets"]] == ["df"] and saved["read_modules"] == s["read_modules"]

    with pytest.raises(HTTPException) as exc:
        router.update_presets(AnsiblePresetsUpdate(presets=presets * 2), request=None, db=db, actor=admin)
    assert exc.value.status_code == 422

    saved = router.update_settings(
        AnsibleConsoleSettingsUpdate(read_modules=[" stat", "ping", "", "ping"], timeout_seconds=120),
        request=None, db=db, actor=admin,
    )
    assert saved["read_modules"] == ["ping", "stat"] and saved["timeout_seconds"] == 120
    assert [p["id"] for p in saved["presets"]] == ["df"]


# ── 실제 ansible-core 로 호스트별 출력 캡처 (ansible-playbook 이 없으면 건너뜀) ──────────


def _ansible_bin():
    import shutil
    venv_bin = os.path.dirname(sys.executable)
    return shutil.which("ansible-playbook", path=f"{venv_bin}:{os.environ.get('PATH', '')}"), venv_bin


@pytest.mark.skipif(_ansible_bin()[0] is None, reason="ansible-playbook 없음")
def test_real_ansible_captures_per_host_output(tmp_path, monkeypatch):
    _bin, venv_bin = _ansible_bin()
    orig = playbook_executor._run_streaming
    monkeypatch.setattr(
        playbook_executor, "_run_streaming",
        lambda cmd, env, t, on, sc: orig(
            cmd,
            {**env, "PATH": f"{venv_bin}:{env['PATH']}", "HOME": str(tmp_path),
             "ANSIBLE_REMOTE_TEMP": str(tmp_path / "remote-tmp")},
            t, on, sc,
        ),
    )
    inv = f"localhost ansible_connection=local ansible_python_interpreter={sys.executable}\n"
    r = playbook_executor.run_playbook(
        playbook_content=ansible_adhoc.task_playbook("command", "echo pep-out", False),
        inventory_content=inv, timeout=120, capture_output=True,
    )
    assert r.status == "warning"  # command 는 항상 changed
    assert r.stats["outputs"] == [{"host": "localhost", "rc": 0, "stdout": "pep-out", "stderr": ""}]

    r = playbook_executor.run_playbook(
        playbook_content=ansible_adhoc.task_playbook("ping", "", False), inventory_content=inv, timeout=120, capture_output=True,
    )
    assert r.status == "healthy" and '"ping": "pong"' in r.stats["outputs"][0]["stdout"]

    r = playbook_executor.run_playbook(
        playbook_content=ansible_adhoc.task_playbook("stat", "", False), inventory_content=inv, timeout=120, capture_output=True,
    )
    assert r.status == "critical"
    assert r.stats["outputs"][0]["stdout"] == "" and "path" in r.stats["outputs"][0]["stderr"]  # 모듈 오류 사유는 stderr

    r = playbook_executor.run_playbook(
        playbook_content=ansible_adhoc.task_playbook("ping", "", False), inventory_content=inv, timeout=120,
    )
    assert "outputs" not in r.stats  # 플레이북 실행은 출력을 모으지 않는다
