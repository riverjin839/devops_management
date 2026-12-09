"""DevOps Manager Grafana 공유 패널 연동 — 순수 함수(주소 읽기·패널 분석·변수 치환·프레임 변환·저장 형식)."""
import pytest

from app.services import manager_grafana as G
from app.services.manager_overview import _clean_chart


def test_parse_share_link():
    p = G.parse_share_url(
        "https://grafana.example:3000/d/abc-123/node-exporter?orgId=2&from=now-6h&to=now&viewPanel=12"
        "&var-cluster=prod-a&var-job=node&auth_token=secret")
    assert p["base"] == "https://grafana.example:3000"
    assert p["host"] == "grafana.example:3000"
    assert (p["uid"], p["slug"], p["panel_id"], p["org_id"]) == ("abc-123", "node-exporter", 12, 2)
    assert p["vars"] == [{"name": "cluster", "value": "prod-a"}, {"name": "job", "value": "node"}]
    assert p["from"] == "now-6h"


def test_parse_embed_iframe_with_subpath():
    code = ('<iframe src="https://ops.example/grafana/d-solo/XyZ/k8s?orgId=1&amp;panelId=7&amp;'
            'var-cluster=dev" width="450" height="200" frameborder="0"></iframe>')
    p = G.parse_share_url(code)
    assert p["base"] == "https://ops.example/grafana"
    assert (p["uid"], p["panel_id"]) == ("XyZ", 7)
    assert p["vars"] == [{"name": "cluster", "value": "dev"}]


@pytest.mark.parametrize("bad", ["", "not a url", "https://g.example/explore?x=1", "https://g.example/d/abc/x?orgId=1"])
def test_parse_rejects(bad):
    with pytest.raises(G.GrafanaError):
        G.parse_share_url(bad)


def test_normalize_host_strips_userinfo_and_path():
    assert G.normalize_host("https://user:pw@Grafana.Example:3000/x") == "grafana.example:3000"
    assert G.normalize_host("grafana.example") == "grafana.example"


def test_analyze_supported_timeseries_with_ds_variable():
    templating = [{"name": "ds", "type": "datasource", "query": "prometheus", "current": {"value": "P1"}}]
    panel = {"type": "timeseries", "title": "CPU", "datasource": {"type": "prometheus", "uid": "${ds}"},
             "fieldConfig": {"defaults": {"unit": "percent"}},
             "targets": [{"refId": "A", "expr": "sum(rate(x{cluster=\"$cluster\"}[$__rate_interval]))"},
                         {"refId": "B", "expr": "y", "hide": True}]}
    a = G.analyze_panel(panel, templating)
    assert a["supported"] is True
    assert a["datasource"] == {"uid": "P1", "type": "prometheus"}
    assert [q["ref_id"] for q in a["queries"]] == ["A"]
    assert a["unit"] == "percent"


@pytest.mark.parametrize("panel,reason", [
    ({"type": "heatmap", "datasource": {"type": "prometheus", "uid": "P"}, "targets": [{"refId": "A", "expr": "x"}]},
     "heatmap"),
    ({"type": "timeseries", "datasource": {"type": "prometheus", "uid": "P"}, "transformations": [{"id": "merge"}],
      "targets": [{"refId": "A", "expr": "x"}]}, "변환"),
    ({"type": "timeseries", "datasource": {"type": "loki", "uid": "L"}, "targets": [{"refId": "A", "expr": "x"}]},
     "Prometheus"),
    ({"type": "timeseries", "datasource": {"type": "prometheus", "uid": "P"},
      "targets": [{"refId": "A", "expr": "x"}, {"refId": "B", "datasource": {"type": "__expr__", "uid": "__expr__"}}]},
     "수식"),
])
def test_analyze_unsupported(panel, reason):
    a = G.analyze_panel(panel, [])
    assert a["supported"] is False
    assert reason in a["reason"]


def test_find_panel_in_collapsed_row():
    panels = [{"id": 1, "type": "row", "panels": [{"id": 9, "type": "stat"}]}]
    assert G._find_panel(panels, 9) == {"id": 9, "type": "stat"}
    assert G._find_panel(panels, 3) is None


def test_substitute_variables():
    expr = 'rate(x{cluster="$cluster",job="${job}",env="[[env]]",ns=~"${ns:regex}"}[$__rate_interval]) / $__range'
    out = G.substitute(expr, "prod-a", {"cluster": "$cluster", "job": "node", "env": "prd", "ns": "a|b"}, "2m", 3600)
    assert out == 'rate(x{cluster="prod-a",job="node",env="prd",ns=~"a|b"}[2m]) / 3600s'


def test_substitute_does_not_touch_longer_names():
    assert G.substitute("$cluster_name $cluster", "c1", {"cluster": "$cluster"}, "1m", 60) == "$cluster_name c1"


def test_frames_to_points():
    res = {"frames": [{"schema": {"fields": [{"type": "time"}, {"type": "number"}]},
                       "data": {"values": [[1000, 2000, 3000, 4000], [1.23456, None, float("nan"), 4]]}}]}
    assert G.frames_to_points(res) == [[1.0, 1.235], [4.0, 4.0]]
    assert G.frames_to_points({}) == []


def _gf(**kw):
    g = {"base": "https://g.example", "uid": "abc", "panel_id": 3, "org_id": 1, "mode": "live",
         "vars": [{"name": "cluster", "value": "$cluster"}, {"name": "jobName", "value": "n"}], "datasource": {"uid": "P1", "type": "prometheus"},
         "queries": [{"ref_id": "A", "expr": "up"}]}
    g.update(kw)
    return g


def test_clean_chart_grafana_live_and_embed():
    c = _clean_chart({"title": "노드 CPU", "source": "grafana", "grafana": _gf()})
    assert c["source"] == "grafana" and c["grafana"]["mode"] == "live" and c["follow_range"] is True
    assert G.var_map(c["grafana"]["vars"]) == {"cluster": "$cluster", "jobName": "n"}
    legacy = _clean_chart({"title": "x", "source": "grafana", "grafana": _gf(vars={"a": "1", "bad-name": "2"})})
    assert legacy["grafana"]["vars"] == [{"name": "a", "value": "1"}]
    e = _clean_chart({"title": "히트맵", "source": "grafana", "follow_range": False,
                      "grafana": _gf(mode="embed", queries=[], datasource=None)})
    assert e["grafana"]["mode"] == "embed" and "queries" not in e["grafana"] and e["follow_range"] is False


@pytest.mark.parametrize("g", [_gf(mode="bogus"), _gf(queries=[]), _gf(base="ftp://g"), _gf(uid="../x"), None])
def test_clean_chart_grafana_rejects(g):
    assert _clean_chart({"title": "x", "source": "grafana", "grafana": g}) is None


def test_clean_chart_promql_unchanged():
    assert _clean_chart({"title": "CPU", "unit": "%", "max": 100, "promql": "up"}) == {
        "key": "CPU", "title": "CPU", "unit": "%", "max": 100.0, "promql": "up"}


def test_fixed_duration():
    assert G.fixed_duration({"from": "now-6h", "to": "now"}) == 21600
    assert G.fixed_duration({"from": "now-2d", "to": ""}) == 172800
    assert G.fixed_duration({"from": "1700000000000", "to": "1700003600000"}) is None
    assert G.fixed_duration({"from": "now-1h", "to": "now-5m"}) is None
