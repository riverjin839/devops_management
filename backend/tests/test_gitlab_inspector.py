"""GitLab 연동 — 연결 설정(토큰 보호), 인스펙터 설정 ↔ 파일 변환, 클러스터 브랜치 비교, MR 만들기."""
from __future__ import annotations

import asyncio
import json
import uuid
from types import SimpleNamespace as NS
from urllib.parse import unquote

import httpx
import pytest

from app.models import AppSetting, Cluster
from app.models.inspector import InspectorGroup, InspectorItem, InspectorOverride, InspectorSchedule
from app.services import gitlab_service as GL
from app.services.inspector import catalog as CAT
from app.services.inspector import git_compare as GC
from app.services.inspector import git_export as GE
from app.services.inspector import git_files as F
from app.services.inspector import git_import as GI
from app.services.inspector import git_versions as GV
from app.services.inspector import overrides as OV
from app.services.lifecycle import service as LC

TOKEN = "glpat-test-secret"
BASE = "https://gitlab.example.com"


def _cfg(**kw):
    return GL.merge_config(GL.DEFAULTS, {"base_url": BASE, "project": "infra/pep", "token": TOKEN, "enabled": True, **kw})


class FakeGitLab:
    """저장소 하나를 흉내 낸다. ``branches`` 는 {브랜치: {폴더 포함 경로: 내용}}, 내용이 바뀔 때마다 커밋이 하나 쌓인다."""

    root = "/api/v4/projects/infra/pep"

    def __init__(self, files=None, *, branch="cluster/prod-a", project=True, page=100, default="main", scopes=("api",)):
        self.branches = {"main": {}} | ({branch: dict(files)} if files is not None else {})
        self.project, self.page, self.default, self.scopes = project, page, default, list(scopes)
        self.commits: dict[str, dict[str, str]] = {}
        self.log: dict[str, list[str]] = {}
        self.messages: dict[str, str] = {}
        self.mrs: dict[int, dict] = {}
        self.seen: list[httpx.Request] = []
        self.fail: dict[tuple[str, str], httpx.Response] = {}
        self.transport = httpx.MockTransport(self.handle)

    def head(self, branch, message="t"):
        files, log = self.branches[branch], self.log.setdefault(branch, [])
        if not log or self.commits[log[-1]] != files:
            sha = F.blob_id(json.dumps([files, branch, len(log)], sort_keys=True), "")
            self.commits[sha], self.messages[sha] = dict(files), message
            log.append(sha)
        return log[-1]

    def _commit(self, sha):
        message = self.messages[sha]
        return {"id": sha, "short_id": sha[:8], "title": message.splitlines()[0], "message": message, "author_name": "a",
                "committed_date": "2026-12-20T01:00:00Z", "web_url": f"{BASE}/c/{sha[:8]}"}

    def _branch(self, name):
        sha = self.head(name)
        return {"name": name, "web_url": f"{BASE}/b", "protected": True, "commit": self._commit(sha)}

    def merge(self, iid):
        mr = self.mrs[iid]
        self.head(mr["target_branch"])
        self.branches[mr["target_branch"]] = self.branches.pop(mr["source_branch"])
        self.log.pop(mr["source_branch"])
        self.head(mr["target_branch"], f"Merge branch '{mr['source_branch']}' into '{mr['target_branch']}'\n\n{mr['title']}\n\n"
                                       f"See merge request infra/pep!{iid}")
        mr |= {"state": "merged", "merged_at": "2026-12-23T03:00:00.000Z"}

    def handle(self, req: httpx.Request) -> httpx.Response:
        self.seen.append(req)
        path = unquote(req.url.raw_path.decode().split("?")[0])
        if req.headers.get("private-token") != TOKEN:
            return httpx.Response(401, json={})
        if path == "/api/v4/version":
            return httpx.Response(200, json={"version": "17.6.1"})
        if path == "/api/v4/personal_access_tokens/self":
            return httpx.Response(200, json={"scopes": self.scopes, "expires_at": "2027-06-30"})
        if not self.project or not path.startswith(self.root):
            return httpx.Response(404, json={})
        rest = path[len(self.root):]
        if (req.method, rest) in self.fail:
            return self.fail[req.method, rest]
        return getattr(self, f"_{req.method.lower()}")(rest, req.url.params, json.loads(req.content or b"{}"))

    def _get(self, rest, q, _body):
        if rest == "":
            return httpx.Response(200, json={"path_with_namespace": "infra/pep", "default_branch": self.default,
                                             "permissions": {"project_access": {"access_level": 30}, "group_access": None}})
        name = rest.removeprefix("/repository/branches/")
        if name in self.branches:
            return httpx.Response(200, json=self._branch(name))
        if rest == "/repository/tree":
            rows = [{"type": "blob", "path": p, "id": F.blob_id(t, "")} for p, t in self.commits[q["ref"]].items()
                    if p.startswith(q["path"])]
            n = int(q["page"])
            more = str(n + 1) if len(rows) > n * self.page else ""
            return httpx.Response(200, json=rows[(n - 1) * self.page:n * self.page], headers={"x-next-page": more})
        if rest == "/repository/commits":
            log = next(x for x in self.log.values() if q["ref_name"] in x)
            mine = [{p: t for p, t in self.commits[c].items() if p.startswith(q["path"])} for c in log]
            rows = [self._commit(c) for i, c in enumerate(log) if mine[i] != (mine[i - 1] if i else {})][::-1]
            n = int(q["page"])
            more = str(n + 1) if len(rows) > n * self.page else ""
            return httpx.Response(200, json=rows[(n - 1) * self.page:n * self.page], headers={"x-next-page": more})
        if rest.startswith("/repository/blobs/"):
            blobs = {F.blob_id(t, ""): t for files in self.commits.values() for t in files.values()}
            return httpx.Response(200, text=blobs[rest.split("/")[3]])
        if rest.startswith("/merge_requests/") and int(rest.split("/")[2]) in self.mrs:
            return httpx.Response(200, json=self.mrs[int(rest.split("/")[2])])
        return httpx.Response(404, json={})

    def _post(self, rest, q, body):
        if rest == "/repository/branches":
            self.branches[q["branch"]] = dict(self.branches[q["ref"]])
            return httpx.Response(201, json=self._branch(q["branch"]))
        if rest == "/repository/commits":
            files = dict(self.commits[body["start_sha"]])
            for a in body["actions"]:
                assert (a["file_path"] in files) == (a["action"] != "create")
                if a["action"] == "delete":
                    del files[a["file_path"]]
                else:
                    files[a["file_path"]] = a["content"]
            self.branches[body["branch"]] = files
            self.head(body["branch"], body["commit_message"])
            return httpx.Response(201, json={"id": "x"})
        iid = len(self.mrs) + 1
        self.mrs[iid] = {**body, "iid": iid, "web_url": f"{BASE}/infra/pep/-/merge_requests/{iid}", "state": "opened"}
        return httpx.Response(201, json=self.mrs[iid])

    def _delete(self, rest, _q, _body):
        del self.branches[rest.removeprefix("/repository/branches/")]
        return httpx.Response(204)


def _compare(docs, gl, cfg=None, others=(), sync=None):
    return asyncio.run(GC.compare(cfg or _cfg(), "prod-a", list(others), docs, sync or GC.Sync(), transport=gl.transport))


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
    db.query(InspectorGroup).filter(InspectorGroup.key.like("gltest%")).delete(synchronize_session=False)
    db.delete(db.get(Cluster, c.id))
    db.commit()


# ── 설정 ──────────────────────────────────────────────────────────────────────

def test_config_rejects_bad_values():
    for bad in ({"base_url": "ftp://x"}, {"base_url": "https://u:p@x"}, {"project": "no-group"}, {"branch_pattern": "main"},
                {"branch_pattern": "a..b/{cluster}"}, {"path": "../etc"}, {"work_prefix": "a..b"}, {"work_prefix": ""}, {"ca_cert_pem": "nope"}):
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
    read = asyncio.run(GL.check_connection(_cfg(), transport=FakeGitLab(scopes=["read_api"]).transport))
    assert read["ok"] and read["read_only"]
    ok = asyncio.run(GL.check_connection(_cfg(), transport=FakeGitLab().transport))
    assert (ok["ok"], ok["version"], ok["access"], ok["expires_at"], ok["read_only"]) == (True, "17.6.1", "Developer", "2027-06-30", False)
    bad = asyncio.run(GL.check_connection(_cfg(token="wrong"), transport=FakeGitLab().transport))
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
    data = F._item({"key": key, "title": key, "executor": "bash", "spec": {"command": "true"}, "target": "node",
                    "parse": "first_line", "op": "le", "expected": "85", "severity": "fail", **kw})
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
    gl = FakeGitLab(files, page=2)
    r = _compare(docs, gl)
    assert r["status"] == "ok" and r["exists"] and r["protected"] and r["same"] == 1
    got = {e["path"]: e for e in r["entries"]}
    assert {p: e["side"] for p, e in got.items()} == {
        "items/edited.yaml": "conflict", "items/mine.yaml": "export", "items/theirs.yaml": "import", "items/broken.yaml": "conflict"}
    assert got["items/edited.yaml"]["summary"] == "기준값 80 → 85"
    assert "-expected: '80'" in got["items/edited.yaml"]["diff"] and "+expected: '85'" in got["items/edited.yaml"]["diff"]
    assert got["items/broken.yaml"]["error"] and r["entries"][0]["path"] == "items/broken.yaml"
    assert sum("/blobs/" in str(q.url) for q in gl.seen) == 3
    assert all(q.method == "GET" for q in gl.seen)


def test_compare_ignores_formatting_only_changes():
    docs = {"items/a.yaml": _doc("a")}
    r = _compare(docs, FakeGitLab({"inspector/items/a.yaml": "# 메모\n" + docs["items/a.yaml"].text}))
    assert (r["same"], r["entries"]) == (1, [])


def test_compare_without_branch_or_project():
    docs = {"items/a.yaml": _doc("a")}
    r = _compare(docs, FakeGitLab())
    assert (r["status"], r["exists"], r["head"], [e["side"] for e in r["entries"]]) == ("ok", False, None, ["export"])
    r = _compare(docs, FakeGitLab(project=False))
    assert r["status"] == "error" and "프로젝트" in r["detail"] and r["entries"] == []
    assert _compare(docs, FakeGitLab(), cfg={**_cfg(), "enabled": False})["status"] == "disabled"
    assert "브랜치 이름이 같습니다" in _compare(docs, FakeGitLab(), others=["prod a", "///"])["detail"]


@pytest.mark.parametrize("pep,git,base,side,op", [
    ("2", "1", "1", "export", "edit"), ("1", "2", "1", "import", "edit"), ("2", "3", "1", "conflict", "edit"),
    ("2", "1", None, "conflict", "edit"), ("1", None, None, "export", "add"), (None, "1", None, "import", "add"),
    (None, "1", "1", "export", "delete"), ("1", None, "1", "import", "delete"),
    ("2", None, "1", "conflict", "add"), (None, "2", "1", "conflict", "delete"),
])
def test_direction_follows_what_changed_since_the_last_sync(pep, git, base, side, op):
    docs = {"items/a.yaml": _doc("a", expected=pep)} if pep else {}
    gl = FakeGitLab({"inspector/items/a.yaml": _doc("a", expected=git).text} if git else {})
    sync = GC.Sync(base={"items/a.yaml": _doc("a", expected=base).text} if base else {})
    (e,) = _compare(docs, gl, sync=sync)["entries"]
    assert (e["side"], e["op"]) == (side, op)
    if side == "import" and op == "edit":
        assert e["summary"] == "기준값 1 → 2" and "+expected: '2'" in e["diff"]


def test_missing_branch_forgets_the_old_sync():
    """지워진 브랜치를 「GitLab 에서 모두 삭제」로 읽지 않는다."""
    doc = _doc("a")
    sync = GC.Sync(base={"items/a.yaml": doc.text})
    assert _compare({"items/a.yaml": doc}, FakeGitLab(), sync=sync)["entries"][0]["side"] == "export"
    assert sync.learned == {"items/a.yaml": None}


def test_secret_lines():
    for bad in ("mysql -pSecret1", 'password = "hunter22"', "DB_PASS=abc ./x", "a: glpat-abcdefghijklmn", "-----BEGIN RSA PRIVATE KEY-----"):
        assert F.secret_lines(f"key: a\n{bad}\n") == [2]
    for ok in ('curl -H "Authorization: Bearer $TOKEN" x', "cmd --token=$(cat f)", "etcdctl --key /etc/x.key", "secret_name: foo"):
        assert F.secret_lines(ok) == []
    assert not any(F.secret_lines(F.dump(F._item(it))) for it in CAT.all_default_items())


# ── MR 만들기 ─────────────────────────────────────────────────────────────────

@pytest.fixture
def exporter(db, cluster):
    """작은 카탈로그로 비교·MR 만들기를 돌린다."""
    GL.save_config(db, {"base_url": BASE, "project": "infra/pep", "token": TOKEN, "enabled": True})
    docs = {f"items/{k}.yaml": _doc(k) for k in ("a", "b")}
    gl = FakeGitLab()

    class Run:
        def load(self):
            return asyncio.run(GC.load(db, db.get(Cluster, cluster.id), transport=gl.transport)).out

        def send(self, paths, out=None, **kw):
            out = out or self.load()
            revs = {e["path"]: e["rev"] for e in out["entries"] if e["path"] in paths}
            return asyncio.run(GE.create_request(db, db.get(Cluster, cluster.id), transport=gl.transport, **{
                "username": "op", "title": "점검", "note": "", "head": out["head"], "revs": revs, **kw}))

    run = Run()
    run.docs, run.gl, run.branch = docs, gl, GL.branch_for(_cfg(), cluster.name)
    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(F, "local_docs", lambda *_a: dict(docs))
        yield run


def test_first_export_merge_and_direction(exporter):
    x, A, B = exporter, "items/a.yaml", "items/b.yaml"
    sent = x.send([A, B], note="메모\n/merge\n@all")
    mr = x.gl.mrs[sent["iid"]]
    assert mr["target_branch"] == x.branch and x.gl.branches[x.branch] == {}     # 클러스터 브랜치에는 직접 쓰지 않는다
    assert x.gl.branches[mr["source_branch"]] == _files(x.docs)
    assert not any(line.startswith(("/", "@")) for line in mr["description"].splitlines())
    out = x.load()
    assert [(e["side"], e["request"]["iid"], e["request"]["stale"]) for e in out["entries"]] == [("export", 1, False)] * 2

    # 병합을 기다리는 동안 PEP 에서 b 를 또 고쳤다 — 병합 뒤에는 그 차이만 내보낼 것으로 남는다.
    x.docs[B] = _doc("b", expected="90")
    assert {e["path"]: e["request"]["stale"] for e in x.load()["entries"]} == {A: False, B: True}
    x.gl.merge(1)
    out = x.load()
    assert [(e["path"], e["side"], e["summary"], e["request"]) for e in out["entries"]] == [(B, "export", "기준값 85 → 90", None)]
    assert (out["requests"][0]["state"], out["requests"][0]["closed_at"]) == ("merged", "2026-12-23T03:00:00")

    # GitLab 에서만 a 를 고치면 가져올 것이고, 내보낼 수 없다.
    x.gl.branches[x.branch][f"inspector/{A}"] = _doc("a", expected="70").text
    out = x.load()
    assert {e["path"]: e["side"] for e in out["entries"]} == {A: "import", B: "export"}
    with pytest.raises(GC.RejectedError):
        x.send([A], out)
    # 양쪽을 다르게 고치면 충돌 — 고르면 PEP 값으로 올린다. PEP 에서 지운 것은 삭제로 올라간다.
    x.docs[A] = _doc("a", expected="60")
    del x.docs[B]
    out = x.load()
    assert {e["path"]: (e["side"], e["op"]) for e in out["entries"]} == {A: ("conflict", "edit"), B: ("export", "delete")}
    x.gl.merge(x.send([A, B], out)["iid"])
    assert x.load()["entries"] == [] and x.gl.branches[x.branch] == _files(x.docs)


def test_export_refuses_what_changed_after_the_screen_was_read(exporter):
    x, A = exporter, "items/a.yaml"
    out = x.load()
    x.docs[A] = _doc("a", expected="1")
    with pytest.raises(GC.StaleError):
        x.send([A], out)
    out = x.load()
    x.gl.branches[x.branch] = {}
    with pytest.raises(GC.StaleError):
        x.send([A], out)
    assert not x.gl.mrs


def test_export_blocks_secrets_and_cleans_up_after_failure(exporter):
    x, A = exporter, "items/a.yaml"
    x.docs[A] = _doc("a", spec={"command": "mysql -pSecret1"})
    with pytest.raises(GC.RejectedError, match="비밀값"):
        x.send([A])
    assert all(q.method == "GET" for q in x.gl.seen)
    path = "/merge_requests"
    x.gl.fail["POST", path] = httpx.Response(409, json={"message": ["Another open merge request already exists"]})
    with pytest.raises(GL.GitLabError, match="Another open"):
        x.send(["items/b.yaml"])
    assert set(x.gl.branches) == {"main", x.branch} and x.load()["requests"] == []
    x.gl.fail["POST", "/repository/commits"] = httpx.Response(403, json={"message": "insufficient_scope"})
    with pytest.raises(GL.GitLabError, match="api 범위"):
        x.send(["items/b.yaml"])


def test_empty_repository_names_the_reason(exporter):
    exporter.gl.default = None
    with pytest.raises(GL.GitLabError, match="비어"):
        exporter.send(["items/a.yaml"])


def test_changed_target_drops_old_records(db, exporter):
    exporter.gl.merge(exporter.send(["items/a.yaml"])["iid"])
    assert exporter.load()["requests"]
    GL.save_config(db, {"path": "other"})
    out = exporter.load()
    assert out["requests"] == [] and [e["side"] for e in out["entries"]] == ["export", "export"]


# ── 가져오기 ──────────────────────────────────────────────────────────────────

ADMIN, OPERATOR = NS(username="adm", role="admin"), NS(username="op", role="operator")


@pytest.fixture
def importer(db, cluster):
    """카탈로그 전체를 내보내 병합한 상태에서 시작한다. 다른 클러스터는 바뀌지 않아야 한다."""
    CAT.ensure_seeded(db)
    other = Cluster(name=f"gl-other-{uuid.uuid4().hex[:8]}", api_endpoint="https://x", operation_level="dev")
    # 이 테스트가 고치는 공용 항목 — 나머지 테스트에 영향이 없게 따로 만든다.
    db.add_all([other, InspectorGroup(key="gltest", name="시험", sort_order=900)])
    for key, spec, extra in (("gltest.cmd", {"command": "cat /proc/loadavg"}, {"op": "le", "expected": "85"}),
                             ("gltest.py", {"builtin": "inspector.schedule", "params": {"n": 1}}, {"target": "cluster"})):
        db.add(InspectorItem(key=key, title=key, area="linux" if "cmd" in key else "k8s", groups=["gltest"], spec=spec,
                             executor="python" if "builtin" in spec else "bash", **extra))
    db.commit()
    GL.save_config(db, {"base_url": BASE, "project": "infra/pep", "token": TOKEN, "enabled": True})
    branch, other_id = GL.branch_for(_cfg(), cluster.name), other.id
    gl = FakeGitLab(_files(F.local_docs(db, cluster)), branch=branch)

    class Run:
        def file(self, path, change=None, **kw):
            """브랜치의 파일을 고친다. ``change=None`` 이고 ``kw`` 도 없으면 지운다."""
            key = f"inspector/{path}"
            if not change and not kw:
                del gl.branches[branch][key]
                return
            data = F.parse(path, gl.branches[branch][key].encode()).data if key in gl.branches[branch] else {}
            gl.branches[branch][key] = F.dump({**data, **(change or {}), **kw})

        def load(self, user=ADMIN):
            return asyncio.run(GI.status(db, db.get(Cluster, cluster.id), user, transport=gl.transport))

        def apply(self, *paths, user=ADMIN, out=None):
            out = out or self.load(user)
            revs = {e["path"]: e["rev"] for e in out["entries"] if not paths or e["path"] in paths}
            return asyncio.run(GI.apply(db, db.get(Cluster, cluster.id), user, head=out["head"], revs=revs, transport=gl.transport))

        def blocked(self, user=ADMIN):
            return {e["path"]: e["blocked"] for e in self.load(user)["entries"]}

        def others(self):
            db.expire_all()
            return {p: d.text for p, d in F.local_docs(db, db.get(Cluster, other_id)).items()}

    run = Run()
    run.gl, run.branch, run.id = gl, branch, cluster.id
    assert run.load()["entries"] == []
    before = run.others()
    yield run
    assert run.others() == before
    db.delete(db.get(Cluster, other_id))
    db.commit()


def test_import_changes_only_this_cluster(db, importer):
    x = importer
    db.add_all([InspectorSchedule(cluster_id=x.id, group_key="gltest", cron="0 1 * * *", encrypted_password="enc", ssh_username="root"),
                InspectorSchedule(cluster_id=x.id, group_key="day2", cron="0 2 * * *")])
    db.commit()
    x.gl.branches[x.branch] = _files(F.local_docs(db, db.get(Cluster, x.id)))
    x.load()
    x.file("items/gltest.cmd.yaml", expected="70", hint="GitLab 에서")
    x.file("items/gltest.py.yaml", spec={"builtin": "inspector.schedule", "params": {"n": 5}})
    x.file("items/gltest.new.yaml", key="gltest.new", title="새 항목", area="linux", executor="bash", spec={"command": "uptime"},
           op="not_empty", groups=["gltest2"])
    x.file("groups/gltest2.yaml", key="gltest2", name="새 그룹")
    x.file("groups/gltest.yaml", name="바뀐 이름")
    x.file("cluster.yaml", region="평촌")
    x.gl.branches[x.branch]["inspector/schedules.yaml"] = "gltest: {cron: '*/30 * * * *', affects_status: false}\n"
    out = x.load(OPERATOR)
    assert {e["side"] for e in out["entries"]} == {"import"} and [e["blocked"] for e in out["entries"] if e["blocked"]] == []
    assert x.apply(user=OPERATOR, out=out)["files"] == 7
    assert x.load()["entries"] == []

    items = {it.key: it for it in OV.cluster_items(db, x.id)}
    assert (items["gltest.cmd"].expected, items["gltest.new"].cluster_ids) == ("70", [str(x.id)])
    own = OV.load(db, x.id)
    assert own["item", "gltest.cmd"].patch == {"expected": "70", "hint": "GitLab 에서"}
    # 내장 점검의 기준값은 원래 자리(클러스터별 값)에 들어간다.
    assert ("item", "gltest.py") not in own
    assert CAT.cluster_params(items["gltest.py"].spec, x.id) == {"n": 5}
    assert own["group", "gltest"].patch == {"name": "바뀐 이름"} and db.get(Cluster, x.id).region == "평촌"
    (sch,) = db.query(InspectorSchedule).filter(InspectorSchedule.cluster_id == x.id)
    assert (sch.cron, sch.affects_status, sch.ssh_username, sch.encrypted_password) == ("*/30 * * * *", False, "root", "enc")

    # 공용 값과 같게 되돌리면 덮어쓴 값이 사라진다.
    x.file("items/gltest.cmd.yaml", expected="85", hint="")
    x.file("groups/gltest.yaml", name="시험")
    x.file("items/gltest.py.yaml", spec={"builtin": "inspector.schedule", "params": {"n": 1}})
    x.apply()
    assert OV.load(db, x.id) == {} and "cluster_params" not in db.query(InspectorItem).filter_by(key="gltest.py").one().spec


def test_cluster_items_api(db, importer, monkeypatch):
    from fastapi.testclient import TestClient

    from app.auth.deps import get_current_user
    from app.main import app
    from app.services.inspector import executors as EX
    from app.services.inspector import service as SVC

    x, user = importer, NS(id=uuid.uuid4(), username="op", role="operator", display_name="op")
    app.dependency_overrides[get_current_user] = lambda: user
    try:
        c, root = TestClient(app), f"/api/v1/inspector/clusters/{x.id}"

        def item(key="gltest.cmd"):
            return next(i for i in c.get(f"{root}/items").json()["items"] if i["key"] == key)

        body = {k: v for k, v in item().items() if k in GI.ItemBody.model_fields}
        assert item()["own"] is None and c.delete(f"{root}/overrides/item/gltest.cmd").status_code == 404
        r = c.put(f"{root}/items/gltest.cmd", json={**body, "expected": "42"})
        assert r.status_code == 200 and r.json()["item"]["own"] == {"fields": ["기준값"], "removed": False}
        assert c.put(f"{root}/items/gltest.cmd", json={**body, "spec": {"command": "reboot"}}).status_code == 422
        # 실행도 이 클러스터의 값으로 판정한다.
        monkeypatch.setitem(EX.RUNNERS, "bash", lambda ctx, items: {it.key: [{"name": "n1", "raw": "50", "rc": 0}] for it in items})
        cluster = db.get(Cluster, x.id)
        run = SVC.create_run(db, cluster, ["gltest"], SVC.resolve(db, cluster, ["gltest"], ["gltest.cmd"]), "op", {})
        SVC.run_sync(db, run.id, None, lambda _ev: None)
        db.refresh(run)
        assert [(r["key"], r["status"]) for r in run.results] == [("gltest.cmd", "fail")]

        # 내장 점검의 이 클러스터 기준값은 이름을 따로 고쳐도 남는다.
        x.file("items/gltest.py.yaml", spec={"builtin": "inspector.schedule", "params": {"n": 5}})
        x.apply("items/gltest.py.yaml")
        py = {k: v for k, v in item("gltest.py").items() if k in GI.ItemBody.model_fields}
        r = c.put(f"{root}/items/gltest.py", json={**py, "title": "따로"})
        assert r.json()["item"]["own"]["fields"] == ["이름"] and item("gltest.py")["spec"]["params"] == {"n": 5}

        # 이 클러스터만 그룹이 다른 항목은 그룹을 고쳐도 공용 값이 그대로다.
        c.put(f"{root}/items/gltest.cmd", json={**body, "groups": []})
        r = c.put("/api/v1/inspector/groups/gltest", json={"name": "시험", "item_keys": ["gltest.cmd", "gltest.py"], "cluster_id": str(x.id)})
        assert r.status_code == 200 and item()["groups"] == ["gltest"]
        assert c.delete(f"{root}/overrides/item/gltest.cmd").status_code == 200
        assert item()["own"] is None and item()["expected"] == "85"
        user.role = "viewer"
        assert c.put(f"{root}/items/gltest.cmd", json=body).status_code == 403
        assert c.post(f"{root}/git/apply", json={"head": "x", "files": [{"path": "a", "rev": ""}]}).status_code == 403
    finally:
        app.dependency_overrides.pop(get_current_user, None)


def test_import_removes_only_from_this_cluster(db, importer):
    x = importer
    for path in ("items/gltest.cmd.yaml", "items/gltest.py.yaml", "groups/gltest.yaml"):
        x.file(path)
    # 그룹만 지우면 그 그룹을 쓰는 항목이 남는다.
    with pytest.raises(GC.RejectedError, match="그룹 gltest 이 없습니다"):
        x.apply("groups/gltest.yaml")
    assert OV.load(db, x.id) == {}
    x.apply()
    assert x.load()["entries"] == [] and {k for k, o in OV.load(db, x.id).items() if o.removed} == {
        ("item", "gltest.cmd"), ("item", "gltest.py"), ("group", "gltest")}
    # 뺀 항목은 단계 현황에서도 세지 않는다.
    for key in ("gltest.cmd", "gltest.py"):
        db.query(InspectorItem).filter_by(key=key).one().groups = ["gltest", "day1"]
    db.commit()
    stage = {c["id"]: c["stages"]["day1"]["total"] for c in LC.overview(db, db.query(Cluster).all())["clusters"]}
    assert max(stage.values()) - stage[str(x.id)] == 2
    for key in ("gltest.cmd", "gltest.py"):
        db.query(InspectorItem).filter_by(key=key).one().groups = ["gltest"]
    db.commit()
    # 다시 넣으면 쓰는 상태로 돌아온다.
    x.file("groups/gltest.yaml", key="gltest", name="시험", order=900)
    x.file("items/gltest.cmd.yaml", key="gltest.cmd", title="gltest.cmd", area="linux", executor="bash", op="le", expected="85",
           spec={"command": "cat /proc/loadavg"}, groups=["gltest"])
    x.apply()
    assert set(OV.load(db, x.id)) == {("item", "gltest.py")}


def test_conflict_can_take_the_gitlab_value(db, importer):
    x, A = importer, "items/gltest.cmd.yaml"
    x.file(A, expected="70")
    db.add(InspectorOverride(cluster_id=x.id, kind="item", key="gltest.cmd", patch={"expected": "60"}))
    db.commit()
    (e,) = x.load()["entries"]
    assert (e["side"], e["summary"], e["apply"]) == ("conflict", "기준값 70 → 60", {"op": "edit", "summary": "기준값 60 → 70"})
    x.apply(A)
    assert x.load()["entries"] == [] and OV.load(db, x.id)["item", "gltest.cmd"].patch == {"expected": "70"}
    # PEP 에서만 바뀐 것은 가져오지 않는다. 화면에서 본 뒤 바뀌었으면 거절한다.
    OV.load(db, x.id)["item", "gltest.cmd"].patch = {"expected": "50"}
    db.commit()
    with pytest.raises(GC.RejectedError, match="PEP 에서만"):
        x.apply(A)
    x.file(A, expected="40")
    out = x.load()
    x.file(A, expected="41")
    with pytest.raises(GC.StaleError):
        x.apply(A, out=out)
    out = x.load()
    OV.load(db, x.id)["item", "gltest.cmd"].patch = {"expected": "51"}
    db.commit()
    with pytest.raises(GC.StaleError):
        x.apply(A, out=out)


@pytest.mark.parametrize("path,change,reason", [
    ("items/gltest.cmd.yaml", {"spec": {"command": "rm -rf /"}}, "조회 전용이 아닌"),
    ("items/gltest.cmd.yaml", {"spec": {"command": "true", "cmd": "x"}}, "없는 칸: cmd"),
    ("items/gltest.cmd.yaml", {"severity": "critical"}, "심각도"),
    ("items/gltest.cmd.yaml", {"title": "가" * 300}, "이름 값이 올바르지 않음"),
    ("items/gltest.cmd.yaml", {"groups": ["nope"]}, "그룹"),
    ("groups/gltest.yaml", {"order": "x"}, "순서 값이 올바르지 않음"),
    ("cluster.yaml", {"name": "renamed"}, "이름은 GitLab 에서"),
])
def test_import_blocks_bad_files(importer, path, change, reason):
    importer.file(path, change)
    assert reason in importer.blocked()[path]
    with pytest.raises(GC.RejectedError, match=reason):
        importer.apply(path)


def test_import_keeps_admin_only_changes(db, importer):
    x = importer
    code = "def check(ctx):\n    return []\n"
    x.file("items/gltest.cmd.yaml", executor="python", target="cluster", spec={"source": code})
    x.file("cluster.yaml", operation_level="production")
    x.file("groups/day1.yaml")
    x.file("schedules.yaml", {"day1": {"cron": "* * * * *"}})
    got = x.blocked(OPERATOR)
    assert "관리자만" in got["items/gltest.cmd.yaml"] and "관리자만" in got["cluster.yaml"]
    assert "DAY 단계" in got["groups/day1.yaml"] and got["schedules.yaml"]
    got = x.blocked()
    assert "관리자만" not in (got["items/gltest.cmd.yaml"] or "") and got["cluster.yaml"] is None
    with pytest.raises(GC.RejectedError, match="관리자만"):
        x.apply("cluster.yaml", user=OPERATOR)


# ── 버전·되돌리기 ─────────────────────────────────────────────────────────────

def test_versions_and_rollback(db, importer):
    x, A = importer, "items/gltest.cmd.yaml"

    def run(fn, *a, **kw):
        return asyncio.run(fn(db, db.get(Cluster, x.id), *a, transport=x.gl.transport, **kw))

    x.file(A, expected="70")
    x.apply()
    OV.load(db, x.id)["item", "gltest.cmd"].patch = {"expected": "60"}
    db.commit()
    out = x.load()
    sent = run(GE.create_request, username="op", title="기준값 60", note="", head=out["head"], revs={A: out["entries"][0]["rev"]})
    x.gl.merge(sent["iid"])
    assert x.load()["entries"] == []

    x.gl.page = 2
    vs = run(GV.versions)
    assert [(v["number"], v["title"], v["request"]) for v in vs["items"]] == [(3, "기준값 60", 1), (2, "t", None), (1, "t", None)]
    v3, v2, v1 = (v["sha"] for v in vs["items"])
    changed = run(GV.version_changes, v3, "prev")["files"]
    assert [(f["path"], f["op"], f["summary"]) for f in changed] == [(A, "edit", "기준값 70 → 60")]
    assert run(GV.version_changes, v1, "head")["files"][0]["summary"] == "기준값 60 → 85"
    assert run(GV.version_changes, v3, "head")["files"] == []
    assert {f["op"] for f in run(GV.version_changes, v1, "prev")["files"]} == {"add"}

    # 다른 브랜치의 커밋 id 로는 내용을 볼 수 없다.
    x.gl.branches["cluster/secret"] = {"inspector/items/z.yaml": "key: z"}
    with pytest.raises(GC.RejectedError, match="이 클러스터의 버전"):
        run(GV.version_changes, x.gl.head("cluster/secret"), "prev")

    back = {"username": "op", "title": "v1 으로", "note": "", "head": vs["head"]}
    with pytest.raises(GC.StaleError):
        run(GV.rollback, v1, **{**back, "head": v2})
    with pytest.raises(GC.RejectedError, match="같은 버전"):
        run(GV.rollback, v3, **back)
    mr = run(GV.rollback, v1, **back)
    assert mr["files"] == 1 and x.load()["requests"][0]["kind"] == "rollback"
    x.gl.merge(mr["iid"])
    # 병합해도 PEP 값은 그대로다 — 가져오기에서 적용해야 되돌아간다.
    (e,) = x.load()["entries"]
    assert (e["side"], e["summary"]) == ("import", "기준값 60 → 85")
    x.apply()
    assert OV.load(db, x.id) == {} and len(run(GV.versions)["items"]) == 4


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
        body = {"title": "t", "files": [{"path": "items/a.yaml", "rev": "x"}]}
        assert c.post(f"/api/v1/inspector/clusters/{cluster.id}/git/requests", json=body).status_code == 502
        assert c.post(f"/api/v1/inspector/clusters/{cluster.id}/git/requests", json={**body, "title": " "}).status_code == 422
        app.dependency_overrides[get_current_user] = lambda: NS(id=uuid.uuid4(), username="v", role="viewer", display_name="v")
        assert c.post(f"/api/v1/inspector/clusters/{cluster.id}/git/requests", json=body).status_code == 403
    finally:
        app.dependency_overrides.pop(get_current_user, None)
