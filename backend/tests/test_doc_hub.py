"""문서 허브(D-289~D-294) 회귀 테스트 — 실제 DB."""
import os

import pytest

os.environ["DATABASE_URL"] = os.environ.get(
    "DATABASE_URL",
    "postgresql://postgres:postgres@localhost:5432/k8s_monitor_test",
)

from app.database import SessionLocal, Base, engine  # noqa: E402
from app.main import _ensure_pgvector_extension, _run_migrations  # noqa: E402
from app.models.app_setting import AppSetting  # noqa: E402
from app.routers import doc_hub  # noqa: E402
from app.schemas.doc_hub import DocHubSettings  # noqa: E402


@pytest.fixture(scope="module")
def _schema():
    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    _run_migrations()


@pytest.fixture
def db(_schema):
    session = SessionLocal()
    yield session
    session.close()


def test_settings_default_and_save(db):
    db.query(AppSetting).filter(AppSetting.key == doc_hub.SETTINGS_KEY).delete()
    db.commit()
    assert doc_hub.get_settings(db, None).drawio_url == ""
    doc_hub.put_settings(DocHubSettings(drawio_url="https://drawio.local", notify_on_approve=False), db, None)
    got = doc_hub.get_settings(db, None)
    assert got.drawio_url == "https://drawio.local" and got.notify_on_approve is False


def test_settings_broken_value_falls_back(db):
    row = db.query(AppSetting).filter(AppSetting.key == doc_hub.SETTINGS_KEY).first()
    row.value = {"notify_channel_id": "not-a-uuid"}
    db.commit()
    assert doc_hub.load_settings(db) == DocHubSettings()


# ── 템플릿·버전·댓글·작업·제안·묶음 ────────────────────────────────────────────
import asyncio  # noqa: E402
import io  # noqa: E402
import uuid  # noqa: E402
import zipfile  # noqa: E402
from datetime import datetime  # noqa: E402
from types import SimpleNamespace as NS  # noqa: E402

from fastapi import HTTPException  # noqa: E402

from app.models.doc_hub import DocProposal, DocTemplate  # noqa: E402
from app.models.work_guide import WorkGuide  # noqa: E402
from app.models.work_item import WorkItem  # noqa: E402
from app.routers import work_guide as guide_router  # noqa: E402
from app.schemas.doc_hub import (  # noqa: E402
    DocTemplateIn, GuideCommentIn, ProposalApproveIn, ProposalIn, WorkToGuideIn,
)
from app.schemas.work_guide import WorkGuideCreate, WorkGuideUpdate  # noqa: E402
from app.services import doc_hub as svc  # noqa: E402
from app.services.tenant_scope import TenantScope  # noqa: E402


def _scope(name, admin=False):
    return TenantScope(is_admin=admin, tenant_ids=frozenset(), username=name)


@pytest.fixture
def tag(db):
    t = uuid.uuid4().hex[:8]
    yield t
    db.query(DocProposal).filter(DocProposal.title.like(f"% {t}")).delete(synchronize_session=False)
    db.query(WorkGuide).filter(WorkGuide.title.like(f"%{t}%")).delete(synchronize_session=False)
    db.query(WorkItem).filter(WorkItem.title.like(f"% {t}")).delete(synchronize_session=False)
    db.query(DocTemplate).filter(DocTemplate.name.like(f"% {t}")).delete(synchronize_session=False)
    db.commit()


def test_template_crud_and_use_count(db, tag):
    user = NS(username="ops")
    t = doc_hub.create_template(DocTemplateIn(name=f"점검 {tag}", html="<p>x</p>", doc_type="sop"), db, user)
    doc_hub.use_template(t.id, db, user)
    doc_hub.use_template(t.id, db, user)
    t = doc_hub.update_template(t.id, DocTemplateIn(name=f"점검2 {tag}", html="<p>y</p>"), db, NS(username="b"))
    assert (t.use_count, t.html, t.updated_by) == (2, "<p>y</p>", "b")
    doc_hub.delete_template(t.id, db, user)
    with pytest.raises(HTTPException):
        doc_hub.update_template(t.id, DocTemplateIn(name="z"), db, user)


def test_versions_snapshot_and_restore(db, tag):
    me = _scope("writer")
    g = guide_router.create_guide(WorkGuideCreate(title=f"문서 {tag}", content="<p>v1</p>"), db, me)
    guide_router.update_guide(g.id, WorkGuideUpdate(content="<p>v2</p>"), db, me)
    guide_router.update_guide(g.id, WorkGuideUpdate(status="active"), db, me)  # 본문 그대로 — 스냅샷 없음
    rows = doc_hub.list_versions(g.id, db, me)
    assert [r.version for r in rows] == [1]
    assert doc_hub.get_version(g.id, rows[0].id, db, me).content == "<p>v1</p>"
    doc_hub.restore_version(g.id, rows[0].id, db, me, None)
    assert guide_router.get_guide(g.id, db, me).content == "<p>v1</p>"
    assert len(doc_hub.list_versions(g.id, db, me)) == 2   # 되돌리기 직전 상태도 남는다


def test_comments_only_author_deletes(db, tag):
    me, other = _scope("c-me"), _scope("c-other")
    g = guide_router.create_guide(WorkGuideCreate(title=f"댓글 {tag}"), db, me)
    c = doc_hub.add_comment(g.id, GuideCommentIn(body=" 확인했습니다 "), db, me)
    assert c.body == "확인했습니다" and c.author == "c-me"
    with pytest.raises(HTTPException) as e:
        doc_hub.delete_comment(c.id, db, other)
    assert e.value.status_code == 403
    doc_hub.delete_comment(c.id, db, me)
    assert doc_hub.list_comments(g.id, db, me) == []


def test_private_doc_hidden_from_hub_endpoints(db, tag):
    owner, other = _scope("p-owner"), _scope("p-other")
    g = guide_router.create_guide(WorkGuideCreate(title=f"비공개 {tag}", visibility="private"), db, owner)
    for call in (lambda: doc_hub.list_versions(g.id, db, other), lambda: doc_hub.list_comments(g.id, db, other)):
        with pytest.raises(HTTPException) as e:
            call()
        assert e.value.status_code == 404


def test_work_item_to_guide_once(db, tag):
    me = _scope("w-me")
    item = WorkItem(type="issue", title=f"etcd 지연 {tag}", assignee="kim", primary_assignee="kim",
                    category="장애", content="apiserver 지연", resolution="defrag", service="k8s",
                    started_at=datetime.utcnow())
    db.add(item)
    db.commit()
    first = doc_hub.work_to_guide(item.id, WorkToGuideIn(), db, me)
    again = doc_hub.work_to_guide(item.id, WorkToGuideIn(), db, me)
    assert first["created"] and not again["created"] and first["id"] == again["id"]
    g = db.query(WorkGuide).filter(WorkGuide.id == first["id"]).one()
    assert (g.doc_type, g.service_key) == ("incident", "k8s")
    assert "<h2>조치</h2>" in g.content and "defrag" in g.content
    rows = doc_hub.list_work("issue", "k8s", 30, db, me)
    assert any(r.id == item.id and str(r.guide_id) == first["id"] for r in rows)


def test_proposal_fail_safe_and_approve(db, tag, monkeypatch):
    me = _scope("ai-me")
    src = guide_router.create_guide(WorkGuideCreate(title=f"원본 {tag}", content="<p>절차 A</p>"), db, me)

    async def boom(*a, **k):
        raise RuntimeError("ollama down")
    from app.services.llm import llm_service
    monkeypatch.setattr(llm_service, "chat_for_purpose", boom)
    failed = asyncio.run(doc_hub.create_proposal(ProposalIn(kind="sop", title=f"SOP {tag}", source_ids=[src.id]),
                                                 db, me, None))
    assert failed.status == "failed" and "ollama down" in failed.error

    async def ok(*a, **k):
        return NS(status="ok", text="## 절차\n- A 실행", error=None)
    monkeypatch.setattr(llm_service, "chat_for_purpose", ok)
    p = asyncio.run(doc_hub.create_proposal(ProposalIn(kind="sop", title=f"SOP {tag}", source_ids=[src.id]),
                                            db, me, None))
    assert p.status == "pending" and "<h2>절차</h2>" in p.content
    done = doc_hub.approve_proposal(p.id, ProposalApproveIn(service_key="k8s"), db, me, None)
    assert done.status == "approved" and done.guide_id
    with pytest.raises(HTTPException) as e:
        doc_hub.approve_proposal(p.id, ProposalApproveIn(), db, me, None)
    assert e.value.status_code == 409


def test_export_import_keeps_hierarchy(db, tag):
    me = _scope("zip-me")
    root = guide_router.create_guide(WorkGuideCreate(title=f"루트 {tag}", content="<p>r</p>", doc_type="design"),
                                     db, me)
    guide_router.create_guide(WorkGuideCreate(title=f"자식 {tag}", content="<p>c</p>", parent_id=root.id), db, me)
    data = svc.export_zip(db, me, root.id)
    names = zipfile.ZipFile(io.BytesIO(data)).namelist()
    assert f"루트 {tag}.html" in names and f"루트 {tag}/자식 {tag}.html" in names

    # 다시 가져오면 같은 위계로 생긴다 (manifest 의 유형도 유지)
    holder = guide_router.create_guide(WorkGuideCreate(title=f"가져옴 {tag}"), db, me)
    assert svc.import_zip(db, me, data, holder.id) == {"created": 2}
    new_root = db.query(WorkGuide).filter(WorkGuide.parent_id == holder.id).one()
    assert new_root.doc_type == "design"
    child = db.query(WorkGuide).filter(WorkGuide.parent_id == new_root.id).one()
    assert child.title == f"자식 {tag}" and child.content == "<p>c</p>"


def test_import_markdown_folders(db, tag):
    me = _scope("md-me")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr(f"운영 {tag}/절차.md", "# 재기동 절차\n\n1. drain\n2. reboot\n\n```\nkubectl get no\n```\n")
    holder = guide_router.create_guide(WorkGuideCreate(title=f"md {tag}"), db, me)
    assert svc.import_zip(db, me, buf.getvalue(), holder.id) == {"created": 2}   # 폴더 → 빈 상위 문서
    folder = db.query(WorkGuide).filter(WorkGuide.parent_id == holder.id).one()
    page = db.query(WorkGuide).filter(WorkGuide.parent_id == folder.id).one()
    assert page.title == "재기동 절차"
    assert "<ol>" in page.content and "<pre><code>kubectl get no</code></pre>" in page.content
    with pytest.raises(ValueError):
        svc.import_zip(db, me, b"not zip", None)


def test_proposal_hidden_when_source_private(db, tag):
    owner, other = _scope("pv-owner"), _scope("pv-other")
    src = guide_router.create_guide(WorkGuideCreate(title=f"비밀 원본 {tag}", content="<p>secret</p>",
                                                    visibility="private"), db, owner)
    p = DocProposal(kind="summary", title=f"요약 {tag}", content="<p>secret</p>", source_ids=[str(src.id)],
                    status="pending", created_by="pv-owner")
    db.add(p)
    db.commit()
    assert p.id in {x.id for x in doc_hub.list_proposals(None, db, owner)}
    assert p.id not in {x.id for x in doc_hub.list_proposals(None, db, other)}
    with pytest.raises(HTTPException) as e:
        doc_hub.approve_proposal(p.id, ProposalApproveIn(), db, other, None)
    assert e.value.status_code == 404


def test_work_to_guide_takes_project_tenant(db, tag):
    from app.models.project import Project
    from app.models.tenant import Tenant
    t = Tenant(name=f"tn {tag}")
    db.add(t)
    db.flush()
    proj = Project(name=f"prj {tag}", tenant_id=t.id)
    db.add(proj)
    db.flush()
    item = WorkItem(type="task", title=f"작업 {tag}", assignee="kim", primary_assignee="kim", category="운영",
                    content="c", project_id=proj.id, started_at=datetime.utcnow())
    db.add(item)
    db.commit()
    res = doc_hub.work_to_guide(item.id, WorkToGuideIn(), db, _scope("tn-admin", admin=True))
    g = db.query(WorkGuide).filter(WorkGuide.id == res["id"]).one()
    assert g.tenant_id == t.id
    for row in (g, item, proj, t):
        db.delete(row)
        db.commit()


def test_approved_proposal_keeps_private_source_scope(db, tag):
    owner = _scope("ap-owner")
    src = guide_router.create_guide(WorkGuideCreate(title=f"비밀 {tag}", content="<p>s</p>",
                                                    visibility="private"), db, owner)
    p = DocProposal(kind="summary", title=f"요약 {tag}", content="<p>s</p>", source_ids=[str(src.id)],
                    status="pending", created_by="ap-owner")
    db.add(p)
    db.commit()
    done = doc_hub.approve_proposal(p.id, ProposalApproveIn(), db, owner, None)
    g = db.query(WorkGuide).filter(WorkGuide.id == done.guide_id).one()
    assert (g.visibility, g.created_by) == ("private", "ap-owner")


def test_import_rejects_zip_bomb(db, monkeypatch):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("big.md", "a" * 2048)
    monkeypatch.setattr(svc, "MAX_IMPORT_FILE_BYTES", 1024)
    with pytest.raises(ValueError, match="너무 큽니다"):
        svc.import_zip(db, _scope("bomb"), buf.getvalue(), None)
    monkeypatch.setattr(svc, "MAX_IMPORT_FILE_BYTES", 10 << 20)
    monkeypatch.setattr(svc, "MAX_IMPORT_TOTAL_BYTES", 1024)
    with pytest.raises(ValueError, match="압축을 푼 크기"):
        svc.import_zip(db, _scope("bomb"), buf.getvalue(), None)
