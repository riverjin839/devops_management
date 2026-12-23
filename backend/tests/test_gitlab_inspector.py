"""GitLab 연동 1단계 — 연결 설정(토큰 보호), 인스펙터 설정 ↔ 파일 변환, 클러스터 브랜치 비교."""
from __future__ import annotations

import asyncio
import uuid
from types import SimpleNamespace as NS
from urllib.parse import unquote

import httpx
import pytest

from app.models import AppSetting, Cluster
from app.models.inspector import InspectorItem, InspectorSchedule
from app.services import gitlab_service as GL
from app.services.inspector import catalog as CAT
from app.services.inspector import git_compare as GC
from app.services.inspector import git_files as F

TOKEN = "glpat-test-secret"
BASE = "https://gitlab.example.com"


def _cfg(**kw):
    return GL.merge_config(GL.DEFAULTS, {"base_url": BASE, "project": "infra/pep", "token": TOKEN, "enabled": True, **kw})


def _gitlab(files: dict[str, str], *, branch="cluster/prod-a", project=True, page=100, seen=None):
    """저장소 하나를 흉내 낸다. ``files`` 는 브랜치의 파일(폴더 포함 경로 → 내용)."""
    ids = {F.blob_id(t, "0" * 40): t for t in files.values()}

    def handler(req: httpx.Request) -> httpx.Response:
        if seen is not None:
            seen.append(req)
        path = unquote(req.url.raw_path.decode().split("?")[0])
        root = "/api/v4/projects/infra/pep"
        if req.headers.get("private-token") != TOKEN:
            return httpx.Response(401, json={})
        if path == "/api/v4/version":
            return httpx.Response(200, json={"version": "17.6.1"})
        if path == "/api/v4/personal_access_tokens/self":
            return httpx.Response(200, json={"scopes": ["read_api"], "expires_at": "2027-06-30"})
        if not project or not path.startswith(root):
            return httpx.Response(404, json={})
        rest = path[len(root):]
        if rest == "":
            return httpx.Response(200, json={"path_with_namespace": "infra/pep", "web_url": f"{BASE}/infra/pep",
                                             "permissions": {"project_access": {"access_level": 30}, "group_access": None}})
        if rest == f"/repository/branches/{branch}":
            return httpx.Response(200, json={"web_url": f"{BASE}/b", "protected": True, "commit": {
                "id": "c" * 40, "short_id": "cccccccc", "title": "t", "author_name": "a", "committed_date": "2026-12-20T01:00:00Z"}})
        if rest == "/repository/tree":
            q = req.url.params
            rows = [{"type": "blob", "path": p, "id": F.blob_id(t, "0" * 40)} for p, t in files.items()
                    if p.startswith(q["path"])]
            n = int(q["page"])
            more = str(n + 1) if len(rows) > n * page else ""
            return httpx.Response(200, json=rows[(n - 1) * page:n * page], headers={"x-next-page": more})
        if rest.startswith("/repository/blobs/"):
            return httpx.Response(200, text=ids[rest.split("/")[3]])
        return httpx.Response(404, json={})

    return httpx.MockTransport(handler)


def _compare(docs, transport, cfg=None, others=()):
    return asyncio.run(GC.compare(cfg or _cfg(), "prod-a", list(others), docs, transport=transport))


def _files(docs):
    return {f"inspector/{p}": d.text for p, d in docs.items()}


@pytest.fixture
def db():
    from app.database import Base, SessionLocal, engine
    from app.main import _ensure_pgvector_extension

    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    s = SessionLocal()
    s.query(AppSetting).filter(AppSetting.key == GL.SETTINGS_KEY).delete()
    s.commit()
    yield s
    s.rollback()
    s.query(AppSetting).filter(AppSetting.key == GL.SETTINGS_KEY).delete()
    s.commit()
    s.close()


@pytest.fixture
def cluster(db):
    c = Cluster(name=f"gl-{uuid.uuid4().hex[:8]}", api_endpoint="https://10.9.8.7:6443", region="판교", operation_level="prod",
                kubeconfig_content="kube-secret")
    db.add(c)
    db.commit()
    yield c
    db.rollback()
    db.query(InspectorItem).filter(InspectorItem.key.like("gltest.%")).delete(synchronize_session=False)
    db.delete(db.get(Cluster, c.id))
    db.commit()


# ── 설정 ──────────────────────────────────────────────────────────────────────

def test_config_rejects_bad_values():
    for bad in ({"base_url": "ftp://x"}, {"base_url": "https://u:p@x"}, {"project": "no-group"}, {"branch_pattern": "main"},
                {"branch_pattern": "a..b/{cluster}"}, {"path": "../etc"}, {"ca_cert_pem": "nope"}):
        with pytest.raises(ValueError):
            _cfg(**bad)
    with pytest.raises(ValueError, match="모두"):
        GL.merge_config(GL.DEFAULTS, {"enabled": True})


def test_saved_token_never_follows_a_changed_address():
    cfg = _cfg()
    for change in ({"base_url": "https://evil.example.com"}, {"verify_tls": False}):
        with pytest.raises(ValueError, match="토큰을 다시"):
            GL.merge_config(cfg, change)
        GL.merge_config(cfg, {**change, "token": "new"})
    assert GL.merge_config(cfg, {"path": "x"})["token_encrypted"] == cfg["token_encrypted"]


def test_branch_name():
    assert GL.branch_for(_cfg(), "prod a (1)") == "cluster/prod-a-1"
    for bad in ("///", "a.lock", "a..b"):
        with pytest.raises(GL.GitLabError):
            GL.branch_for(_cfg(), bad)


def test_check_connection():
    ok = asyncio.run(GL.check_connection(_cfg(), transport=_gitlab({})))
    assert (ok["ok"], ok["version"], ok["access"], ok["expires_at"]) == (True, "17.6.1", "Developer", "2027-06-30")
    bad = asyncio.run(GL.check_connection(_cfg(token="wrong"), transport=_gitlab({})))
    assert not bad["ok"] and "토큰" in bad["detail"] and "wrong" not in bad["detail"]

    def boom(_req):
        raise httpx.ConnectError("no route")
    assert "연결할 수 없습니다" in asyncio.run(GL.check_connection(_cfg(), transport=httpx.MockTransport(boom)))["detail"]
    moved = httpx.MockTransport(lambda _r: httpx.Response(302, headers={"location": "https://evil.example.com"}))
    assert "다른 주소" in asyncio.run(GL.check_connection(_cfg(), transport=moved))["detail"]


def test_config_api_hides_token(db):
    from fastapi.testclient import TestClient

    from app.auth.deps import get_current_user
    from app.main import app
    from app.models.audit_log import AuditLog
    from app.services.backup_service import _mask_sensitive

    def as_(role):
        app.dependency_overrides[get_current_user] = lambda: NS(id=uuid.uuid4(), username=role, role=role, display_name=role)
        return TestClient(app)

    try:
        body = {"base_url": BASE, "project": "infra/pep", "token": TOKEN, "enabled": True}
        assert as_("operator").put("/api/v1/gitlab/config", json=body).status_code == 403
        assert as_("operator").post("/api/v1/gitlab/test").status_code == 403
        r = as_("admin").put("/api/v1/gitlab/config", json=body)
        assert r.status_code == 200 and r.json()["has_token"] is True and "token_encrypted" not in r.json()
        assert as_("admin").put("/api/v1/gitlab/config", json={"base_url": "https://b.example.com"}).status_code == 422
        assert TOKEN not in as_("viewer").get("/api/v1/gitlab/config").text
        db.expire_all()
        stored = db.query(AppSetting).filter(AppSetting.key == GL.SETTINGS_KEY).one().value
        assert TOKEN not in str(stored)
        log = db.query(AuditLog).filter(AuditLog.action == "settings.gitlab.update").order_by(AuditLog.created_at.desc()).first()
        assert "token" in log.details["changed"] and TOKEN not in str(log.details)
        masked = _mask_sensitive("app_settings", {"key": GL.SETTINGS_KEY, "value": stored}, False)
        assert masked["value"]["token_encrypted"] != stored["token_encrypted"]
        assert as_("admin").put("/api/v1/gitlab/config", json={"token": "", "enabled": False}).json()["has_token"] is False
    finally:
        app.dependency_overrides.pop(get_current_user, None)


# ── 파일 변환 ─────────────────────────────────────────────────────────────────

def test_every_default_item_survives_a_round_trip():
    for it in CAT.all_default_items():
        text = F.dump(F._item(it))
        assert F.parse(f"items/{it['key']}.yaml", text.encode()).text == text


def test_local_docs_hold_effective_values_and_no_secrets(db, cluster):
    CAT.ensure_seeded(db)
    other = str(uuid.uuid4())
    db.add_all([
        InspectorItem(key="gltest.own", title="내 값", executor="python", target="cluster", spec={
            "builtin": "check.cert_expiry", "params": {"warning_days": 30, "critical_days": 10},
            "cluster_params": [{"cluster_id": str(cluster.id), "params": {"warning_days": 45}},
                               {"cluster_id": other, "params": {"warning_days": 1}}]}),
        InspectorItem(key="gltest.elsewhere", title="다른 곳", spec={"command": "true"}, cluster_ids=[other]),
        InspectorSchedule(cluster_id=cluster.id, group_key="regular", cron="0 9 * * *", ssh_username="ssh-user",
                          encrypted_password="v1:enc"),
    ])
    db.commit()
    docs = F.local_docs(db, cluster)
    assert docs["items/gltest.own.yaml"].data["spec"] == {
        "builtin": "check.cert_expiry", "params": {"critical_days": 10, "warning_days": 45}}
    assert "items/gltest.elsewhere.yaml" not in docs
    assert docs["schedules.yaml"].data == {"regular": {"cron": "0 9 * * *", "enabled": True, "affects_status": True}}
    everything = "\n".join(d.text for d in docs.values())
    for secret in ("kube-secret", "10.9.8.7", "ssh-user", "v1:enc", other):
        assert secret not in everything
    for path, d in docs.items():
        assert F.parse(path, d.text.encode()).text == d.text


def test_hand_written_yaml_reads_the_same():
    want = F._item({"key": "a", "title": "디스크", "area": "linux", "executor": "bash", "spec": {"command": "df"}, "target": "node",
                    "parse": "first_number", "op": "le", "expected": "80", "severity": "warn", "groups": ["day1", "regular"]})
    raw = ("# 메모\nexpected: 80   # 숫자\ntitle: \"디스크\"\nkey: a\ngroups: [regular, day1]\narea: linux\nexecutor: bash\n"
           "spec: {command: df}\ntarget: node\nparse: first_number\nop: le\nseverity: warn\nparse_arg: null\n")
    assert F.parse("items/a.yaml", raw.encode()).text == F.dump(want)
    # 글자 칸이 아닌 params 안의 숫자는 숫자로 남는다.
    doc = F.parse("items/b.yaml", b"key: b\nspec:\n  builtin: x\n  params: {name: 5}\nexecutor: python\n")
    assert doc.data["spec"]["params"] == {"name": 5}


@pytest.mark.parametrize("path,raw,why", [
    ("items/a.yaml", b"key: b\n", "key"), ("items/a.yaml", b"key: a\nssh_password: x\n", "ssh_password"),
    ("items/a.yaml", b"key: [\n", "YAML"), ("items/a.yaml", b"- 1\n", "형식"), ("items/a.yaml", b"\xff\xfe", "UTF-8"),
    ("items/a.yaml", b"", "형식"), ("items/a.yaml", b"key: &k a\ntitle: *k\n", "앵커"),
    ("items/a.yaml", b"key: a\n? [1]\n: 2\n", "YAML"), ("schedules.yaml", b"regular: 1\n", "cron"),
    ("cluster.yaml", b"name: !!python/object/apply:os.system [id]\n", "YAML"),
])
def test_unreadable_files_name_the_reason(path, raw, why):
    with pytest.raises(F.FileError, match=why):
        F.parse(path, raw)


def test_blob_id_matches_git():
    assert F.blob_id("hello\n", "0" * 40) == "ce013625030ba8dba906f756967f9e9ca394464a"
    assert len(F.blob_id("hello\n", "0" * 64)) == 64


# ── 비교 ──────────────────────────────────────────────────────────────────────

def _doc(key, **kw):
    data = F._item({"key": key, "title": key, "executor": "bash", "spec": {"command": "true"}, "op": "le", "expected": "85", **kw})
    return F.Doc("item", key, F.dump(data), data)


def test_compare_splits_by_side_and_downloads_only_what_differs():
    docs = {f"items/{k}.yaml": _doc(k) for k in ("same", "edited", "mine", "broken")}
    files = _files(docs)
    del files["inspector/items/mine.yaml"]
    files["inspector/items/edited.yaml"] = _doc("edited", expected="80").text
    files["inspector/items/theirs.yaml"] = _doc("theirs").text
    files["inspector/items/broken.yaml"] = "key: ["
    files["inspector/README.md"] = "x"
    files["other/items/x.yaml"] = "x"
    seen: list[httpx.Request] = []
    r = _compare(docs, _gitlab(files, page=2, seen=seen))
    assert r["status"] == "ok" and r["exists"] and r["protected"] and r["same"] == 1
    got = {e["path"]: e for e in r["entries"]}
    assert {p: e["side"] for p, e in got.items()} == {
        "items/edited.yaml": "both", "items/mine.yaml": "pep", "items/theirs.yaml": "git", "items/broken.yaml": "both"}
    assert got["items/edited.yaml"]["summary"] == "기준값 80 → 85"
    assert "-expected: '80'" in got["items/edited.yaml"]["diff"] and "+expected: '85'" in got["items/edited.yaml"]["diff"]
    assert got["items/broken.yaml"]["error"] and r["entries"][0]["path"] == "items/broken.yaml"
    assert sum("/blobs/" in str(q.url) for q in seen) == 3
    assert all(q.method == "GET" for q in seen)


def test_compare_ignores_formatting_only_changes():
    docs = {"items/a.yaml": _doc("a")}
    r = _compare(docs, _gitlab({"inspector/items/a.yaml": "# 메모\n" + docs["items/a.yaml"].text}))
    assert (r["same"], r["entries"]) == (1, [])


def test_compare_without_branch_or_project():
    docs = {"items/a.yaml": _doc("a")}
    r = _compare(docs, _gitlab({}, branch="cluster/other"))
    assert (r["status"], r["exists"], [e["side"] for e in r["entries"]]) == ("ok", False, ["pep"])
    r = _compare(docs, _gitlab({}, project=False))
    assert r["status"] == "error" and "프로젝트" in r["detail"] and r["entries"] == []
    assert _compare(docs, _gitlab({}), cfg={**_cfg(), "enabled": False})["status"] == "disabled"
    assert "브랜치 이름이 같습니다" in _compare(docs, _gitlab({}), others=["prod a", "///"])["detail"]


def test_status_endpoint(db, cluster):
    from fastapi.testclient import TestClient

    from app.auth.deps import get_current_user
    from app.main import app

    app.dependency_overrides[get_current_user] = lambda: NS(id=uuid.uuid4(), username="v", role="admin", display_name="v")
    try:
        c = TestClient(app)
        assert c.get(f"/api/v1/inspector/clusters/{cluster.id}/git").json()["status"] == "disabled"
        GL.save_config(db, {"base_url": "https://127.0.0.1:9", "project": "a/b", "token": TOKEN, "enabled": True})
        r = c.get(f"/api/v1/inspector/clusters/{cluster.id}/git")
        assert r.status_code == 200 and r.json()["status"] == "error" and r.json()["detail"]
        assert c.get(f"/api/v1/inspector/clusters/{uuid.uuid4()}/git").status_code == 404
    finally:
        app.dependency_overrides.pop(get_current_user, None)
