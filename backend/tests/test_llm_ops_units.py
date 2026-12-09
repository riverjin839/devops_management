"""K8S LLM OPS · LLM 위키 — DB 없이 도는 순수 로직 테스트."""
import io
import zipfile

from app.services.llm_ops import analyzer as A
from app.services.llm_ops import collector as C
from app.services.llm_ops import report as R
from app.services.llm_ops import settings as S
from app.services.llm_wiki import chunker, sources


def _sig(group, severity="warning", title="t", **kw):
    return {"source": "matrix", "group": group, "severity": severity, "title": title, "message": "m",
            "ref": "1", "at": None, "evidence": "", "checks": [], **kw}


# ── chunker ──────────────────────────────────────────────────────────────────

def test_chunker_heading_paths_and_lines():
    md = "# etcd 운영\n\n소개\n\n## 조각 모음\n\n명령 1\n\n### 절차\n\netcdctl defrag\n\n## 백업\n\nsnapshot save\n"
    doc = chunker.chunk_markdown(md)
    assert doc.title == "etcd 운영"
    paths = [c.heading_path for c in doc.chunks]
    assert "etcd 운영 › 조각 모음 › 절차" in paths or any("조각 모음" in p and "절차" in p for p in paths)
    proc = next(c for c in doc.chunks if "defrag" in c.text)
    assert md.split("\n")[proc.line_from - 1].strip() == "etcdctl defrag" or proc.line_from <= 11 <= proc.line_to
    assert all(c.line_from <= c.line_to for c in doc.chunks)


def test_chunker_splits_long_sections_and_ignores_code_fence_headings():
    body = "\n".join(f"line {i} " + "x" * 60 for i in range(200))
    md = f"# T\n\n```bash\n# not a heading\n```\n\n{body}\n"
    doc = chunker.chunk_markdown(md, max_chars=1500)
    assert len(doc.chunks) > 3
    assert all(len(c.text) <= 1600 for c in doc.chunks)
    assert not any(h.text == "not a heading" for h in doc.headings)


def test_chunker_sha_stable():
    assert chunker.sha256("a") == chunker.sha256("a") != chunker.sha256("b")


# ── sources ──────────────────────────────────────────────────────────────────

def test_read_upload_zip_filters_and_blocks_traversal():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("docs/a.md", "# A\n본문")
        z.writestr("docs/archive/old.md", "# Old")
        z.writestr("img.png", b"\x89PNG")
        z.writestr("../evil.md", "# evil")
    logs = []
    docs = sources.read_upload("d.zip", buf.getvalue(), ["**/*.md"], ["**/archive/**"],
                               lambda *a, **k: logs.append(a))
    paths = [p for p, _ in docs]
    assert "docs/a.md" in paths
    assert not any("archive" in p for p in paths)
    assert not any("evil" in p for p in paths)


def test_validate_git_url_rejects_userinfo_and_ssh():
    import pytest

    assert sources.validate_git_url("https://git.example.com/a/b.git")
    for bad in ("git@github.com:a/b.git", "https://user:tok@git.example.com/a.git", "file:///etc"):
        with pytest.raises(sources.SourceError):
            sources.validate_git_url(bad)


# ── settings ─────────────────────────────────────────────────────────────────

def test_settings_normalize_falls_back_on_bad_values():
    out = S.normalize({"window_hours": 9999, "auto_analyze": "always", "report_cron": "bad cron",
                       "report_timezone": "Mars/Base", "rag_k": "3"})
    assert out["window_hours"] == S.DEFAULTS["window_hours"]
    assert out["auto_analyze"] == S.DEFAULTS["auto_analyze"]
    assert out["report_cron"] == S.DEFAULTS["report_cron"]
    assert out["report_timezone"] == S.DEFAULTS["report_timezone"]
    assert out["rag_k"] == 3
    assert S.normalize("garbage") == S.normalize({})


def test_settings_validate_patch_reports_errors():
    assert S.validate_patch({"report_cron": "* * *"})
    assert not S.validate_patch({"report_cron": "0 7 * * *", "window_hours": 12})


# ── 명령 분류 ────────────────────────────────────────────────────────────────

def test_classify_command_read_vs_change():
    assert A.classify_command("kubectl get pods -A") == "check"
    assert A.classify_command("etcdctl endpoint status -w table") == "check"
    assert A.classify_command("kubectl delete pod x") == "change"
    assert A.classify_command("etcdctl defrag --cluster") == "change"
    assert A.classify_command("kubectl get pods && kubectl rollout restart deploy/x") == "change"
    assert A.classify_command("rm -rf /var/lib/etcd") == "change"
    assert A.classify_command("") == "check"


def test_extract_json_fenced_and_garbage():
    assert A.extract_json('설명\n```json\n{"findings": []}\n```') == {"findings": []}
    assert A.extract_json("not json") is None
    assert A.extract_json("[1, 2]") is None


# ── LLM 결과 검증 ────────────────────────────────────────────────────────────

def test_llm_findings_drops_unknown_groups_and_keeps_signal_severity():
    signals = [_sig("matrix:etcd", "critical", "etcd db"), _sig("alert:Disk", "warning", "disk")]
    obj = {"findings": [
        {"key": "matrix:etcd", "severity": "info", "title": "etcd 용량", "citations": [1, 9],
         "steps": [{"text": "삭제", "command": "etcdctl defrag"}, {"text": "확인", "command": "etcdctl endpoint status"}],
         "confidence": 3},
        {"key": "made:up", "severity": "critical", "title": "환각", "steps": []},
    ]}
    cites = [{"title": "가이드"}]
    drafts, covered = A.llm_findings(obj, signals, cites, "cid")
    assert covered == {"matrix:etcd"}
    assert len(drafts) == 1
    d = drafts[0]
    assert d["severity"] == "critical"          # LLM 이 info 라 해도 신호의 심각도 아래로 내리지 않는다
    assert [s["kind"] for s in d["steps"]] == ["check", "change"]   # 확인 단계가 먼저
    assert d["citations"] == cites
    assert d["confidence"] == 1.0


def test_rule_findings_one_per_group_degraded():
    signals = [_sig("g1", "warning", "a"), _sig("g1", "critical", "b"), _sig("g2", "warning", "c")]
    drafts = A.rule_findings(signals, "cid")
    assert len(drafts) == 2
    g1 = next(d for d in drafts if d["groups"] == ["g1"])
    assert g1["severity"] == "critical" and g1["degraded"] and "외 1건" in g1["title"]


def test_fingerprint_stable_per_cluster_and_group():
    assert C.fingerprint("a", "g") == C.fingerprint("a", "g")
    assert C.fingerprint("a", "g") != C.fingerprint("b", "g")


# ── 리포트 집계 ──────────────────────────────────────────────────────────────

def _stats(name, status, crit=0, warn=0):
    return {"cluster_id": name, "cluster_name": name, "status": status,
            "matrix": {"healthy": 1, "warning": warn, "critical": crit},
            "alerts": {"received": 2, "firing": 1},
            "issues": {"open": crit + warn, "critical": crit, "warning": warn, "new": 1, "resolved": 0, "carryover": 0},
            "top": []}


def test_merge_stats_is_deterministic_and_takes_worst_status():
    per = [_stats("a", "healthy"), _stats("b", "critical", crit=2), _stats("c", "warning", warn=1)]
    m = R.merge_stats(per)
    assert m["status"] == "critical"
    assert m["issues"]["open"] == 3 and m["issues"]["critical"] == 2
    assert m["alerts"] == {"received": 6, "firing": 3}
    assert m == R.merge_stats(per)


def test_render_markdown_degraded_has_table_without_narrative():
    from datetime import date

    per = [_stats("a", "warning", warn=1)]
    md = R.render_markdown("T", date(2026, 12, 7), R.merge_stats(per), {}, True, per)
    assert "T" in md and "a" in md
    assert "LLM" in md   # degraded 표시


def test_retrieval_line_counts_by_type_and_flags_embed_failure():
    from app.services.llm_ops.analyzer import retrieval_line
    cites = [{"source_type": "wiki_page"}, {"source_type": "wiki_chunk"}, {"source_type": "wiki_chunk"}]
    line = retrieval_line(cites, {"mode": "hybrid", "vector": 0, "keyword": 5, "embed_ok": False})
    assert line.startswith("위키 페이지 1 · 원문 청크 2")
    assert "하이브리드 검색 — 벡터 후보 0 · 키워드 후보 5" in line and "임베딩 실패(키워드만)" in line
    assert retrieval_line([], {"mode": "vector", "embed_ok": False}).startswith("근거 없음")
