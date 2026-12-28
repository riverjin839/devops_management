"""DEVOPS AI ASSISTANT 기능 센터 — 검증·범위·권한·버전·시드·SKILL.md·컨텍스트 (실제 Postgres)."""
import os
import uuid
from types import SimpleNamespace as NS

import pytest
from fastapi import HTTPException

os.environ.setdefault("DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/k8s_monitor_test")

from app.database import Base, SessionLocal, engine  # noqa: E402
from app.main import _ensure_pgvector_extension  # noqa: E402
from app.models.app_setting import AppSetting  # noqa: E402
from app.models.assistant import AssistantProject, AssistantSkill, AssistantSkillVersion  # noqa: E402
from app.routers import assistant as r  # noqa: E402
from app.services.assistant import context as ctx  # noqa: E402
from app.services.assistant import skills as svc  # noqa: E402
from app.services.assistant import tools as tools_mod  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _schema():
    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    yield


@pytest.fixture
def db():
    s = SessionLocal()
    s.query(AssistantSkillVersion).delete()
    s.query(AssistantSkill).delete()
    s.query(AssistantProject).delete()
    s.query(AppSetting).filter(AppSetting.key == svc.SEED_STATE_KEY).delete()
    s.commit()
    try:
        yield s
    finally:
        s.rollback()
        s.close()


def _user(name="alice", role="viewer"):
    return NS(id=str(uuid.uuid4()), username=name, role=role)


def _body(**kw):
    base = dict(slug="node-check", label="노드 점검", description="노드 NotReady 원인을 이벤트로 찾을 때 쓴다.",
                category="장애 분석", scope="me", effort="medium", body="# 노드\n\n대상: {{cluster}}\n1. 이벤트를 본다.",
                tools=["k8s_list", "k8s_describe"])
    base.update(kw)
    return r.SkillIn(**base)


def test_registry_is_read_only():
    assert all(t["access"] == "read" for t in tools_mod.list_tools())
    with pytest.raises(RuntimeError):
        tools_mod._assert_read_only((tools_mod.ToolSpec("k8s_delete", "K8S", "x", "x", access="write"),))


def test_validate_rules():
    errs = svc.validate(svc.normalize(_body(slug="X", description="짧음", tools=[]).model_dump()))
    assert any("호출 형식" in e for e in errs) and any("설명" in e for e in errs) and any("도구" in e for e in errs)
    errs = svc.validate(svc.normalize(_body(body="kubectl rollout restart 하고 delete pod 해라").model_dump()))
    assert any("쓰기 동사" in e for e in errs)
    errs = svc.validate(svc.normalize(_body(tools=["k8s_list", "k8s_apply"]).model_dump()))
    assert any("없는 도구" in e for e in errs)
    assert svc.validate(svc.normalize(_body().model_dump())) == []


def test_create_update_version_and_conflict(db):
    alice = _user()
    out = r.create_skill(_body(), db=db, user=alice)
    assert out["version"] == 1 and out["owner"] == "alice" and out["can_edit"]
    out2 = r.update_skill(out["id"], _body(label="노드 점검2", base_version=1), db=db, user=alice)
    assert out2["version"] == 2
    vers = r.list_versions(out["id"], db=db, user=alice)["data"]
    assert [v["version"] for v in vers] == [2, 1] and vers[1]["snapshot"]["label"] == "노드 점검"
    with pytest.raises(HTTPException) as e:
        r.update_skill(out["id"], _body(base_version=1), db=db, user=alice)
    assert e.value.status_code == 409


def test_scope_visibility_and_permissions(db):
    alice, bob, admin = _user("alice"), _user("bob"), _user("root", "admin")
    mine = r.create_skill(_body(), db=db, user=alice)
    with pytest.raises(HTTPException) as e:
        r.get_skill(mine["id"], db=db, user=bob)
    assert e.value.status_code == 404
    with pytest.raises(HTTPException) as e:
        r.create_skill(_body(slug="global-one", scope="all"), db=db, user=alice)
    assert e.value.status_code == 403
    g = r.create_skill(_body(slug="global-one", scope="all"), db=db, user=admin)
    assert r.get_skill(g["id"], db=db, user=bob)["can_edit"] is False
    with pytest.raises(HTTPException) as e:
        r.toggle_skill(g["id"], r.SkillToggle(enabled=False), db=db, user=bob)
    assert e.value.status_code == 403
    # bob 이 보이는 전체 기능과 같은 호출을 쓰면 중복
    with pytest.raises(HTTPException) as e:
        r.create_skill(_body(slug="global-one"), db=db, user=bob)
    assert e.value.status_code == 409


def test_copy_makes_personal_unique_slug(db):
    admin, bob = _user("root", "admin"), _user("bob")
    g = r.create_skill(_body(slug="pod-x", scope="all"), db=db, user=admin)
    c1 = r.copy_skill(g["id"], db=db, user=bob)
    c2 = r.copy_skill(g["id"], db=db, user=bob)
    assert (c1["slug"], c2["slug"], c1["scope"], c1["owner"]) == ("pod-x-2", "pod-x-3", "me", "bob")


def test_seed_once_and_deleted_seed_not_revived(db):
    assert svc.seed_default_skills(db) == len(svc.DEFAULT_SKILLS)
    assert svc.seed_default_skills(db) == 0
    for spec in svc.DEFAULT_SKILLS:  # 시드 자체도 저장 규칙을 통과해야 한다
        assert svc.validate(svc.normalize({**spec, "scope": "all", "refs": []})) == [], spec["slug"]
    row = db.query(AssistantSkill).filter(AssistantSkill.slug == "pod-triage").one()
    db.delete(row)
    db.commit()
    assert svc.seed_default_skills(db) == 0
    assert db.query(AssistantSkill).filter(AssistantSkill.slug == "pod-triage").count() == 0


def test_skill_md_roundtrip():
    d = svc.normalize(_body(output_template="## 결론", examples="노드 왜 죽었어\n").model_dump())
    md = svc.render_skill_md(d)
    back = svc.parse_skill_md(md.replace("allowed-tools: [k8s_list, k8s_describe]", "allowed-tools: [k8s_list, k8s_describe, bash]"))
    assert back["slug"] == "node-check" and back["tools"] == ["k8s_list", "k8s_describe"]
    assert back["dropped_tools"] == ["bash"] and back["output_template"] == "## 결론" and back["examples"] == "노드 왜 죽었어"
    assert back["body"].startswith("# 노드")


def test_context_block_uses_project_and_skill(db):
    alice = _user()
    p = r.create_project(r.ProjectIn(name="AI 서빙", instructions="답은 한국어.", namespace="ai-serving"), db=db, user=alice)
    r.create_skill(_body(), db=db, user=alice)
    block, chosen = ctx.build(db, alice, skill_slug="node-check", project_id=p["id"], scope={"cluster_name": "gpu-prod"})
    assert chosen is not None and chosen.slug == "node-check"
    assert ctx.READ_ONLY_RULE in block and "답은 한국어." in block
    assert "대상: gpu-prod" in block and "/node-check" in block
    # 남의 비공개 프로젝트는 404
    with pytest.raises(HTTPException):
        ctx.build(db, _user("bob"), skill_slug=None, project_id=p["id"])


def test_project_delete_detaches_project_skills(db):
    op = _user("opa", "operator")
    p = r.create_project(r.ProjectIn(name="P"), db=db, user=op)
    s = r.create_skill(_body(slug="proj-skill", scope="project", project_id=p["id"]), db=db, user=op)
    assert s["scope"] == "project"
    r.delete_project(p["id"], db=db, user=op, keep_conversations=True)
    assert db.query(AssistantSkill).filter(AssistantSkill.slug == "proj-skill").count() == 0
