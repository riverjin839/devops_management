"""LLM 위키 Confluence 소스 · 하이브리드 검색 · 질문 재작성/재순위 · LLM 설정 보강.

순수 함수는 DB 없이, 동기화·검색은 실제 Postgres(LLM·임베딩·Confluence 는 monkeypatch).
"""
import asyncio
import uuid

import pytest

from app.config import settings
from app.database import Base, SessionLocal, engine
from app.main import _ensure_pgvector_extension, _run_migrations
from app.models.llm_ops import LlmWikiChunk, LlmWikiDocument, LlmWikiSource
from app.services import chat_retrieval, rag_service
from app.services.llm import llm_service
from app.services.llm import service as llm_service_module
from app.services.llm.base import LLMProfile, LLMResult, LLMStreamChunk
from app.services.llm_ops.runlog import create_run
from app.services.llm_wiki import confluence_source as CS
from app.services.llm_wiki import sync
from app.services.llm_wiki.sources import SourceError


# ── 순수 함수 ─────────────────────────────────────────────────────────────

def test_build_cql_space_parent_labels():
    cql = CS.build_cql({"space_key": "OPS", "parent_page_id": "12345", "labels": "k8s, runbook"})
    assert cql == 'type = page AND space = "OPS" AND ancestor = 12345 AND label in ("k8s", "runbook") ORDER BY id'


def test_build_cql_custom_and_errors():
    assert CS.build_cql({"cql": 'space = "OPS"'}) == '(space = "OPS") AND type = page'
    with pytest.raises(SourceError):
        CS.build_cql({})
    with pytest.raises(SourceError):
        CS.build_cql({"space_key": "OPS", "parent_page_id": "abc"})


def test_html_to_markdown_keeps_structure():
    md = CS.html_to_markdown(
        "<h2>조각 모음</h2><p>먼저 <strong>상태</strong>를 본다 <code>etcdctl</code></p>"
        "<ul><li>하나</li><li>둘</li></ul><pre>etcdctl defrag --cluster</pre>"
        "<table><tr><th>노드</th><th>DB</th></tr><tr><td>m1</td><td>7G</td></tr></table>"
    )
    assert "## 조각 모음" in md
    assert "**상태**" in md and "`etcdctl`" in md
    assert "- 하나" in md and "- 둘" in md
    assert "```" in md and "etcdctl defrag --cluster" in md
    assert "| 노드 | DB |" in md and "| m1 | 7G |" in md


def test_search_terms_strip_particles_and_stopwords():
    terms = rag_service.search_terms("etcd가 왜 느려? etcdctl defrag 방법 알려줘")
    assert terms[:3] == ["etcd", "느려", "etcdctl"]
    assert "defrag" in terms and "방법" not in terms and "알려줘" not in terms
    assert rag_service.search_terms("노드에서 DiskPressure") == ["노드", "diskpressure"]
    assert rag_service.search_terms("a 가") == []


def test_fuse_rrf_marks_both_and_orders():
    v = [{"source_type": "s", "ref_id": "1", "similarity": 0.9}, {"source_type": "s", "ref_id": "2", "similarity": 0.8}]
    k = [{"source_type": "s", "ref_id": "2", "similarity": 1.0}, {"source_type": "s", "ref_id": "3", "similarity": 0.5}]
    out = rag_service.fuse(v, k, 3)
    assert [c["ref_id"] for c in out] == ["2", "1", "3"]
    assert out[0]["match"] == "both" and out[0]["similarity"] == 0.8
    assert out[1]["match"] == "vector" and out[2]["match"] == "keyword"


def test_clean_query_and_parse_order():
    assert chat_retrieval._clean_query('검색 질의: "prod-a etcd DB 용량"\n설명', "x") == "prod-a etcd DB 용량"
    assert chat_retrieval._clean_query("", "원문") == "원문"
    assert chat_retrieval._clean_query("가" * 400, "원문") == "원문"
    assert chat_retrieval._parse_order('결과 {"order": [3, "1", 9, 3]}', 3) == [3, 1]
    assert chat_retrieval._parse_order("모름", 3) is None


def test_merge_llm_settings_rag_defaults_and_override():
    base = llm_service_module.merge_llm_settings(None)
    assert base["rag"] == {"mode": "hybrid", "query_rewrite": True, "rerank": False}
    assert base["chat_memory"] == {"summarize": False}
    assert "query_rewrite" in base["routing"] and "rerank" in base["routing"]
    got = llm_service_module.merge_llm_settings({"rag": {"mode": "keyword", "rerank": True, "query_rewrite": "x"},
                                                 "chat_memory": {"summarize": True}})
    assert got["rag"] == {"mode": "keyword", "query_rewrite": True, "rerank": True}
    assert got["chat_memory"]["summarize"] is True
    assert llm_service_module.merge_llm_settings({"rag": {"mode": "bogus"}})["rag"]["mode"] == "hybrid"


def test_combine_route_errors():
    f = llm_service_module.combine_route_errors
    assert f("auth_failed_http_401", "litellm", "connect_error", "local-ollama") == \
        "auth_failed_http_401 ; fallback(local-ollama): connect_error"
    assert f("http_500", "a", None, "b") == "http_500"


def _profile(name, ref=""):
    return LLMProfile.from_dict({"name": name, "provider": "openai_compat", "base_url": "http://x", "model": "m",
                                 "api_key_ref": ref})


def test_explain_missing_key_causes():
    assert "비어" in llm_service.explain_missing_key(_profile("p"))
    assert "이름 없음" in llm_service.explain_missing_key(_profile("p", "credential:"))
    assert "환경 변수 MY_KEY" in llm_service.explain_missing_key(_profile("p", "env:MY_KEY"))
    msg = llm_service.explain_missing_key(_profile("p", f"credential:nope-{uuid.uuid4().hex[:6]}"))
    assert "없다" in msg


class _FakeProvider:
    def __init__(self, result):
        self.result = result

    async def chat(self, prompt, system=None, options=None):
        return self.result

    async def chat_stream(self, prompt, system=None, options=None):
        yield LLMStreamChunk(done=True, status=self.result.status, error=self.result.error,
                             profile=self.result.profile, model=self.result.model)


def test_fallback_failure_keeps_primary_error(monkeypatch):
    cfg = llm_service_module.merge_llm_settings(None)
    cfg["profiles"] = [
        {"name": "litellm", "provider": "openai_compat", "base_url": "http://l", "model": "m", "api_key_ref": "",
         "timeout_seconds": 10, "max_concurrency": 1, "enabled": True},
        {"name": "local-ollama", "provider": "ollama", "base_url": "http://o", "model": "m", "api_key_ref": "",
         "timeout_seconds": 10, "max_concurrency": 1, "enabled": True},
    ]
    cfg["routing"]["chat"] = {"primary": "litellm", "fallback": "local-ollama", "primary_model": "",
                              "fallback_model": ""}
    monkeypatch.setattr(llm_service, "resolve_settings", lambda db=None: cfg)
    errors = {"litellm": "auth_failed_http_401", "local-ollama": "connect_error"}
    monkeypatch.setattr(llm_service, "build_provider", lambda p: _FakeProvider(
        LLMResult(status="error" if p.name == "litellm" else "offline", error=errors[p.name], profile=p.name)))
    monkeypatch.setattr(llm_service, "_record_stats", lambda *a, **k: None)

    res = asyncio.run(llm_service.chat_for_purpose("chat", "q"))
    assert res.profile == "litellm"
    assert res.error.startswith("auth_failed_http_401") and "fallback(local-ollama): connect_error" in res.error

    async def last_chunk():
        out = None
        async for ch in llm_service.chat_stream_for_purpose("chat", "q"):
            out = ch
        return out
    ch = asyncio.run(last_chunk())
    assert ch.done and ch.error.startswith("auth_failed_http_401")


# ── 질문 재작성 · 재순위 (LLM monkeypatch) ─────────────────────────────────

def test_retrieve_for_chat_rewrites_with_history(monkeypatch):
    calls = []

    async def fake_chat(purpose, prompt, **kw):
        calls.append(purpose)
        if purpose == "query_rewrite":
            return LLMResult(status="ok", text="prod-a etcd DB 용량 조각 모음")
        return LLMResult(status="ok", text='{"order": [2, 1]}')
    seen = {}

    async def fake_retrieve(db, q, k=4, source_types=None, *, cluster_scope=None, tenant_scope=None, mode=None,
                            stats=None):
        seen["q"], seen["k"] = q, k
        if stats is not None:
            stats.update({"mode": mode, "vector": 1, "keyword": 1})
        return [{"source_type": "s", "ref_id": "1", "title": "a", "snippet": ""},
                {"source_type": "s", "ref_id": "2", "title": "b", "snippet": ""}]

    monkeypatch.setattr(llm_service, "chat_for_purpose", fake_chat)
    monkeypatch.setattr(rag_service, "retrieve", fake_retrieve)
    monkeypatch.setattr(chat_retrieval, "rag_options", lambda db=None: {
        "mode": "hybrid", "query_rewrite": True, "rerank": True, "summarize": False})

    hist = [("user", "prod-a etcd 용량이 95% 야"), ("assistant", "조각 모음이 필요합니다")]
    cands, info = asyncio.run(chat_retrieval.retrieve_for_chat(None, "그거 어떻게 해?", hist, k=2))
    assert seen["q"] == "prod-a etcd DB 용량 조각 모음" and seen["k"] == 6
    assert info["rewritten"] and info["reranked"]
    assert [c["ref_id"] for c in cands] == ["2", "1"]
    assert calls == ["query_rewrite", "rerank"]

    # 첫 질문(대화 없음)은 LLM 을 부르지 않는다
    calls.clear()
    monkeypatch.setattr(chat_retrieval, "rag_options", lambda db=None: {
        "mode": "hybrid", "query_rewrite": True, "rerank": False, "summarize": False})
    _, info = asyncio.run(chat_retrieval.retrieve_for_chat(None, "etcd 조각 모음", [], k=2))
    assert calls == [] and info["search_query"] == "etcd 조각 모음" and not info["rewritten"]


def test_rewrite_failure_uses_original(monkeypatch):
    async def offline(purpose, prompt, **kw):
        return LLMResult(status="offline", error="connect_error")
    monkeypatch.setattr(llm_service, "chat_for_purpose", offline)
    assert asyncio.run(chat_retrieval.rewrite_query([("user", "a")], "그거?")) == "그거?"


# ── DB: 하이브리드 검색 · Confluence 동기화 ────────────────────────────────

@pytest.fixture(scope="module")
def _schema():
    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    _run_migrations()


@pytest.fixture
def db(_schema):
    s = SessionLocal()
    try:
        yield s
    finally:
        s.rollback()
        s.close()


@pytest.fixture
def source(db):
    tag = uuid.uuid4().hex[:6]
    src = LlmWikiSource(name=f"cf-{tag}", kind="confluence", config={"space_key": "OPS"},
                        include_globs=[], exclude_globs=[], created_by="tester")
    db.add(src)
    db.commit()
    yield src
    db.query(LlmWikiChunk).filter(LlmWikiChunk.source_id == src.id).delete()
    db.query(LlmWikiDocument).filter(LlmWikiDocument.source_id == src.id).delete()
    db.query(LlmWikiSource).filter(LlmWikiSource.id == src.id).delete()
    db.commit()


class _FakeConfluence:
    base_url = "https://wiki.example"

    def __init__(self, pages):
        self.pages = pages          # id → (title, version, storage)
        self.fetched: list[str] = []

    async def list_pages(self, cql, *, start=0, limit=100):
        items = [{"id": pid, "title": t, "space_key": "OPS", "version": v, "url": f"{self.base_url}/p/{pid}"}
                 for pid, (t, v, _) in sorted(self.pages.items())]
        return {"status": "ok", "items": items[start:start + limit], "next": start + limit < len(items)}

    async def get_page(self, pid):
        self.fetched.append(pid)
        t, v, body = self.pages[pid]
        return {"status": "ok", "page": {"title": t, "version": v, "body_storage": body,
                                         "url": f"{self.base_url}/p/{pid}"}}


def _run_sync(db, src, fake, monkeypatch):
    async def svc(_db, username, log):
        assert username == "tester"
        return fake
    monkeypatch.setattr(CS, "_service_for", svc)
    run = create_run(db, "wiki_sync", source_id=src.id, trigger="cron")
    return asyncio.run(sync.execute_sync(db, src.id, run.id, compile_after=False))


def test_confluence_sync_incremental_by_version(db, source, monkeypatch):
    async def fake_embed(text, db=None):
        return None             # 임베딩 서버 없음 — 키워드 검색으로 찾혀야 한다
    monkeypatch.setattr(llm_service, "embed", fake_embed)
    tag = uuid.uuid4().hex[:8]
    fake = _FakeConfluence({
        "101": ("etcd 운영", 3, f"<h2>조각 모음</h2><pre>etcdctl defrag --cluster {tag}</pre>"),
        "102": ("노드 점검", 1, "<p>DiskPressure 대응</p>"),
    })
    out = _run_sync(db, source, fake, monkeypatch)
    assert out.status in ("succeeded", "partial"), out.error
    docs = {d.path: d for d in db.query(LlmWikiDocument).filter(LlmWikiDocument.source_id == source.id)}
    assert set(docs) == {"OPS/101", "OPS/102"}
    assert docs["OPS/101"].source_rev == "3" and docs["OPS/101"].source_url.endswith("/p/101")

    # 키워드 검색: 임베딩이 없어도 원문 청크를 찾고 원문 링크를 달아 준다
    hits = asyncio.run(rag_service.retrieve(db, f"etcdctl defrag {tag}", k=3, source_types=["wiki_chunk"]))
    assert hits and hits[0]["source_type"] == "wiki_chunk" and hits[0]["match"] == "keyword"
    assert hits[0]["url"].endswith("/p/101")

    # 두 번째 동기화: 102 만 버전이 올랐고 101 은 본문을 받지 않는다, 103 새로 생김
    fake.pages["102"] = ("노드 점검", 2, "<p>DiskPressure 대응 갱신</p>")
    fake.pages["103"] = ("신규", 1, "<p>새 페이지</p>")
    fake.fetched.clear()
    out2 = _run_sync(db, source, fake, monkeypatch)
    assert sorted(fake.fetched) == ["102", "103"]
    assert out2.summary["documents"] == 3

    # 세 번째: 101 이 사라지면 삭제
    del fake.pages["101"]
    out3 = _run_sync(db, source, fake, monkeypatch)
    assert out3.summary["removed"] == 1
    paths = {d.path for d in db.query(LlmWikiDocument).filter(LlmWikiDocument.source_id == source.id)}
    assert paths == {"OPS/102", "OPS/103"}


def test_hybrid_mode_vector_only_ignores_keyword(db, source, monkeypatch):
    async def fake_embed(text, db=None):
        return None
    monkeypatch.setattr(llm_service, "embed", fake_embed)
    stats = {}
    hits = asyncio.run(rag_service.retrieve(db, "etcdctl defrag", k=3, source_types=["wiki_chunk"],
                                            mode="vector", stats=stats))
    assert hits == [] and stats["embed_ok"] is False and stats["keyword"] == 0
