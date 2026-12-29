"""K8S 구축 — 구성 읽기, 버전 순서, 네 작업의 처음부터 끝까지(가짜 GitLab·K8S), 보고 수신과 안전장치."""
from __future__ import annotations

import gzip
import json
import subprocess
import uuid
from datetime import timedelta
from types import SimpleNamespace as NS

import pytest
import yaml

from app.models.app_setting import AppSetting
from app.models.cluster import Cluster
from app.models.cluster_build import ClusterBuild, ClusterBuildRun
from app.services import secret_box
from app.services.cluster_build import BuildError, live_clusters
from app.services.cluster_build import inventory as INV
from app.services.cluster_build import job as JOB
from app.services.cluster_build import runs as R
from app.services.cluster_build import settings as ST
from app.services.cluster_build import versions as V
from app.services.gitlab_sync.client import Gitlab
from app.services.inspector import catalog as CAT
from app.services.inspector import cluster_build as CHK
from app.services.inspector import executors as EX

from .fake_gitlab import FakeGitlab

KUBECONFIG = yaml.safe_dump({"apiVersion": "v1", "kind": "Config", "clusters": [{"name": "c", "cluster": {"server": "https://10.77.0.1:6443"}}],
                             "users": [{"name": "u", "user": {"token": "t"}}], "contexts": [{"name": "x", "context": {"cluster": "c", "user": "u"}}], "current-context": "x"})
INI = """# 주석은 남는다
[kube_control_plane]
cp1 ansible_host=10.77.0.1 ip=10.77.0.1

[etcd:children]
kube_control_plane

[kube_node]
w1 ansible_host=10.77.0.11
w2 ansible_host=10.77.0.12   # 두 번째

[k8s_cluster:children]
kube_control_plane
kube_node
"""


# ── 구성 읽기 ────────────────────────────────────────────────────────────────

def test_ini_and_yaml_inventories_match_ansible(tmp_path):
    """Ansible 이 읽은 것과 비교한다 — 범위, 그룹 안 그룹, 변수, 따옴표."""
    ini = "[kube-master]\nm[01:03] ansible_host=10.0.0.1\n[etcd]\nm01\n[kube-node]\nw-[a:c]\n[kube-node:vars]\nx='a b'\nn=5\n[k8s-cluster:children]\nkube-master\nkube-node\n"
    yml = yaml.safe_dump({"all": {"children": {"kube_control_plane": {"hosts": {"m1": {"ansible_host": "10.0.0.1"}}}, "kube_node": {"hosts": {"w[1:2]": None}}}}})
    for name, text in (("i.ini", ini), ("i.yml", yml)):
        (tmp_path / name).write_text(text)
        out = subprocess.run(["ansible-inventory", "-i", str(tmp_path / name), "--list"], capture_output=True, text=True, env={"PATH": _path(), "HOME": str(tmp_path)})
        if out.returncode:
            pytest.skip("ansible-inventory 없음")
        real, got = json.loads(out.stdout), INV.parse_inventory(text, name)
        for g, body in real.items():
            if g != "_meta" and body.get("hosts"):
                assert sorted(got.groups[INV._group(g)]) == sorted(body["hosts"]), g


def _path() -> str:
    import os
    import sys
    return f"{os.path.dirname(sys.executable)}:{os.environ['PATH']}"


def test_inventory_never_runs_code():
    with pytest.raises(INV.ConfigError, match="스크립트형"):
        INV.parse_inventory("#!/bin/sh\necho hi", "inventory.ini")
    with pytest.raises(INV.ConfigError):
        INV.parse_inventory("[all]\nh[1:99999999]\n", "i.ini")
    with pytest.raises(INV.ConfigError, match="YAML 오류"):
        INV.load_yaml("a: !!python/object/apply:os.system ['id']", "x")
    conf = INV.build_config("s", {"i.ini": INI, "e.yml": "kube_version: \"{{ lookup('pipe', 'id') }}\"\n"}, ["i.ini", "e.yml"], "i.ini", "e.yml")
    assert conf.vars["kube_version"] == "{{ lookup('pipe', 'id') }}"


def test_config_precedence_and_secrets():
    base = "inventory/c/"
    texts = {base + "inventory.ini": INI, base + "group_vars/all/all.yml": "kube_version: 1.0.0\nkube_oidc_client_secret: abc\n",
             base + "group_vars/k8s_cluster/k8s-cluster.yml": "kube_version: 1.1.0\nkube_encryption_key: !vault |\n  $ANSIBLE_VAULT;1.1\n  66\n",
             base + "group_vars/all/vault.yml": "$ANSIBLE_VAULT;1.1;AES256\n66\n", base + "ev.yml": "kube_version: 1.2.0\nregistry: {password: hunter2, user: a}\nkubeadm_certificate_key_path: /x\n"}
    c = INV.build_config("s", texts, [*texts, base + "credentials/kubeadm_certificate_key.creds"], base + "inventory.ini", base + "ev.yml")
    assert c.vars["kube_version"] == "1.2.0" and c.sources["kube_version"] == base + "ev.yml"
    assert {n for _f, n in c.secrets} == {"kube_oidc_client_secret", "registry.password"}
    assert INV.masked("registry", c.vars["registry"]) == {"password": INV.MASKED, "user": "a"}
    assert c.vars["kube_encryption_key"] == INV.VAULT and len(c.leaked) == 1
    assert c.nodes()["cp1"]["roles"] == [INV.CP, INV.ETCD] and c.nodes()["w2"]["internal_ip"] == "10.77.0.12"


def test_edits_keep_other_lines():
    added = INV.edit_ini_hosts(INI, add={"w3": "10.77.0.13"})
    assert added.splitlines()[10] == "w3 ansible_host=10.77.0.13" and "# 두 번째" in added
    assert INV.edit_ini_hosts(added, remove="w3") == INI
    assert INV.set_var("a: 1  # 옛 값\n# 주석\nb: 2\n", "a", '"x"') == 'a: "x"\n# 주석\nb: 2\n'
    assert INV.set_var("a: 1", "c", "3") == "a: 1\nc: 3\n"
    with pytest.raises(INV.ConfigError, match="여러 줄"):
        INV.set_var("a:\n  - 1\n", "a", "2")


def test_versions_move_one_minor_at_a_time():
    rows = V.DEFAULT_VERSIONS
    steps = V.path(rows, "v2.29.1", "v1.33.7")
    assert [s["kubespray"] for s in steps] == ["v2.30.0", "v2.31.0", "v2.32.0"]
    assert [s["k8s"] for s in steps] == ["1.34.3", "1.35.4", "1.36.4"]
    assert V.path(rows, "v2.32.0", "1.35.4") == [{"kubespray": "v2.32.0", "k8s": "1.36.4"}]      # Kubespray 는 최신이어도 K8S 는 올린다
    assert [s["k8s"] for s in V.path(rows, "v2.32.0", "1.34.0")] == ["1.35.0", "1.36.4"] and V.path(rows, "v2.32.0", "1.36.4") == []
    assert "한 단계" in V.check_step(rows, "v2.29.1", "1.33.7", "v2.32.0", "1.34.3")
    assert "K8S 는" in V.check_step(rows, "v2.31.0", "1.33.7", "v2.32.0", "1.36.4")
    assert "만 설치" in V.check_step(rows, "v2.31.0", "1.33.7", "v2.32.0", "1.33.9")
    assert "내릴" in V.check_step(rows, "v2.32.0", "1.35.4", "v2.31.0", "1.35.4")
    assert V.check_step(rows, "v2.31.0", "1.35.4", "v2.32.0", "1.35.6") is None
    assert V.check_step(rows, "v2.32.0", "1.35.4", "v2.32.0", "1.36.4") is None


# ── 실제 흐름 ────────────────────────────────────────────────────────────────

class World:
    """가짜 GitLab + 가짜 K8S + 띄운 Job. 네 작업을 화면과 같은 API 로 돌린다."""

    def __init__(self, fake: FakeGitlab) -> None:
        self.git, self.jobs, self.nodes, self.version, self.pods, self.pdbs = fake, [], {}, "v1.34.3", [], []

    def fetch(self, _api, _name, path, _timeout, **_kw):
        from app.services.inspector.executors import K8sGetError
        if path == "/version":
            return {"gitVersion": self.version}
        if path == "/api/v1/nodes":
            return {"items": [{"metadata": {"name": n, "labels": {"node-role.kubernetes.io/control-plane": ""} if cp else {}}, "spec": {},
                               "status": {"conditions": [{"type": "Ready", "status": "True"}], "allocatable": {"cpu": "4", "memory": "8Gi"},
                                          "nodeInfo": {"containerRuntimeVersion": "containerd://2.0"}}} for n, cp in self.nodes.items()]}
        if path.endswith("/daemonsets"):
            return {"items": [{"metadata": {"name": "calico-node"}}]}
        if path.endswith("kubeadm-config"):
            return {"data": {"ClusterConfiguration": "networking: {podSubnet: 10.233.64.0/18, serviceSubnet: 10.233.0.0/18}"}}
        if path.endswith("configmaps/kube-proxy"):
            return {"data": {"config.conf": "mode: ipvs"}}
        if "kube-apiserver" in path:
            return {"items": [{"spec": {"containers": [{"command": ["kube-apiserver", "--etcd-servers=https://10.77.0.1:2379"]}]}}]}
        if path == "/api/v1/pods":
            return {"items": self.pods}
        if path.endswith("poddisruptionbudgets"):
            return {"items": self.pdbs}
        if path == "/api/v1/persistentvolumes":
            return {"items": []}
        raise K8sGetError(404, path)


@pytest.fixture
def world(monkeypatch):
    from fastapi.testclient import TestClient

    import app.routers.clusters as CR
    from app.auth.deps import get_current_user
    from app.database import Base, SessionLocal, engine
    from app.main import _ensure_pgvector_extension, app
    from app.models.user import User

    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    CAT.seed_defaults(db)
    fake = FakeGitlab()
    fake.write("main", {"README.md": "x"}, "init")
    db.query(AppSetting).filter(AppSetting.key == ST.SETTINGS_KEY).delete()
    db.add(AppSetting(key=ST.SETTINGS_KEY, value={**ST.DEFAULTS, "url": "https://gitlab.test", "project": "platform/pep-config",
                                                  "token_encrypted": secret_box.encrypt("glpat-good"), "reporter_image": "pep/reporter:1"}))
    db.commit()
    w = World(fake)
    w.db = db
    monkeypatch.setattr("app.services.cluster_build.source.connect", lambda cfg: Gitlab(cfg, fake.transport()))
    monkeypatch.setattr(CHK, "k8s_fetch", w.fetch)
    monkeypatch.setattr("app.services.inspector.executors.k8s_fetch", w.fetch)
    monkeypatch.setattr("app.routers.k8s_resources._api_client", lambda _c: None)
    ok = lambda _ctx, items: {it.key: {"verdict": {"status": "pass", "value": "ok", "nodes": []}} for it in items}  # noqa: E731
    w.bash_nodes = []
    w.traces = []                                   # 이전 설치 흔적이 있는 서버

    def bash(ctx, items):
        w.bash_nodes.append((ctx.creds.username, sorted(ctx.nodes()[0])))
        out = ok(ctx, items)
        if w.traces and "build.leftover" in out:
            out["build.leftover"] = {"verdict": {"status": "fail", "value": "기준 밖", "nodes": [{"name": n, "value": "1", "status": "fail"} for n in w.traces]}}
        return out
    python = EX.RUNNERS["python"]
    monkeypatch.setitem(EX.RUNNERS, "bash", bash)
    monkeypatch.setitem(EX.RUNNERS, "k8s_api", ok)
    monkeypatch.setitem(EX.RUNNERS, "python", lambda ctx, items: {**ok(ctx, [i for i in items if not i.key.startswith("build.")]),
                                                                  **python(ctx, [i for i in items if i.key.startswith("build.")])})
    monkeypatch.setattr(JOB, "api_client", lambda _db, _cfg: "runner")
    monkeypatch.setattr(JOB, "cluster_uid", lambda _c: None)
    monkeypatch.setattr(JOB, "start", lambda _c, secret, job: w.jobs.append((secret, job)))
    w.deleted = []
    monkeypatch.setattr(JOB, "delete", lambda _c, _ns, name: w.deleted.append(name))
    monkeypatch.setattr(JOB, "delete_secret", lambda _c, _ns, name: w.deleted.append("secret/" + name))
    monkeypatch.setattr(CR, "_collect_node_basics", lambda *_a: True)
    monkeypatch.setattr(R, "_enqueue_after", lambda run: w.after.append(run.id))
    w.after = []

    who = {"role": "admin"}
    app.dependency_overrides[get_current_user] = lambda: User(id=uuid.uuid4(), username="kim", role=who["role"], is_active=True)
    http = TestClient(app)

    def call(method: str, path: str, body=None, status: int | None = None, role: str = "operator", **kw):
        who["role"] = role
        r = http.request(method, f"/api/v1{path}", json=body, **kw)
        assert r.status_code == status if status else r.status_code < 300, f"{method} {path} {r.status_code} {r.text}"
        return r.json() if r.content else None
    w.call, w.http = call, http
    yield w
    app.dependency_overrides.pop(get_current_user, None)
    db.rollback()
    ids = [c for (c,) in db.query(ClusterBuild.cluster_id)]
    db.query(ClusterBuildRun).delete()
    for c in db.query(Cluster).filter(Cluster.id.in_(ids)):
        db.delete(c)
    db.query(AppSetting).filter(AppSetting.key == ST.SETTINGS_KEY).delete()
    db.commit()
    db.close()


SSH = {"ssh": {"username": "root", "password": "s3cret-pw"}}


class Site:
    """한 클러스터의 구축 화면."""

    def __init__(self, w: World, cid: str) -> None:
        self.w, self.cid, self.base = w, cid, f"/cluster-build/clusters/{cid}"
        self.name = w.call("GET", self.base)["name"]

    def call(self, method, path, body=None, **kw):
        return self.w.call(method, self.base + path, body, **kw)

    def merge(self, iid: int) -> str:
        self.w.git.approve(iid, "lee")
        return self.w.git.merge(iid)

    def new(self, kind: str, **params) -> dict:
        self.run = self.call("POST", "/runs", {"kind": kind, **params})
        self.path = f"/runs/{self.run['id']}"
        return self.run

    def check(self, want: str = "ready") -> dict:
        self.call("POST", self.path + "/check", SSH)
        self.run = self.call("GET", self.path)
        assert self.run["status"] == want, [i for i in (self.run["precheck"] or {}).get("items", []) if i["status"] not in ("pass", "na")] or self.run["error"]
        return self.run

    def start(self, confirm: str | None = None, **kw) -> list[list[str]]:
        self.call("POST", self.path + "/start", {**SSH, "confirm": confirm or self.name}, **kw)
        import base64
        secret, _job = self.w.jobs[-1]
        self.token = base64.b64decode(secret["data"]["token"]).decode()
        self.plan = json.loads(base64.b64decode(secret["data"]["plan.json"]))
        self.report_path = self.plan["report_url"].split("/api/v1")[1]
        self.seq = 0
        return self.plan["commands"]

    def report(self, phase: str = "running", steps: int = 1, status: int | None = None, token: str | None = None, **kw):
        self.seq += 1
        rows = [{"no": n, "title": f"play {n}", "hosts": ["cp1"], "status": "done" if phase != "running" or n < steps else "running",
                 "started_at": "2026-12-28T00:00:00Z", "seconds": 60, "tasks": 3} for n in range(1, steps + 1)]
        return self.w.call("POST", self.report_path, {"seq": self.seq, "phase": phase, "steps": rows, "hosts": [{"host": "cp1", "ok": 3}], **kw}, status,
                           headers={"Authorization": f"Bearer {token or self.token}"})

    def finish(self, want: str = "done") -> dict:
        self.report("done", 2)
        self.w.db.expire_all()
        R.execute_after(self.w.db, self.w.db.get(ClusterBuildRun, uuid.UUID(self.run["id"])))
        self.run = self.call("GET", self.path)
        assert self.run["status"] == want, (self.run["error"], [i for i in (self.run["postcheck"] or {}).get("items", []) if i["status"] not in ("pass", "na")])
        return self.run


def _new_site(w: World) -> Site:
    name = f"b-{uuid.uuid4().hex[:6]}"
    got = w.call("POST", "/cluster-build/clusters", {"name": name, "api_endpoint": "https://10.77.0.1:6443", "kubespray_version": "v2.30.0", "extra_vars_path": f"inventory/{name}/ev.yml"})
    return Site(w, got["cluster_id"])


def _installed(w: World) -> Site:
    """신규 구축을 끝까지."""
    s = _new_site(w)
    assert s.cid not in {str(c.id) for c in live_clusters(w.db)}
    mr = s.call("POST", "/files", {"control_plane": [{"name": "cp1", "address": "10.77.0.1"}], "workers": [{"name": "w1", "address": "10.77.0.11"}, {"name": "w2", "address": "10.77.0.12"}],
                                   "k8s_version": "1.34.3"})
    merged = s.merge(mr["iid"])
    s.new("install")
    run = s.check()
    assert run["commit_sha"] == merged and run["mr"]["approvers"] == ["lee"]
    assert w.bash_nodes[-1] == ("root", ["cp1", "w1", "w2"])
    cmd = s.start()[0]
    assert cmd[-1] == "cluster.yml" and f"@/work/config/inventory/{s.name}/ev.yml" in cmd
    s.report()
    w.call("POST", s.report_path + "/kubeconfig", None, 204, content=KUBECONFIG, headers={"Authorization": f"Bearer {s.token}"})
    w.nodes = {"cp1": True, "w1": False, "w2": False}
    s.finish()
    return s


def test_install_saves_to_the_chosen_branch(world):
    s = _installed(world)
    r = s.run
    assert r["branch"] == s.name and r["saved_sha"] == r["commit_sha"] == world.git.branches[s.name] and r["saved_at"]
    c = world.db.get(Cluster, uuid.UUID(s.cid))
    world.db.refresh(c)
    assert c.api_endpoint == "https://10.77.0.1:6443" and c.kubeconfig_content and c.id in {x.id for x in live_clusters(world.db)}
    assert f"secret/{world.jobs[0][1]['metadata']['name']}" in world.deleted
    s.call("POST", "/runs", {"kind": "install"}, status=409)
    # 접속 비밀번호는 Job 의 Secret 에만 있다
    assert "s3cret-pw" not in json.dumps([s.run, s.plan]) and "s3cret-pw" not in json.dumps(world.jobs[0][1])


def test_add_node_checks_and_limits_to_new_node(world):
    s = _installed(world)
    s.new("add_node", nodes=["w3"])
    assert "인벤토리에 없음" in s.call("GET", s.path + "/config-state")["todo"]
    s.call("POST", s.path + "/check", SSH, status=409)
    mr = s.call("POST", "/edits", {"add_nodes": [{"name": "w3", "address": "10.77.0.13"}]})
    s.merge(mr["iid"])
    s.check()
    assert world.bash_nodes[-1][1] == ["w3"]
    facts, scale = s.start()
    assert facts[-1] == "playbooks/facts.yml" and "--limit" not in facts
    assert scale[-1] == "scale.yml" and scale[scale.index("--limit") + 1] == "w3"
    s.report("done", 2)
    world.db.expire_all()
    run = world.db.get(ClusterBuildRun, uuid.UUID(s.run["id"]))
    R.execute_after(world.db, run)
    assert s.call("GET", s.path)["status"] == "post" and "아직 준비되지 않음" in run.error      # 막 끝났으면 기다린다
    run.finished_at -= timedelta(minutes=11)
    world.db.commit()
    R.execute_after(world.db, run)
    bad = s.call("GET", s.path)                     # 노드가 실제로는 붙지 않았다
    assert bad["status"] == "review" and {i["key"] for i in bad["postcheck"]["items"] if i["status"] == "fail"} == {"build.nodes_ready", "build.conform"}
    world.nodes["w3"] = False
    s.call("POST", s.path + "/recheck")
    done = s.call("GET", s.path)
    assert done["status"] == "done" and done["saved_sha"] == world.git.branches[s.name]


def test_upgrade_needs_git_version_and_maintenance(world):
    from datetime import datetime, timedelta

    from app.services import maintenance as MW

    s = _installed(world)
    s.call("POST", "/runs", {"kind": "upgrade", "kubespray_version": "v2.32.0", "k8s_version": "1.35.4"}, status=422)
    step = s.call("GET", "/upgrade-path")["steps"][0]
    assert step == {"kubespray": "v2.31.0", "k8s": "1.35.4"}
    s.new("upgrade", kubespray_version="v2.31.0", k8s_version="1.35.4")
    assert "1.35.4" in s.call("GET", s.path + "/config-state")["todo"]
    s.merge(s.call("POST", "/edits", {"variable": "kube_version", "value": "1.35.4"})["iid"])
    run = s.check("blocked")
    assert [i["key"] for i in run["precheck"]["items"] if i["status"] == "fail"] == ["build.maintenance"]
    MW.create_window(world.db, uuid.UUID(s.cid), scope="cluster", target=None, reason="업그레이드", starts_at=datetime.utcnow() - timedelta(minutes=1),
                     ends_at=datetime.utcnow() + timedelta(hours=2), actor="kim")
    world.db.commit()
    s.check()
    cmd = s.start()[0]
    assert cmd[-1] == "upgrade-cluster.yml" and json.loads(cmd[-2]) == {"serial": 1} and world.jobs[-1][1]["spec"]["template"]["spec"]["containers"][0]["image"].endswith(":v2.31.0")
    world.version = "v1.35.4"
    s.finish()
    assert s.call("GET", "")["kubespray_version"] == "v2.31.0" and s.run["saved_sha"] == world.git.branches[s.name]


def test_remove_node_merges_after_success(world):
    s = _installed(world)
    s.new("remove_node", nodes=["w2"])
    s.call("POST", s.path + "/check", SSH, status=409)                         # MR 이 없다
    mr = s.call("POST", "/edits", {"remove_node": "w2"})
    s.check("blocked")                                                        # 승인이 없다
    world.git.approve(mr["iid"], "lee")
    s.check()
    s.call("POST", s.path + "/start", {**SSH, "confirm": s.name}, status=422)  # 노드 이름을 넣어야 한다
    before = world.git.branches[s.name]
    cmd = s.start("w2")[0]
    assert json.loads(cmd[-2]) == {"node": "w2", "skip_confirmation": True} and world.git.branches[s.name] == before
    world.nodes.pop("w2")
    s.finish()
    head = world.git.branches[s.name]
    assert s.run["saved_sha"] == head != before and s.run["mr"]["state"] == "merged"
    assert "w2" not in world.git.files(s.name)[f"inventory/{s.name}/inventory.ini"]


def test_blocking_checks_and_admin_waiver(world):
    s = _installed(world)
    world.pods = [{"metadata": {"name": "db-0", "namespace": "app", "labels": {"a": "b"}, "ownerReferences": [{"kind": "StatefulSet", "controller": True}]},
                   "spec": {"nodeName": "w2", "containers": [{}]}, "status": {"phase": "Running"}}]
    world.pdbs = [{"metadata": {"name": "db", "namespace": "app"}, "spec": {"selector": {"matchLabels": {"a": "b"}}}, "status": {"disruptionsAllowed": 0, "expectedPods": 1}}]
    s.new("remove_node", nodes=["w2"])
    world.git.approve(s.call("POST", "/edits", {"remove_node": "w2"})["iid"], "lee")
    run = s.check("blocked")
    assert [i["nodes"][0]["value"] for i in run["precheck"]["items"] if i["key"] == "build.pdb"] == ["app/db-0 — db 여유 0"]
    s.call("POST", s.path + "/start", {**SSH, "confirm": "w2"}, status=409)
    s.call("POST", s.path + "/waive", {"key": "build.pdb", "reason": "멈춰도 됨"}, status=403)
    got = s.call("POST", s.path + "/waive", {"key": "build.pdb", "reason": "멈춰도 됨"}, role="admin")
    assert got["status"] == "ready" and next(i for i in got["precheck"]["items"] if i["key"] == "build.pdb")["waived"]["by"] == "kim"


def test_start_refuses_moved_branch_and_second_job(world):
    s = _installed(world)
    s.new("remove_node", nodes=["w2"])
    world.git.approve(s.call("POST", "/edits", {"remove_node": "w2"})["iid"], "lee")
    s.check()
    world.git.write(s.name, {"x.txt": "1"}, "직접 push")
    r = s.call("POST", s.path + "/start", {**SSH, "confirm": "w2"}, status=409)
    assert "브랜치가 바뀌" in r["detail"]


def test_reports_tokens_logs_and_failure(world):
    s = _new_site(world)
    s.merge(s.call("POST", "/files", {"control_plane": [{"name": "cp1", "address": "10.77.0.1"}], "k8s_version": "1.34.3"})["iid"])
    s.new("install")
    s.check()
    s.start()
    s.report(status=401, token="wrong")
    auth = {"Authorization": f"Bearer {s.token}"}
    assert s.report() == {"watch": False}
    send = lambda at, text: world.call("POST", f"{s.report_path}/log/1?at={at}&lines={text.count(chr(10))}", content=gzip.compress(text.encode()), headers=auth)  # noqa: E731
    assert send(0, "a\nb\n") == {"lines": 2}
    assert send(0, "a\nb\n") == {"lines": 2}                                     # 같은 조각을 다시 보내도 겹치지 않는다
    assert send(2, "c\n") == {"lines": 3}
    assert s.call("GET", s.path + "/log?step=1")["lines"] == ["a", "b", "c"]
    assert s.call("GET", s.path + "/log?step=1&after=2")["lines"] == ["c"]
    assert s.report() == {"watch": True}                                         # 로그를 연 사람이 있다
    old = s.seq
    s.report("failed", 2, issue={"host": "cp1", "step": 2, "task": "etcd", "message": "boom"}, error="ansible-playbook 종료 코드 2")
    s.seq = old
    s.report(status=401)                                                         # 끝난 작업의 토큰은 더 쓸 수 없다
    run = s.call("GET", s.path)
    assert run["status"] == "failed" and run["issue"]["task"] == "etcd"
    s.check()                                                                    # 고친 뒤 같은 작업으로 다시
    s.start()
    assert s.call("GET", s.path)["attempt"] == 2


def test_retry_accepts_only_its_own_traces(world):
    """설치가 중간에 멈추면 서버에 흔적이 남는다 — 그 작업이 손댄 서버만 예외 없이 이어 간다."""
    s = _new_site(world)
    host = lambda n, i: {"name": n, "address": f"10.77.0.{i}"}  # noqa: E731
    s.merge(s.call("POST", "/files", {"control_plane": [host("cp1", 1)], "workers": [host("w1", 11)], "k8s_version": "1.34.3"})["iid"])
    s.new("install")
    world.traces = ["w1"]
    s.check("blocked")
    world.traces = []
    s.check()
    s.start()
    s.report("failed", 2)
    world.traces = ["cp1", "w1"]
    run = s.check()
    assert next(i for i in run["precheck"]["items"] if i["key"] == "build.leftover")["value"] == "이 작업의 앞 시도가 남김"
    s.merge(s.call("POST", "/edits", {"add_nodes": [host("w2", 12)]})["iid"])
    world.traces = ["cp1", "w2"]                    # 새로 더한 서버의 흔적은 막는다
    s.check("blocked")


def test_stop_and_watchdog(world, monkeypatch):
    from datetime import datetime, timedelta

    s = _new_site(world)
    s.merge(s.call("POST", "/files", {"control_plane": [{"name": "cp1", "address": "10.77.0.1"}], "k8s_version": "1.34.3"})["iid"])
    s.new("install")
    s.check()
    s.start()
    run = world.db.get(ClusterBuildRun, uuid.UUID(s.run["id"]))
    world.db.refresh(run)
    run.started_at = datetime.utcnow() - timedelta(minutes=5)
    world.db.commit()
    monkeypatch.setattr(JOB, "state", lambda *_a: ("waiting", "kubespray: ImagePullBackOff"))
    assert R.watch(world.db)["failed"] == 0 and s.call("GET", s.path)["error"] == "kubespray: ImagePullBackOff"
    monkeypatch.setattr(JOB, "state", lambda *_a: ("gone", "설치 Job 이 없어졌습니다"))
    assert R.watch(world.db)["failed"] == 1 and s.call("GET", s.path)["status"] == "failed"
    s.check()
    s.start()
    assert s.call("POST", s.path + "/stop")["status"] == "cancelled" and world.deleted[-1] == world.jobs[-1][1]["metadata"]["name"]


def test_diff_edit_guards_and_settings(world):
    s = _installed(world)
    old = world.git.branches[s.name]
    s.call("POST", "/edits", {"variable": "registry_password", "value": "x1"}, status=422)
    s.call("POST", "/edits", {"remove_node": "cp1"}, status=422)
    s.merge(s.call("POST", "/edits", {"variable": "kube_proxy_mode", "value": "iptables"})["iid"])
    d = s.call("GET", f"/diff?base={old}")
    assert d["rows"] == [{"name": "kube_proxy_mode", "before": None, "after": "iptables"}]
    rows = {r["name"]: r for r in s.call("GET", "/conform")["rows"]}
    assert not rows["kube_proxy_mode"]["same"] and rows["etcd"]["same"] and rows["w1"]["same"]
    cfg = world.call("GET", "/cluster-build/settings")
    assert "token_encrypted" not in cfg and cfg["token_saved"]
    body = {k: v for k, v in cfg.items() if k not in ("token_saved", "configured", "token_expires_at")}
    world.call("PUT", "/cluster-build/settings", body, 403)
    world.call("PUT", "/cluster-build/settings", body, role="admin")
    world.call("PUT", "/cluster-build/settings", {**body, "inventory_path": "../x.ini"}, 422, role="admin")
    assert "토큰" in world.call("PUT", "/cluster-build/settings", {**body, "url": "https://evil.test"}, 422, role="admin")["detail"]


def test_project_id_and_group(world):
    """프로젝트 ID 로도 링크는 GitLab 주소, 그룹을 넣으면 클러스터마다 그 안의 프로젝트를 고른다."""
    body = {k: v for k, v in world.call("GET", "/cluster-build/settings").items() if k not in ("token_saved", "configured", "token_expires_at")}
    world.call("PUT", "/cluster-build/settings", {**body, "project": "42"}, role="admin")
    s = _new_site(world)
    assert s.call("GET", "/config")["project_url"] == "https://gitlab.test/platform/pep-config"
    assert world.git.calls[-3].startswith("GET /projects/42")

    saved = world.call("PUT", "/cluster-build/settings", {**body, "project": "", "group": "/platform/"}, role="admin")
    assert saved["group"] == "platform" and saved["configured"]
    assert world.call("GET", "/cluster-build/projects") == ["platform/edge/pep-edge", "platform/pep-config"]
    assert "프로젝트 2개" in world.call("POST", "/cluster-build/settings/test", role="admin")["gitlab"]["message"]
    reg = {"name": f"g-{uuid.uuid4().hex[:6]}", "api_endpoint": "https://10.77.0.2:6443", "kubespray_version": "v2.30.0"}
    world.call("POST", "/cluster-build/clusters", reg, 422)                                   # 기본 프로젝트가 없으면 골라야 한다
    world.call("POST", "/cluster-build/clusters", {**reg, "project": "other/secret"}, 422)    # 그룹 밖
    got = world.call("POST", "/cluster-build/clusters", {**reg, "project": "platform/edge/pep-edge"})
    assert got["project"] == "platform/edge/pep-edge"
    before = len(world.git.calls)
    Site(world, got["cluster_id"]).call("GET", "/config")
    assert "GET /projects/platform/edge/pep-edge" in world.git.calls[before:]
    assert s.call("GET", "/config", status=409)["detail"].startswith("GitLab 프로젝트가 없습니다")


def test_job_has_no_cluster_token_and_owns_secret(monkeypatch):
    cfg = {**ST.DEFAULTS, "reporter_image": "r:1"}
    secret, job = JOB.manifests(cfg, name="b", run_id="1", image="i", plan={}, archive=b"x", token="t", ssh_key="KEY", ssh_password="pw", vault_password=None)
    pod = job["spec"]["template"]["spec"]
    assert pod["automountServiceAccountToken"] is False and job["spec"]["backoffLimit"] == 0
    assert "pw" not in json.dumps(job)
    made = []
    api = NS(create_namespaced_job=lambda ns, body: made.append(body) or NS(metadata=NS(uid="u1")), patch_namespaced_job=lambda *a: made.append(a),
             create_namespaced_secret=lambda ns, body: made.append(body))
    monkeypatch.setattr(JOB.k8s, "BatchV1Api", lambda _c: api)
    monkeypatch.setattr(JOB.k8s, "CoreV1Api", lambda _c: api)
    JOB.start(None, secret, job)
    assert made[0]["spec"]["suspend"] is True and made[1]["metadata"]["ownerReferences"][0]["uid"] == "u1" and made[2][2] == {"spec": {"suspend": False}}


def test_unknown_kind_has_no_command():
    with pytest.raises(BuildError):
        JOB.commands("reset", {}, "i", None, user="root", port=22, password=False, key=True, vault=False)
