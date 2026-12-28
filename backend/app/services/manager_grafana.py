"""DevOps Manager 차트 — Grafana 공유 패널 연동.

운영자가 Grafana 패널의 공유 주소(「링크」 또는 「임베드」 iframe 코드)를 붙여넣으면:

1. ``parse_share_url`` 이 호스트·대시보드 UID·패널 번호·조직·변수를 읽는다(토큰 같은 다른 쿼리는 버린다).
2. ``inspect`` 가 Grafana API(``/api/dashboards/uid/{uid}``)로 패널 정의를 읽어 종류·데이터소스·쿼리·단위를 돌려준다.
   Prometheus 시계열(timeseries·graph·stat) 패널이고 변환·수식이 없으면 **PEP 가 직접 그린다(live)**,
   아니면 Grafana 화면을 그대로 띄우는 **임베드(embed)** 만 고를 수 있다.
3. 저장된 live 차트는 ``query_series`` 가 Grafana 조회 API(``/api/ds/query``)로 클러스터마다 질의한다 —
   PEP 가 각 클러스터 Prometheus 에 닿지 않아도 Grafana 에만 닿으면 된다.

설정(AppSetting ``manager.grafana``): 허용 호스트 목록(이 목록 밖 주소는 저장·조회하지 않는다)·서비스 계정 토큰
(``secret_box`` 암호화, 화면에는 있음/없음만)·TLS 검증. 외부 호출은 모두 fail-safe — 예외는 오류 dict 로 돌려준다.
"""
from __future__ import annotations

import html
import logging
import re
import threading
import time
from typing import Any, Optional
from urllib.parse import parse_qsl, urlsplit

import httpx
from sqlalchemy.orm import Session

_log = logging.getLogger(__name__)

SETTINGS_KEY = "manager.grafana"
LIVE_PANEL_TYPES = {"timeseries", "graph", "stat"}
MAX_VARS = 20
MAX_QUERIES = 5
_TIMEOUT = 10.0
_DASH_TTL = 60.0
_UID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
_HOST_RE = re.compile(r"^[a-z0-9.-]+(:\d{1,5})?$")
_VAR_RE = re.compile(r"^[A-Za-z0-9_]{1,64}$")

_dash_cache: dict[tuple[str, str, int], tuple[float, dict[str, Any]]] = {}
_dash_lock = threading.Lock()


class GrafanaError(ValueError):
    """공유 주소·설정이 잘못됐을 때 — 화면에 그대로 보여 줄 문장."""


# ── 설정 ──────────────────────────────────────────────────────────────────────

def _row(db: Session):
    from app.models.app_setting import AppSetting

    try:
        return db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
    except Exception:  # noqa: BLE001
        db.rollback()
        return None


def _raw_settings(db: Session) -> dict[str, Any]:
    row = _row(db)
    return dict(row.value) if row and isinstance(row.value, dict) else {}


def normalize_host(value: str) -> str:
    """``https://Grafana.example:3000/x`` · ``grafana.example:3000`` → ``grafana.example:3000``."""
    v = (value or "").strip().lower()
    if "://" in v:
        v = urlsplit(v).netloc
    v = v.split("/", 1)[0]
    if "@" in v:
        v = v.rsplit("@", 1)[1]
    return v


def get_settings(db: Session) -> dict[str, Any]:
    raw = _raw_settings(db)
    hosts = [h for h in (normalize_host(x) for x in raw.get("hosts") or []) if h]
    return {"hosts": hosts, "has_token": bool(raw.get("token_enc")), "verify_tls": raw.get("verify_tls", True) is not False}


def set_settings(db: Session, hosts: list[str], token: Optional[str], verify_tls: bool) -> dict[str, Any]:
    """``token`` — None 이면 그대로, 빈 문자열이면 지운다."""
    from app.models.app_setting import AppSetting
    from app.services import secret_box

    clean: list[str] = []
    for h in hosts[:20]:
        n = normalize_host(h)
        if not n:
            continue
        if not _HOST_RE.match(n):
            raise GrafanaError(f"호스트 형식이 아닙니다: {h}")
        if n not in clean:
            clean.append(n)
    raw = _raw_settings(db)
    value: dict[str, Any] = {"hosts": clean, "verify_tls": bool(verify_tls), "token_enc": raw.get("token_enc")}
    if token is not None:
        value["token_enc"] = secret_box.encrypt(token.strip()) if token.strip() else None
    row = _row(db)
    if row is None:
        db.add(AppSetting(key=SETTINGS_KEY, value=value))
    else:
        row.value = value
    db.commit()
    with _dash_lock:
        _dash_cache.clear()
    return get_settings(db)


def _token(db: Session) -> Optional[str]:
    from app.services import secret_box

    enc = _raw_settings(db).get("token_enc")
    if not enc:
        return None
    try:
        return secret_box.decrypt(enc)
    except Exception:  # noqa: BLE001 — 키가 바뀌었으면 토큰 없음으로
        _log.warning("manager.grafana token decrypt failed")
        return None


def host_allowed(db: Session, base: str) -> bool:
    return normalize_host(base) in get_settings(db)["hosts"]


# ── 공유 주소 읽기 ─────────────────────────────────────────────────────────────

def parse_share_url(text: str) -> dict[str, Any]:
    """Grafana 공유 「링크」·「임베드」 코드 → 대시보드·패널·변수. 잘못된 주소는 ``GrafanaError``."""
    raw = (text or "").strip()
    m = re.search(r"""src\s*=\s*["']([^"']+)["']""", raw)
    url = html.unescape(m.group(1) if m else raw)
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.netloc:
        raise GrafanaError("주소를 읽지 못했습니다 — Grafana 공유 「링크」나 「임베드」 코드를 붙여넣으세요.")
    seg = [s for s in parts.path.split("/") if s]
    idx = next((i for i, s in enumerate(seg) if s in ("d", "d-solo")), -1)
    if idx < 0 or idx + 1 >= len(seg) or not _UID_RE.match(seg[idx + 1]):
        raise GrafanaError("대시보드 주소(/d/… 또는 /d-solo/…)가 아닙니다.")
    prefix = "/" + "/".join(seg[:idx]) if idx > 0 else ""
    query = parse_qsl(parts.query, keep_blank_values=True)
    q = dict(query)
    panel = q.get("viewPanel") or q.get("panelId")
    try:
        panel_id = int(str(panel).replace("panel-", "")) if panel not in (None, "") else None
    except ValueError:
        panel_id = None
    if panel_id is None:
        raise GrafanaError("패널을 고르지 않은 대시보드 주소입니다 — 패널 메뉴의 「공유」에서 복사하세요.")
    try:
        org_id = int(q.get("orgId") or 1)
    except ValueError:
        org_id = 1
    variables: list[dict[str, str]] = []  # [{name, value}] — 화면 키 변환(snake↔camel)이 변수 이름을 바꾸지 않게 목록으로
    for k, v in query:
        name = k[4:]
        if k.startswith("var-") and _VAR_RE.match(name) and len(variables) < MAX_VARS \
                and all(x["name"] != name for x in variables):
            variables.append({"name": name, "value": v[:200]})
    return {
        "base": f"{parts.scheme}://{parts.netloc.rsplit('@', 1)[-1]}{prefix}",
        "host": normalize_host(parts.netloc),
        "uid": seg[idx + 1],
        "slug": seg[idx + 2] if idx + 2 < len(seg) else "",
        "panel_id": panel_id,
        "org_id": org_id,
        "vars": variables,
        "from": q.get("from"),
        "to": q.get("to"),
    }


# ── Grafana 호출 ──────────────────────────────────────────────────────────────

def _headers(token: Optional[str], org_id: int) -> dict[str, str]:
    h = {"Accept": "application/json", "X-Grafana-Org-Id": str(org_id)}
    if token:
        h["Authorization"] = f"Bearer {token}"
    return h


def _find_panel(panels: list[Any], panel_id: int) -> Optional[dict[str, Any]]:
    for p in panels or []:
        if not isinstance(p, dict):
            continue
        if p.get("id") == panel_id:
            return p
        nested = _find_panel(p.get("panels") or [], panel_id)  # 접힌 행(row) 안의 패널
        if nested:
            return nested
    return None


def _resolve_ds(ds: Any, templating: list[Any]) -> Optional[dict[str, str]]:
    """패널·쿼리의 데이터소스 → {uid, type}. ``${ds}`` 변수면 대시보드 변수의 현재 값으로."""
    if isinstance(ds, dict) and ds.get("uid"):
        uid = str(ds["uid"])
        if uid.startswith("$"):
            name = uid.strip("${}")
            for v in templating or []:
                if isinstance(v, dict) and v.get("name") == name and v.get("type") == "datasource":
                    cur = (v.get("current") or {}).get("value")
                    if isinstance(cur, str) and cur and not cur.startswith("$"):
                        return {"uid": cur, "type": str(v.get("query") or ds.get("type") or "")}
            return None
        return {"uid": uid, "type": str(ds.get("type") or "")}
    return None


def analyze_panel(panel: dict[str, Any], templating: list[Any]) -> dict[str, Any]:
    """패널 정의 → 직접 그릴 수 있는지와 그 근거."""
    ptype = str(panel.get("type") or "")
    unit = str(((panel.get("fieldConfig") or {}).get("defaults") or {}).get("unit") or "")
    panel_ds = _resolve_ds(panel.get("datasource"), templating)
    queries: list[dict[str, str]] = []
    reason: Optional[str] = None
    ds_out = panel_ds
    for t in panel.get("targets") or []:
        if not isinstance(t, dict) or t.get("hide"):
            continue
        tds = _resolve_ds(t.get("datasource"), templating) or panel_ds
        if tds and tds.get("type") == "__expr__" or "expression" in t:
            reason = "수식(Expression) 쿼리가 있는 패널은 직접 그리지 않습니다"
            break
        if tds is None:
            reason = "데이터소스를 정하지 못했습니다(기본 데이터소스·변수)"
            break
        if tds.get("type") != "prometheus" or not t.get("expr"):
            reason = "Prometheus 쿼리만 직접 그립니다"
            break
        ds_out = tds
        queries.append({"ref_id": str(t.get("refId") or chr(65 + len(queries))), "expr": str(t["expr"])[:2000]})
        if len(queries) >= MAX_QUERIES:
            break
    if reason is None:
        if ptype not in LIVE_PANEL_TYPES:
            reason = f"{ptype or '알 수 없는'} 패널은 직접 그리지 않습니다"
        elif panel.get("transformations"):
            reason = "변환(transformations)이 있는 패널은 직접 그리지 않습니다"
        elif not queries:
            reason = "보이는 쿼리가 없습니다"
    return {"type": ptype, "title": str(panel.get("title") or ""), "unit": unit, "datasource": ds_out,
            "queries": queries, "supported": reason is None, "reason": reason}


async def _get_dashboard(base: str, uid: str, org_id: int, token: Optional[str], verify: bool) -> dict[str, Any]:
    key = (base, uid, org_id)
    now = time.monotonic()
    with _dash_lock:
        hit = _dash_cache.get(key)
        if hit and hit[0] > now:
            return hit[1]
    async with httpx.AsyncClient(timeout=_TIMEOUT, verify=verify) as client:
        resp = await client.get(f"{base}/api/dashboards/uid/{uid}", headers=_headers(token, org_id))
    if resp.status_code in (401, 403):
        raise GrafanaError(f"Grafana 가 거절했습니다({resp.status_code}) — 서비스 계정 토큰과 대시보드 권한을 확인하세요.")
    if resp.status_code == 404:
        raise GrafanaError("대시보드를 찾지 못했습니다(UID·조직 확인).")
    if resp.status_code != 200:
        raise GrafanaError(f"Grafana 응답 {resp.status_code}")
    body = resp.json()
    with _dash_lock:
        _dash_cache[key] = (now + _DASH_TTL, body)
    return body


async def _embed_allowed(base: str, verify: bool) -> Optional[bool]:
    """로그인 화면 응답에 X-Frame-Options 가 있으면 임베드가 막혀 있다(``allow_embedding`` 꺼짐)."""
    try:
        async with httpx.AsyncClient(timeout=5.0, verify=verify, follow_redirects=False) as client:
            resp = await client.get(f"{base}/login")
        return "x-frame-options" not in {k.lower() for k in resp.headers}
    except Exception:  # noqa: BLE001
        return None


async def inspect(db: Session, url: str) -> dict[str, Any]:
    """공유 주소 → 읽은 정보 + 패널 분석. 주소 형식 오류만 ``GrafanaError``, Grafana 호출 실패는 ``error`` 로."""
    parsed = parse_share_url(url)
    settings = get_settings(db)
    out: dict[str, Any] = {"parsed": parsed, "host_allowed": parsed["host"] in settings["hosts"],
                           "has_token": settings["has_token"], "panel": None, "embed_allowed": None, "error": None}
    if not out["host_allowed"]:
        out["error"] = f"허용되지 않은 Grafana 호스트입니다 — Grafana 연결 설정에 {parsed['host']} 를 추가하세요."
        return out
    verify = settings["verify_tls"]
    try:
        body = await _get_dashboard(parsed["base"], parsed["uid"], parsed["org_id"], _token(db), verify)
        dash = body.get("dashboard") or {}
        panel = _find_panel(dash.get("panels") or [], parsed["panel_id"])
        if panel is None:
            out["error"] = f"대시보드에 패널 {parsed['panel_id']} 이 없습니다."
        else:
            out["panel"] = analyze_panel(panel, (dash.get("templating") or {}).get("list") or [])
            out["dashboard_title"] = str(dash.get("title") or "")
    except GrafanaError as exc:
        out["error"] = str(exc)
    except Exception as exc:  # noqa: BLE001 — fail-safe
        out["error"] = f"Grafana 에 닿지 못했습니다: {str(exc)[:160]}"
    out["embed_allowed"] = await _embed_allowed(parsed["base"], verify)
    return out


# ── 저장 형식 ─────────────────────────────────────────────────────────────────

def clean_grafana(raw: Any) -> Optional[dict[str, Any]]:
    """차트 정의의 ``grafana`` 부분 — 형식이 틀리면 None(저장하지 않음)."""
    if not isinstance(raw, dict):
        return None
    base = str(raw.get("base") or "").strip().rstrip("/")
    parts = urlsplit(base)
    uid = str(raw.get("uid") or "")
    if parts.scheme not in ("http", "https") or not parts.netloc or not _UID_RE.match(uid):
        return None
    try:
        panel_id = int(raw.get("panel_id"))
        org_id = int(raw.get("org_id") or 1)
    except (TypeError, ValueError):
        return None
    mode = raw.get("mode") if raw.get("mode") in ("live", "embed") else None
    if mode is None:
        return None
    variables = _clean_vars(raw.get("vars"))
    out: dict[str, Any] = {"base": base, "uid": uid, "slug": str(raw.get("slug") or "")[:120], "panel_id": panel_id,
                           "org_id": org_id, "mode": mode, "vars": variables,
                           "panel_type": str(raw.get("panel_type") or "")[:40],
                           "from": str(raw.get("from") or "")[:40], "to": str(raw.get("to") or "")[:40]}
    if mode == "live":
        ds = raw.get("datasource") if isinstance(raw.get("datasource"), dict) else {}
        queries = [{"ref_id": str(q.get("ref_id") or "A")[:8], "expr": str(q.get("expr") or "")[:2000]}
                   for q in (raw.get("queries") or [])[:MAX_QUERIES] if isinstance(q, dict) and q.get("expr")]
        if not ds.get("uid") or not queries:
            return None
        out["datasource"] = {"uid": str(ds["uid"])[:64], "type": str(ds.get("type") or "prometheus")[:32]}
        out["queries"] = queries
    return out


def _clean_vars(raw: Any) -> list[dict[str, str]]:
    """``[{name, value}]`` (또는 예전 ``{name: value}``) → 이름 중복 없는 목록."""
    pairs = raw.items() if isinstance(raw, dict) else (
        (x.get("name"), x.get("value")) for x in raw if isinstance(x, dict)) if isinstance(raw, list) else ()
    out: list[dict[str, str]] = []
    for k, v in pairs:
        k = str(k or "")
        if _VAR_RE.match(k) and all(x["name"] != k for x in out) and len(out) < MAX_VARS:
            out.append({"name": k, "value": str(v if v is not None else "")[:200]})
    return out


def var_map(variables: list[dict[str, str]]) -> dict[str, str]:
    return {x["name"]: x["value"] for x in variables or []}


def public_view(g: dict[str, Any]) -> dict[str, Any]:
    """화면에 내려 줄 부분 — 쿼리는 관리자 편집용으로만 필요하지만 비밀이 아니므로 그대로 둔다."""
    return {k: g.get(k) for k in ("base", "uid", "slug", "panel_id", "org_id", "mode", "vars", "panel_type", "from", "to")}


_REL_RE = re.compile(r"^now-(\d{1,4})([smhdw])$")


def fixed_duration(g: dict[str, Any]) -> Optional[int]:
    """공유 주소의 ``from=now-6h&to=now`` 같은 상대 범위 → 초. 절대 시각·다른 형식이면 None(화면 범위를 쓴다)."""
    m = _REL_RE.match(str(g.get("from") or ""))
    if not m or (g.get("to") or "now") != "now":
        return None
    return min(int(m.group(1)) * {"s": 1, "m": 60, "h": 3600, "d": 86400, "w": 604800}[m.group(2)], 30 * 86400)


# ── 질의 ──────────────────────────────────────────────────────────────────────

_BUILTINS = ("$__rate_interval", "${__rate_interval}", "$__interval", "${__interval}")


def substitute(expr: str, cluster: str, variables: dict[str, str], window: str, duration_s: int) -> str:
    """Grafana 변수 → 값. ``$cluster`` 로 매핑된 변수는 클러스터 이름이 된다."""
    out = expr
    for b in _BUILTINS:
        out = out.replace(b, window)
    out = out.replace("${__range}", f"{duration_s}s").replace("$__range", f"{duration_s}s")
    for name in sorted(variables, key=len, reverse=True):
        val = cluster if variables[name] == "$cluster" else variables[name]
        out = re.sub(r"\$\{" + re.escape(name) + r"(:[a-z]+)?\}", lambda _m: val, out)
        out = out.replace(f"[[{name}]]", val)
        out = re.sub(r"\$" + re.escape(name) + r"(?![A-Za-z0-9_])", lambda _m: val, out)
    return re.sub(r"\$cluster(?![A-Za-z0-9_])", lambda _m: cluster, out)


def frames_to_points(result: dict[str, Any]) -> list[list[float]]:
    """``/api/ds/query`` 한 refId 결과 → 첫 시계열의 [[초, 값], ...]."""
    for frame in result.get("frames") or []:
        fields = ((frame.get("schema") or {}).get("fields")) or []
        values = ((frame.get("data") or {}).get("values")) or []
        ti = next((i for i, f in enumerate(fields) if f.get("type") == "time"), None)
        vi = next((i for i, f in enumerate(fields) if f.get("type") == "number"), None)
        if ti is None or vi is None or ti >= len(values) or vi >= len(values):
            continue
        pts: list[list[float]] = []
        for t, v in zip(values[ti], values[vi]):
            if t is None or v is None:
                continue
            try:
                fv = float(v)
            except (TypeError, ValueError):
                continue
            if fv != fv or fv in (float("inf"), float("-inf")):
                continue
            pts.append([float(t) / 1000.0, round(fv, 3)])
        if pts:
            return pts
    return []


async def query_series(db_token: Optional[str], verify: bool, g: dict[str, Any], cluster: str, start: float, end: float,
                       step_s: int, window: str) -> dict[str, Any]:
    """live 차트 한 클러스터 — 첫 쿼리의 첫 시계열. 실패는 {"status": "error"}."""
    q = g["queries"][0]
    expr = substitute(q["expr"], cluster, var_map(g.get("vars") or []), window, int(end - start))
    body = {
        "queries": [{"refId": q["ref_id"], "datasource": g["datasource"], "expr": expr, "range": True,
                     "intervalMs": step_s * 1000, "maxDataPoints": 400}],
        "from": str(int(start * 1000)), "to": str(int(end * 1000)),
    }
    try:
        async with httpx.AsyncClient(timeout=_TIMEOUT, verify=verify) as client:
            resp = await client.post(f"{g['base']}/api/ds/query", json=body,
                                     headers={**_headers(db_token, g["org_id"]), "Content-Type": "application/json"})
        if resp.status_code in (401, 403):
            return {"status": "error", "error": f"Grafana 거절({resp.status_code}) — 토큰 확인"}
        data = resp.json() if resp.content else {}
        res = (data.get("results") or {}).get(q["ref_id"]) or {}
        if res.get("error"):
            return {"status": "error", "error": str(res["error"])[:160]}
        if resp.status_code >= 400:
            return {"status": "error", "error": f"Grafana 응답 {resp.status_code}"}
        return {"status": "ok", "points": frames_to_points(res)}
    except Exception as exc:  # noqa: BLE001 — fail-safe
        return {"status": "error", "error": str(exc)[:160]}


def query_context(db: Session) -> tuple[Optional[str], bool, list[str]]:
    s = get_settings(db)
    return _token(db), s["verify_tls"], s["hosts"]
