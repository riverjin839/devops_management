"""GitLab 동기화(D-321) — 파일 변환, 3방향 비교, MR·승인·가져오기·롤백. GitLab 은 가짜 서버(``fake_gitlab``)다."""
from __future__ import annotations

import uuid
from datetime import datetime
from types import SimpleNamespace as NS

import pytest
import yaml

from app.models.app_setting import AppSetting
from app.models.cluster import Cluster
from app.models.cluster_definition import ClusterDefinitionOverride as Override
from app.models.gitlab_sync import GitlabSyncState
from app.models.inspector import InspectorSchedule
from app.services import secret_box
from app.services.gitlab_sync import files as F
from app.services.gitlab_sync import service as svc
from app.services.gitlab_sync import settings as ST
from app.services.gitlab_sync.client import Gitlab
from app.services.inspector import catalog as CAT
from app.services.node_metrics import service as NM

from .fake_gitlab import FakeGitlab

ALL = list(ST.TARGETS)
MEM, ITEM = "metrics/defs/memory_used_percent.yaml", "inspector/items/os.swap_off.yaml"


@pytest.fixture
def db():
    from app.database import Base, SessionLocal, engine
    from app.main import _ensure_pgvector_extension

    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    s = SessionLocal()
    CAT.seed_defaults(s)
    NM.seed(s)
    yield s
    s.rollback()
    s.query(AppSetting).filter(AppSetting.key == ST.SETTINGS_KEY).delete()
    s.commit()
    s.close()


@pytest.fixture
def pair(db):
    rows = [Cluster(name=f"gl {uuid.uuid4().hex[:6]} 서울", api_endpoint="https://127.0.0.1:65535") for _ in range(2)]
    db.add_all(rows)
    db.flush()
    db.add(InspectorSchedule(cluster_id=rows[0].id, group_key="regular", cron="15 9 * * *", encrypted_password="v1:x"))
    db.commit()
    yield rows
    db.rollback()
    db.query(Cluster).filter(Cluster.id.in_([c.id for c in rows])).delete()
    db.commit()


@pytest.fixture
def lab(db, monkeypatch):
    fake = FakeGitlab()
    db.add(AppSetting(key=ST.SETTINGS_KEY, value={**ST.DEFAULTS, "url": "https://gitlab.test", "project": "platform/pep-config",
                                                  "token_encrypted": secret_box.encrypt("glpat-good")}))
    db.commit()
    make = lambda cfg: Gitlab(cfg, fake.transport())  # noqa: E731
    monkeypatch.setattr("app.routers.gitlab_sync.connect", make)
    monkeypatch.setattr("app.services.gitlab_sync.service.Gitlab", make)
    return fake


@pytest.fixture
def api(pair):
    """(역할) → 첫 클러스터용 호출. 실패하면 바로 드러나게 상태 코드를 확인한다."""
    from fastapi.testclient import TestClient

    from app.auth.deps import get_current_user
    from app.main import app

    client = TestClient(app)

    def call(role, method, path, code=200, **json):
        app.dependency_overrides[get_current_user] = lambda: NS(id=uuid.uuid4(), username=f"{role}-user", role=role, display_name=role)
        r = client.request(method, f"/api/v1/gitlab-sync/clusters/{pair[0].id}/{path}", **({"json": json} if json else {}))
        assert r.status_code == code, r.text
        return r.json() if r.content else None

    yield call
    app.dependency_overrides.pop(get_current_user, None)


@pytest.fixture
def linked(db, pair, lab, api):
    """브랜치를 만든 첫 클러스터."""
    api("admin", "POST", "branch")
    db.expire_all()
    return NS(cluster=pair[0], branch=db.get(GitlabSyncState, pair[0].id).branch)


def edit(text: str, **values) -> str:
    return yaml.safe_dump({**yaml.safe_load(text), **values}, allow_unicode=True)


def mem(db, cluster):
    return next(m for m in NM.cluster_metrics(db, cluster.id) if m["key"] == "memory_used_percent")


def set_warn(db, cluster, warn, crit=95.0):
    m = mem(db, cluster)
    NM.save_cluster_metric(db, cluster.id, m["key"], {**{c: m[c] for c in (*NM.METRIC_COLUMNS, "seq")}, "warn": warn, "crit": crit}, "op1")
    db.commit()


def human_mr(lab, branch, files, approve="lead"):
    """사람이 GitLab 에서 직접 고쳐 병합한 MR."""
    lab.write("edit", files, "직접 수정", parent=lab.branches[branch])
    mr = lab.open("edit", branch, "기준 조정", author="dev")
    if approve:
        lab.approve(mr["iid"], approve)
    lab.merge(mr["iid"])
    return mr


# ── 파일 ─────────────────────────────────────────────────────────────────────

def test_nested_key_order_does_not_show_up_as_a_change(db, pair):
    """차이는 JSONB 로 저장돼 안쪽 키 순서가 바뀐다 — 기준값만 고쳤으면 그 줄만 달라야 한다."""
    path = "metrics/defs/oom_kills.yaml"
    before = F.text_of(path, F.export(db, pair[0].id, ALL)[path].obj)
    own = next(m for m in NM.cluster_metrics(db, pair[0].id) if m["key"] == "oom_kills")
    db.add(Override(cluster_id=pair[0].id, kind="metric", key="oom_kills", mode="patch",
                    patch={"crit": 5, "fields": [dict(reversed(list(f.items()))) for f in own["fields"]]}))
    db.commit()
    after = F.text_of(path, F.export(db, pair[0].id, ALL)[path].obj)
    assert before.replace("crit: null", "crit: 5") == after


def test_every_default_survives_the_round_trip(db, pair):
    entries = F.export(db, pair[0].id, ALL)
    assert {p.rsplit("/", 1)[0] for p in entries} == set(F.KINDS)
    for path, e in entries.items():
        assert F.split(path) and F.parse(path, F.text_of(path, e.obj), None) == e.obj, path
    assert not any("ssh" in F.text_of(p, e.obj).lower() for p, e in entries.items() if "/schedules/" in p)


@pytest.mark.parametrize("text, why", [
    ("key: other\nname: x\ncron: '0 9 * * *'\n", "파일 이름과 key"),
    ("key: regular\ncron: '0 9 * * *'\nssh_password: x\n", "모르는 값: ssh_password"),
    ("key: regular\ncron: 5\n", "따옴표"),
    ("key: regular\ncron: a\ncron: b\n", "두 번"),
    ("a: &x [1]\ncron: *x\n", "별칭"),
    ("key: [", "YAML 문법"),
    ("- a\n", "모양이 아닙니다"),
    ("key: regular\n", "빠졌습니다"),
])
def test_bad_files_say_why(text, why):
    with pytest.raises(F.FileError, match=why):
        F.parse("inspector/schedules/regular.yaml", text, None)


def test_paths_outside_the_layout_are_not_ours():
    assert not any(map(F.split, ("inspector/items/../x.yaml", "metrics/defs/A.yaml", "metrics/defs/a.yml", "README.md", "metrics/defs/a/b.yaml")))


# ── 브랜치·내보내기 ───────────────────────────────────────────────────────────

def test_branch_holds_everything_and_is_protected(db, linked, lab, api):
    files = lab.files(linked.branch)
    assert linked.branch.startswith("cluster/gl-") and linked.branch in lab.protected
    assert set(files) == {*F.export(db, linked.cluster.id, ALL), "pep.yaml"}
    assert api("viewer", "GET", "changes")["rows"] == []
    api("admin", "POST", "branch", 409)


def test_second_branch_does_not_carry_the_first_clusters_files(db, pair, linked, lab):
    """빈 프로젝트에 처음 만든 브랜치가 기본 브랜치가 된다 — 거기서 갈라져도 내용은 제 것이어야 한다."""
    db.add(Override(cluster_id=pair[1].id, kind="metric", key="memory_used_percent", mode="off", patch={}))
    db.commit()
    with svc.Gitlab(ST.get_settings(db)) as gl:
        out = svc.create_branch(db, gl, ST.get_settings(db), pair[1], "admin")
    files = lab.files(out["branch"])
    assert MEM not in files and "inspector/schedules/regular.yaml" not in files
    assert yaml.safe_load(files["pep.yaml"])["cluster"]["id"] == str(pair[1].id)


def test_export_mr_then_merge_is_in_sync(db, linked, lab, api):
    set_warn(db, linked.cluster, 70)
    c = api("operator", "GET", "changes")
    [row] = c["rows"]
    assert (row["path"], row["dir"], row["updated_by"], row["mr"]) == (MEM, "out", "op1", None)
    assert "→ 70" in row["summary"] and ["+", "warn: 70"] in [ln[:2] for ln in row["diffs"][0]["lines"]]
    api("viewer", "POST", "export", 403, paths=[MEM], head=c["head"])
    mr = api("operator", "POST", "export", paths=[MEM], head=c["head"])
    assert not mr["updated"] and "operator-user" in lab.mrs[0]["description"]
    assert api("operator", "GET", "changes")["rows"][0]["mr"] == mr["iid"]
    # 승인 전에 더 고치면 같은 MR 에 더한다
    set_warn(db, linked.cluster, 71)
    assert api("operator", "POST", "export", paths=[MEM], head=c["head"]) == {**mr, "updated": True}
    # 승인된 MR 은 건드리지 않고 새로 만든다
    lab.approve(mr["iid"], "lead")
    set_warn(db, linked.cluster, 72)
    second = api("operator", "POST", "export", paths=[MEM], head=c["head"])
    assert second["iid"] != mr["iid"]
    lab.merge(second["iid"])
    after = api("operator", "GET", "changes")
    assert after["rows"] == [] and after["applied"] == after["head"] == lab.branches[linked.branch]
    # 비교를 본 뒤 Git 이 바뀌었으면 거절
    set_warn(db, linked.cluster, 60)
    assert "바뀌었습니다" in api("operator", "POST", "export", 409, paths=[MEM], head=c["head"])["detail"]


def test_two_merge_requests_in_the_same_second(db, linked, lab, api, monkeypatch):
    class Frozen(datetime):
        @classmethod
        def now(cls, tz=None):
            return cls(2026, 12, 23, 13, 37, 12, tzinfo=tz)

    monkeypatch.setattr("app.services.gitlab_sync.service.datetime", Frozen)
    for warn in (70, 71):
        set_warn(db, linked.cluster, warn)
        mr = api("operator", "POST", "export", paths=[MEM], head=lab.branches[linked.branch])
        lab.approve(mr["iid"], "lead")
    a, b = (m["source_branch"] for m in lab.mrs)
    assert a != b and all("/261223-133712-" in name for name in (a, b))


# ── 안전장치 ─────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("line", [
    "mysql -pSecret1", 'password = "hunter22"', "DB_PASS=abc ./x", "a: glpat-abcdefghijklmn", "-----BEGIN RSA PRIVATE KEY-----",
    "  password: hunter22", "- db_password: hunter22", "api-key: abc123", "  my-api-token: abc123", '{"api-key": "abc123"}', "curl -u admin:hunter22 http://x",
    "secret_key: abc123", "client-secret: abc123", "accessKey: AKIA1234", "apiToken: hunter", "echo 'api-key: abc123' > f", "curl http://x?apikey=abc123",
    "{user: a, password: hunter22}", 'secret_key = "hunter"',
    'curl -H "PRIVATE-TOKEN: abcdef123456" http://x', r'curl -d "{\"password\": \"hunter22\"}" http://x'])
def test_secret_lines_are_found(line):
    assert F.secret_lines(f"key: a\n{line}\n") == [2]


@pytest.mark.parametrize("line", [
    'curl -H "Authorization: Bearer $TOKEN" x', "cmd --token=$(cat f)", "etcdctl --key /etc/x.key", "secret_name: foo", "secret: etcd-certs",
    "secretKey: password", "client-secret: oidc-client", "client-secret: /etc/oidc/secret1", "secret_key: $KEY1", "echo 'api-key: $KEY1' > f",
    "hint: token: 90일마다 바꾼다", "hint: password: required", "http://token:8080/x", "max_tokens: 4096", "grep 'token: ' /var/log/x1",
    "password: null", 'password: "{{ vault_pw }}"', "password: $PW",
    "kubectl --client-key=/etc/k8s/a.key get no", 'curl -H "PRIVATE-TOKEN: $TOKEN" x'])
def test_references_are_not_secrets(line):
    assert F.secret_lines(line) == []


@pytest.mark.parametrize("command", [
    'import x \npassword = "hunter22"', "a: 1 \npassword: hunter22\nb: 2", 'curl\t-d \'{"password": "hunter22"}\' http://x',
    "curl -H 'X-Api-Key: abcdef123456' http://x", "python3 -c \"d = {'password': 'hunter22'}\""])
def test_secret_is_found_in_a_value_yaml_quotes(command):
    text = F.text_of(ITEM, {"spec": {"command": command}})
    assert ("\n  command: \"" in text or "\n  command: '" in text) and F.secret_lines(text) == [3]


def test_defaults_have_no_secrets(db, pair):
    assert [p for p, e in F.export(db, pair[0].id, ALL).items() if F.secret_lines(F.text_of(p, e.obj))] == []


def set_item(db, cluster, **patch):
    db.query(Override).filter_by(cluster_id=cluster.id, kind="item", key="os.swap_off").delete()
    db.add(Override(cluster_id=cluster.id, kind="item", key="os.swap_off", mode="patch", patch=patch))
    db.commit()


def test_secret_is_not_exported(db, linked, lab, api):
    set_warn(db, linked.cluster, 70)
    set_item(db, linked.cluster, spec={"command": "mysql -phunter22 -e 'select 1'"})
    c = api("operator", "GET", "changes")
    rows = {r["path"]: r for r in c["rows"]}
    assert "번째 줄" in rows[ITEM]["secret"] and rows[MEM]["secret"] is None
    before = len(lab.commits)
    for body in ({"paths": [ITEM], "head": c["head"]}, {"paths": [ITEM, MEM], "head": c["head"]}):
        detail = api("operator", "POST", "export", 422, **body)["detail"]
        assert "비밀값" in detail and "hunter22" not in detail
    assert len(lab.commits) == before and lab.mrs == []
    api("operator", "POST", "export", paths=[MEM], head=c["head"])
    assert not any("hunter22" in b for b in lab.blobs.values())


def test_secret_added_after_the_mr_blocks_the_update(db, linked, lab, api):
    """열린 MR 에 더할 때 앞서 올린 항목도 지금 값으로 다시 올라간다 — 고르지 않은 항목이라도 막아야 한다."""
    head = lab.branches[linked.branch]
    set_item(db, linked.cluster, hint="바꿈")
    api("operator", "POST", "export", paths=[ITEM], head=head)
    set_item(db, linked.cluster, spec={"command": "mysql -phunter22"})
    set_warn(db, linked.cluster, 70)
    assert "비밀값" in api("operator", "POST", "export", 422, paths=[MEM], head=head)["detail"]
    assert not any("hunter22" in b for b in lab.blobs.values())


def test_branch_is_not_created_with_a_secret(db, pair, lab, api):
    set_item(db, pair[0], spec={"command": "mysql -phunter22"})
    assert "비밀값" in api("admin", "POST", "branch", 422)["detail"]
    assert lab.branches == {} and db.get(GitlabSyncState, pair[0].id) is None


def test_user_text_cannot_run_gitlab_commands(db, linked, lab, api):
    set_item(db, linked.cluster, title="스왑\n/merge\n@all `x`", expected="0\n/approve")
    api("operator", "POST", "export", paths=[ITEM], head=lab.branches[linked.branch], title="/tag v1\n/merge @all")
    mr = lab.mrs[0]
    message = lab.commits[mr["sha"]]["message"]
    assert mr["title"] == "tag v1 /merge @\u200ball"
    for text in (mr["title"], mr["description"], message):
        assert not any(ln.lstrip().startswith("/") for ln in text.splitlines())
    assert "`스왑 /merge @all 'x': " in mr["description"]


# ── 가져오기 ─────────────────────────────────────────────────────────────────

def test_import_applies_only_to_this_cluster(db, pair, linked, lab, api):
    files = lab.files(linked.branch)
    human_mr(lab, linked.branch, {MEM: edit(files[MEM], warn=61.0), ITEM: edit(files[ITEM], severity="warn")})
    c = api("operator", "GET", "changes")
    assert {(r["path"], r["dir"]) for r in c["rows"]} == {(MEM, "in"), (ITEM, "in")}
    assert "관리자" in api("operator", "POST", "import", 403, paths=[MEM, ITEM], head=c["head"])["detail"]
    db.expire_all()
    assert mem(db, linked.cluster)["warn"] != 61
    api("operator", "POST", "import", paths=[ITEM], head=c["head"])
    api("admin", "POST", "import", paths=[MEM], head=c["head"])
    db.expire_all()
    assert mem(db, linked.cluster)["warn"] == 61 and mem(db, pair[1])["warn"] != 61
    assert {(o.kind, o.key) for o in db.query(Override).filter(Override.cluster_id == linked.cluster.id)} == {("metric", "memory_used_percent"), ("item", "os.swap_off")}
    after = api("operator", "GET", "changes")
    assert after["rows"] == [] and after["applied"] == after["head"]


def test_reformatted_file_is_not_a_change(linked, lab, api):
    human_mr(lab, linked.branch, {MEM: "# 메모\n" + edit(lab.files(linked.branch)[MEM])})
    assert api("viewer", "GET", "changes")["rows"] == []


@pytest.mark.parametrize("approve, ok", [(None, False), ("dev", False), ("lead", True)])
def test_needs_an_approval_from_someone_else(linked, lab, api, approve, ok):
    human_mr(lab, linked.branch, {ITEM: edit(lab.files(linked.branch)[ITEM], hint="바꿈")}, approve)
    c = api("operator", "GET", "changes")
    out = api("admin", "POST", "import", 200 if ok else 409, paths=[ITEM], head=c["head"])
    assert ok or "승인이 모자랍니다(0/1)" in out["detail"]


def test_requester_and_stale_approvals_do_not_count(db, linked, lab, api):
    set_warn(db, linked.cluster, 70)
    c = api("operator", "GET", "changes")
    iid = api("operator", "POST", "export", paths=[MEM], head=c["head"])["iid"]
    lab.approve(iid, "operator-user")
    lab.approve(iid, "lead")
    row = api("viewer", "GET", "merge-requests")["rows"][0]
    assert (row["approvers"], row["author"], row["kind"]) == (["lead"], "operator-user", "내보내기")
    src = lab.mrs[0]["source_branch"]
    lab.write(src, {ITEM: edit(lab.files(src)[ITEM], hint="승인 뒤 끼워 넣음")}, "추가")
    assert api("viewer", "GET", "merge-requests")["rows"][0]["approvers"] == []


def test_direct_push_is_refused(linked, lab, api):
    lab.write(linked.branch, {ITEM: edit(lab.files(linked.branch)[ITEM], hint="몰래")}, "직접 푸시")
    c = api("operator", "GET", "changes")
    assert "MR 없이" in api("admin", "POST", "import", 409, paths=[ITEM], head=c["head"])["detail"]


def test_import_is_all_or_nothing(db, linked, lab, api):
    files = lab.files(linked.branch)
    human_mr(lab, linked.branch, {MEM: edit(files[MEM], warn=61), ITEM: edit(files[ITEM], spec={"command": "rm -rf /var/lib/etcd"}),
                                  "inspector/groups/day2.yaml": edit(files["inspector/groups/day2.yaml"], items=["no.such"])})
    c = api("operator", "GET", "changes")
    detail = api("admin", "POST", "import", 422, paths=[r["path"] for r in c["rows"]], head=c["head"])["detail"]
    assert "저장하지 않았습니다" in detail and "no.such" in detail
    db.expire_all()
    assert db.query(Override).filter(Override.cluster_id == linked.cluster.id).count() == 0


def test_python_code_needs_an_admin(linked, lab, api):
    new = {"title": "코드", "area": "k8s", "executor": "python", "target": "cluster", "op": "not_empty",
           "spec": {"source": "def check(ctx):\n    return 1\n"}}
    human_mr(lab, linked.branch, {"inspector/items/my.code.yaml": yaml.safe_dump(new, allow_unicode=True)})
    c = api("operator", "GET", "changes")
    assert c["rows"][0]["admin_only"] and c["rows"][0]["summary"] == "추가"
    assert "Python" in api("operator", "POST", "import", 403, paths=["inspector/items/my.code.yaml"], head=c["head"])["detail"]
    api("admin", "POST", "import", paths=["inspector/items/my.code.yaml"], head=c["head"])
    assert api("operator", "GET", "changes")["rows"] == []


def test_removed_file_drops_it_from_this_cluster_only(db, pair, linked, lab, api):
    files = lab.files(linked.branch)
    drop = {ITEM: None, "inspector/schedules/regular.yaml": None}
    for p, t in files.items():
        if p.startswith("inspector/groups/") and "os.swap_off" in yaml.safe_load(t)["items"]:
            drop[p] = edit(t, items=[k for k in yaml.safe_load(t)["items"] if k != "os.swap_off"])
    human_mr(lab, linked.branch, drop)
    c = api("operator", "GET", "changes")
    assert "SSH" in next(r["summary"] for r in c["rows"] if "/schedules/" in r["path"])
    api("operator", "POST", "import", paths=[r["path"] for r in c["rows"]], head=c["head"])
    assert api("operator", "GET", "changes")["rows"] == []
    db.expire_all()
    assert "os.swap_off" not in {i.key for i in CAT.cluster_view(db, linked.cluster.id).items}
    assert "os.swap_off" in {i.key for i in CAT.cluster_view(db, pair[1].id).items}


def test_unreadable_file_is_shown_not_applied(linked, lab, api):
    human_mr(lab, linked.branch, {ITEM: "key: [", "inspector/items/Bad.yaml": "x: 1\n"})
    c = api("operator", "GET", "changes")
    assert "YAML" in c["rows"][0]["error"] and c["ignored"] == ["inspector/items/Bad.yaml"]
    assert "YAML" in api("admin", "POST", "import", 422, paths=[ITEM], head=c["head"])["detail"]


# ── 충돌 ─────────────────────────────────────────────────────────────────────

def test_conflict_must_be_settled(db, linked, lab, api):
    files = lab.files(linked.branch)
    human_mr(lab, linked.branch, {MEM: edit(files[MEM], warn=61)}, approve=None)
    set_warn(db, linked.cluster, 70)
    c = api("operator", "GET", "changes")
    assert c["rows"][0]["dir"] == "both" and [d["label"] for d in c["rows"][0]["diffs"]] == ["PEP", "Git"]
    api("operator", "POST", "export", 409, paths=[MEM], head=c["head"])
    api("operator", "POST", "keep", paths=[MEM], head=c["head"])
    c = api("operator", "GET", "changes")
    assert c["rows"][0]["dir"] == "out" and c["applied"] != c["head"]
    # PEP 값을 남겼다고 승인되지 않은 커밋이 승인된 것이 되지는 않는다
    assert "승인" in api("admin", "POST", "import", 409, paths=[MEM], head=c["head"])["detail"]
    lab.merge(api("operator", "POST", "export", paths=[MEM], head=c["head"])["iid"])
    assert api("operator", "GET", "changes")["rows"] == []
    db.expire_all()
    assert mem(db, linked.cluster)["warn"] == 70


# ── 버전·롤백 ────────────────────────────────────────────────────────────────

def three_versions(db, linked, lab, api):
    for warn in (61, 62):
        human_mr(lab, linked.branch, {MEM: edit(lab.files(linked.branch)[MEM], warn=warn)})
        c = api("operator", "GET", "changes")
        api("admin", "POST", "import", paths=[MEM], head=c["head"])
    v = api("viewer", "GET", "versions")
    assert [(r["version"], r["state"]) for r in v["rows"]] == [(3, "applied"), (2, ""), (1, "")]
    return v


def test_rollback_mr_keeps_history(db, linked, lab, api):
    v = three_versions(db, linked, lab, api)
    detail = api("viewer", "GET", f"versions/{v['rows'][1]['sha']}")
    assert detail["version"] == 2 and [r["path"] for r in detail["rows"]] == [MEM] and detail["pep_changes"] == 1
    out = api("operator", "POST", "rollback", sha=v["rows"][1]["sha"], head=v["head"])
    db.expire_all()
    assert mem(db, linked.cluster)["warn"] == 62      # MR 이 병합되기 전에는 그대로
    lab.approve(out["iid"], "lead")
    lab.merge(out["iid"])
    c = api("operator", "GET", "changes")
    assert c["rows"][0]["dir"] == "in"
    api("admin", "POST", "import", paths=[MEM], head=c["head"])
    db.expire_all()
    assert mem(db, linked.cluster)["warn"] == 61
    assert [r["version"] for r in api("viewer", "GET", "versions")["rows"]] == [4, 3, 2, 1]
    api("operator", "POST", "rollback", 404, sha="0" * 40, head=c["head"])


def test_emergency_applies_first_and_is_not_overwritten(db, linked, lab, api):
    v = three_versions(db, linked, lab, api)
    body = {"sha": v["rows"][2]["sha"], "head": v["head"], "emergency": True}
    api("operator", "POST", "rollback", 403, **body)
    out = api("admin", "POST", "rollback", **body)
    db.expire_all()
    assert out["iid"] and out["applied"] == 1 and mem(db, linked.cluster)["warn"] not in (61, 62)
    ST.set_settings(db, {"auto_import": True})
    db.query(GitlabSyncState).update({"checked_at": None})
    db.commit()
    assert svc.poll(db) == 1
    db.expire_all()
    assert mem(db, linked.cluster)["warn"] not in (61, 62)
    [row] = api("operator", "GET", "changes")["rows"]
    assert (row["dir"], row["mr"]) == ("out", out["iid"])


# ── 자동·장애·설정 ────────────────────────────────────────────────────────────

def test_poll_imports_approved_changes_when_enabled(db, linked, lab, api):
    state = lambda: db.query(GitlabSyncState).filter(GitlabSyncState.cluster_id == linked.cluster.id).populate_existing().one()  # noqa: E731
    due = lambda: (db.query(GitlabSyncState).update({"checked_at": None}), db.commit())  # noqa: E731
    mr = human_mr(lab, linked.branch, {MEM: edit(lab.files(linked.branch)[MEM], warn=61)}, approve=None)
    due()
    svc.poll(db)
    assert state().counts["in"] == 1 and mem(db, linked.cluster)["warn"] != 61
    ST.set_settings(db, {"auto_import": True})
    due()
    svc.poll(db)
    assert "승인" in state().error and mem(db, linked.cluster)["warn"] != 61
    lab.approve(mr["iid"], "lead")
    due()
    svc.poll(db)
    assert state().error is None and mem(db, linked.cluster)["warn"] == 61 and state().applied_sha == lab.branches[linked.branch]
    assert svc.poll(db) == 0      # 주기가 지나지 않았다


def test_gitlab_down_keeps_the_page_up(db, linked, lab, api):
    lab.down = True
    out = api("viewer", "GET", "changes")
    assert "연결할 수 없습니다" in out["error"] and out["rows"] == []
    api("operator", "POST", "export", 502, paths=[MEM], head="x")
    db.query(GitlabSyncState).update({"checked_at": None})
    db.commit()
    svc.poll(db)
    assert "연결할 수 없습니다" in svc.overview(db, [linked.cluster])[0]["error"]


def test_settings_never_return_the_token(db, lab, api, pair):
    from app.main import app
    from fastapi.testclient import TestClient

    api("admin", "GET", "changes")      # 관리자로 전환
    client = TestClient(app)
    url = "/api/v1/gitlab-sync/settings"
    got = client.get(url)
    assert "glpat" not in got.text and "token_encrypted" not in got.text and got.json()["token_saved"]
    assert client.post(f"{url}/test").json() == {"ok": True, "detail": "platform/pep-config", "expires_at": "2027-06-30"}
    body = {k: got.json()[k] for k in ("url", "project", "verify_tls", "ca_cert", "branch", "work_branch", "targets", "approvals", "interval_min")}
    assert "토큰을 다시" in client.put(url, json={**body, "url": "https://other.test"}).json()["detail"]
    assert "토큰을 다시" in client.put(url, json={**body, "verify_tls": False}).json()["detail"]
    assert client.put(url, json={**body, "branch": "cluster"}).status_code == 422
    assert client.put(url, json={**body, "ca_cert": "x"}).status_code == 422
    assert client.put(url, json={**body, "approvals": 2}).json()["approvals"] == 2
    db.expire_all()
    assert secret_box.decrypt(ST.get_settings(db)["token_encrypted"]) == "glpat-good"
    off = client.put(url, json={**body, "verify_tls": False, "token": "glpat-good"})
    assert off.status_code == 200 and client.put(url, json={**body, "verify_tls": False}).status_code == 200
    from app.services.backup_service import SENSITIVE_JSON_KEYS
    assert "token_encrypted" in SENSITIVE_JSON_KEYS["app_settings"]["value"]


def test_foreign_branch_is_refused(db, pair, linked, lab):
    state = db.get(GitlabSyncState, linked.cluster.id)
    db.add(GitlabSyncState(cluster_id=pair[1].id, branch="cluster/other", base={}, counts={}))
    db.commit()
    lab.branches["cluster/other"] = lab.branches[state.branch]
    with svc.Gitlab(ST.get_settings(db)) as gl, pytest.raises(svc.GitlabError, match="다른 클러스터"):
        svc.changes(db, gl, ST.get_settings(db), pair[1])
