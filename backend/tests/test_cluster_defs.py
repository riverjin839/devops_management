"""클러스터별 정의(D-321) — 차이 저장·합치기와, 메트릭·인스펙터가 그 값을 쓰는지."""
from __future__ import annotations

import uuid
from types import SimpleNamespace as NS

import pytest

from app.models.cluster import Cluster
from app.models.cluster_definition import ClusterDefinitionOverride as Override
from app.services import cluster_defs as CD
from app.services.inspector import catalog as CAT
from app.services.node_metrics import service as NM

ITEM, METRIC = "os.swap_off", "memory_used_percent"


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
    s.close()


@pytest.fixture
def pair(db):
    """클러스터 둘 — 한쪽을 바꿔도 다른 쪽은 그대로여야 한다."""
    rows = [Cluster(name=f"def-{uuid.uuid4().hex[:8]}", api_endpoint="https://127.0.0.1:65535") for _ in range(2)]
    db.add_all(rows)
    db.commit()
    yield rows
    db.rollback()
    db.query(Cluster).filter(Cluster.id.in_([c.id for c in rows])).delete()
    db.commit()


@pytest.fixture
def client_for():
    from fastapi.testclient import TestClient

    from app.auth.deps import get_current_user
    from app.main import app

    def make(role):
        app.dependency_overrides[get_current_user] = lambda: NS(id=uuid.uuid4(), username=f"{role}-user", role=role, display_name=role)
        return TestClient(app)

    yield make
    app.dependency_overrides.pop(get_current_user, None)


@pytest.mark.parametrize("base, value", [
    ({"a": 1, "b": None}, {"a": None, "b": 2}),
    ({"spec": {"command": "x", "params": {"p": 1, "q": 2}}}, {"spec": {"params": {"p": 3}}}),
    ({"spec": {"command": "x"}}, {"spec": {"path": "/a", "deep": {"k": [1]}}}),
    ({"fields": [{"name": "a"}]}, {"fields": []}),
])
def test_diff_then_merge_gives_the_same_value(base, value):
    patch = CD.diff(base, value)
    assert CD.merge(base, patch) == value
    assert CD.diff(base, base) == {} and patch


def _item(db, cluster, key=ITEM):
    return next((it for it in CAT.cluster_view(db, cluster.id).items if it.key == key), None)


def _body(out, **over):
    keep = ("title", "area", "executor", "spec", "target", "node_glob", "parse", "parse_arg", "op", "expected", "severity", "groups", "hint", "remediation", "enabled")
    return {**{k: out[k] for k in keep}, **over}


def test_item_override_stays_in_its_cluster(db, pair, client_for):
    a, b = pair
    api = client_for("operator")
    url = f"/api/v1/inspector/clusters/{a.id}"
    before = _item(db, b)
    out = next(i for i in api.get(f"{url}/definitions").json()["items"] if i["key"] == ITEM)
    assert out["scope"] == "common"
    r = api.put(f"{url}/items/{ITEM}", json=_body(out, expected="7", groups=["regular"]))
    assert r.status_code == 200, r.text
    got = next(i for i in r.json()["items"] if i["key"] == ITEM)
    assert (got["expected"], got["scope"], got["groups"]) == ("7", "patch", ["regular"])
    db.expire_all()
    assert db.query(Override).filter(Override.cluster_id == a.id, Override.kind == "item").one().patch == {"expected": "7"}
    assert vars(_item(db, b)) == vars(before)
    # 공통이 바뀌면 고치지 않은 값은 따라온다
    from app.models.inspector import InspectorItem
    row = db.query(InspectorItem).filter(InspectorItem.key == ITEM).one()
    hint, row.hint = row.hint, "새 설명"
    db.flush()
    assert (_item(db, a).hint, _item(db, a).expected) == ("새 설명", "7")
    row.hint = hint
    db.commit()
    # 공통으로
    for kind, key in [("items", ITEM), *[("groups", g) for g in {*out["groups"], "regular"} - ({*out["groups"]} & {"regular"})]]:
        assert api.delete(f"{url}/definitions/{kind}/{key}").status_code == 200, key
    assert api.delete(f"{url}/definitions/items/{ITEM}").status_code == 404
    db.expire_all()
    assert db.query(Override).filter(Override.cluster_id == a.id).count() == 0


def test_item_validation_and_python_guard(pair, client_for):
    url = f"/api/v1/inspector/clusters/{pair[0].id}/items/{ITEM}"
    api = client_for("operator")
    out = next(i for i in api.get("/api/v1/inspector/items").json()["items"] if i["key"] == ITEM)
    assert api.put(url, json=_body(out, spec={"command": "rm -rf /var/lib/etcd"})).status_code == 422
    code = {"executor": "python", "target": "cluster", "spec": {"source": "def check(ctx):\n    return 1\n"}}
    assert api.put(url, json=_body(out, **code)).status_code == 403
    assert client_for("admin").put(url, json=_body(out, **code)).status_code == 200
    assert client_for("operator").delete(f"/api/v1/inspector/clusters/{pair[0].id}/definitions/items/{ITEM}").status_code == 403


def test_group_membership_override_drives_run_and_status(db, pair, client_for):
    from app.services.inspector import service as svc

    a, b = pair
    api = client_for("operator")
    groups = api.get(f"/api/v1/inspector/clusters/{a.id}/definitions").json()["groups"]
    day2 = next(g for g in groups if g["key"] == "day2")
    drop, keep = day2["item_keys"][0], day2["item_keys"][1:]
    assert ITEM not in keep
    r = api.put(f"/api/v1/inspector/clusters/{a.id}/groups/day2", json={"name": "운영", "hint": "", "item_keys": [*keep, ITEM]})
    assert r.status_code == 200, r.text
    db.expire_all()
    pool = {it.key for it in svc.resolve(db, a, ["day2"], None)}
    assert ITEM in pool and drop not in pool
    assert ITEM not in {it.key for it in svc.resolve(db, b, ["day2"], None)}
    assert next(g for g in svc.cluster_detail(db, a)["groups"] if g["key"] == "day2")["name"] == "운영"


def test_off_own_and_common_delete(db, pair):
    from app.services.inspector import overrides as OV

    a, b = pair
    value = {f: getattr(_item(db, a), f) for f in CAT.ITEM_FIELDS}
    OV.save_item(db, a.id, ITEM, None, "u")
    OV.save_item(db, a.id, "only.here", {**value, "title": "여기만"}, "u")
    OV.save_group(db, a.id, "mine", {"name": "내 그룹", "hint": "", "sort_order": 5, "items": ["only.here"]}, "u")
    view = CAT.cluster_view(db, a.id)
    own = next(it for it in view.items if it.key == "only.here")
    assert ITEM not in {it.key for it in view.items} and own.groups == ["mine"] and own.scope == "own"
    assert view.groups[0].key == "mine" and "only.here" not in {it.key for it in CAT.cluster_view(db, b.id).items}
    with pytest.raises(ValueError, match="단계 전환"):
        OV.save_group(db, a.id, "day1", None, "u")
    CD.forget(db, "item", ITEM)
    assert ITEM in {it.key for it in CAT.cluster_view(db, a.id).items}


def test_gone_definition_takes_its_schedule_and_result(db, pair, client_for):
    from app.models.inspector import InspectorResult, InspectorSchedule
    from app.services.inspector import overrides as OV

    a, b = pair
    value = {f: getattr(_item(db, a), f) for f in CAT.ITEM_FIELDS}
    for c in pair:
        OV.save_item(db, c.id, "only.here", value, "u")
        OV.save_group(db, c.id, "mine", {"name": "내 그룹", "hint": "", "sort_order": 5, "items": ["only.here"]}, "u")
        OV.save_group(db, c.id, "day2", {"name": "운영", "hint": "", "sort_order": 5, "items": []}, "u")
        db.add_all([InspectorSchedule(cluster_id=c.id, group_key=g, cron="0 6 * * *") for g in ("mine", "day2")])
        db.add_all([InspectorResult(cluster_id=c.id, item_key=k, status="fail") for k in ("only.here", ITEM)])
    OV.save_item(db, a.id, ITEM, None, "u")
    db.commit()

    def left(c):
        db.expire_all()
        return ({k for (k,) in db.query(InspectorSchedule.group_key).filter(InspectorSchedule.cluster_id == c.id)},
                {k for (k,) in db.query(InspectorResult.item_key).filter(InspectorResult.cluster_id == c.id)})

    assert left(a) == ({"mine", "day2"}, {"only.here"})
    api = client_for("operator")
    for path in ("groups/mine", "groups/day2", "items/only.here", f"items/{ITEM}"):
        assert api.delete(f"/api/v1/inspector/clusters/{a.id}/definitions/{path}").status_code == 200, path
    assert left(a) == ({"day2"}, set())
    assert left(b) == ({"mine", "day2"}, {"only.here", ITEM})


def test_metric_override_changes_only_that_cluster(db, pair, client_for):
    a, b = pair
    api = client_for("admin")
    url = f"/api/v1/node-metrics/clusters/{a.id}"
    m = next(x for x in api.get(f"{url}/definitions").json()["metrics"] if x["key"] == METRIC)
    body = {k: m[k] for k in NM.METRIC_COLUMNS} | {"warn": 11, "crit": 22}
    assert client_for("operator").put(f"{url}/metrics/{METRIC}", json=body).status_code == 403
    assert client_for("admin").put(f"{url}/metrics/{METRIC}", json=body | {"crit": 5}).status_code == 422
    assert api.put(f"{url}/metrics/{METRIC}", json=body).status_code == 200
    db.expire_all()
    pick = lambda c: next(x for x in NM.definitions(db, c.id).metrics if x["key"] == METRIC)  # noqa: E731
    assert (pick(a)["warn"], pick(a)["crit"]) == (11, 22) and pick(b)["warn"] == m["warn"]
    # 경고·위험·방향은 함께 남긴다 — 공통이 바뀌어도 클러스터 값끼리 어긋나지 않는다
    assert set(CD.get(db, a.id, "metric", METRIC).patch) == {"warn", "crit", "direction"}
    assert api.put(f"{url}/metrics/{METRIC}", json=body | {"enabled": False}).status_code == 200
    db.expire_all()
    assert METRIC not in {x["key"] for x in NM.definitions(db, a.id).metrics}
    assert api.delete(f"{url}/definitions/metrics/{METRIC}").status_code == 200
    db.expire_all()
    assert pick(a) == {**pick(b)}


def test_source_override_and_missing_source(db, pair, client_for):
    a, b = pair
    api = client_for("admin")
    url = f"/api/v1/node-metrics/clusters/{a.id}"
    assert api.put(f"{url}/sources/loadavg", json={"name": "부하", "command": "cat /etc/shadow"}).status_code == 422
    assert api.put(f"{url}/sources/loadavg", json={"name": "부하", "command": "cat /proc/stat"}).status_code == 200
    db.expire_all()
    assert NM.definitions(db, a.id).reads["loadavg"].targets == ["/proc/stat"]
    assert NM.definitions(db, b.id).reads["loadavg"].targets == ["/proc/loadavg"]
    NM.save_cluster_source(db, a.id, "loadavg", None, "u")
    with pytest.raises(ValueError, match="읽기 명령이 없는 메트릭"):
        NM.check_cluster(db, a.id)
