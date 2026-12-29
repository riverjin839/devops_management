"""노드 인스펙터 판정 — DB·네트워크 없는 순수 함수(단위 테스트 대상).

입력
- ``facts`` : ``{node: {"api": {...}, "agent": {...}, "errors": {"api": 사유, "agent": 사유}}}``
  - ``api``   : K8S nodeInfo — roles, group, kubelet, runtime, kernel, os_image, kube_proxy, internal_ip, ready
  - ``agent`` : 노드 파라미터 에이전트 — state, version, age_sec, params{param: {runtime, ok, operator, expected, reason, reported}}
  - ``ssh``   : SSH 묶음 수집 — {check_id: 값 | {value, display}}, ``ssh_errors`` {check_id: 사유}
- ``checks``: 직렬화된 검사 정의(``checks.serialize``) 목록 — 켜진 것만, 모드로 이미 거른 것
- ``ctx``   : ``{"compare_by", "min_group_size", "agent_ok_states", "targets": [노드], "skipped": {노드: 사유},
  "ssh": SSH 수집을 했는가}`` — SSH 없이 돌린 실행에서 SSH 검사는 '해당 없음'.

출력: 검사 하나당 finding 1개 + 맨 앞 ``inspector.ran``(몇 대에서 읽었는지).
상태: ``pass`` · ``warn`` · ``fail`` · ``error``(판정할 사실이 없음) · ``skip``(해당 없음).
수집 실패 노드는 분모에서 빼고 ``error_nodes`` 로 따로 보인다 — 수집 실패를 '실패'로 세지 않는다.
"""
from __future__ import annotations

import re
from typing import Any, Optional

from app.services.node_inspector import cross
from app.services.node_inspector import messages as MSG
from app.services.node_param_watch.rules import check_expected, node_matches, normalize_value

STATUS_ORDER = {"fail": 0, "error": 1, "warn": 2, "pass": 3, "skip": 4}
MISSING = "보고 없음"


class FactError(Exception):
    """이 노드에서 이 사실을 읽지 못함 — 사유를 들고 다닌다."""


def _agent_block(fact: dict[str, Any], ctx: dict[str, Any]) -> dict[str, Any]:
    agent = fact.get("agent")
    if not isinstance(agent, dict):
        raise FactError((fact.get("errors") or {}).get("agent") or "에이전트 보고 없음")
    if agent.get("state") not in (ctx.get("agent_ok_states") or ["reporting", "late"]):
        age = agent.get("age_sec")
        mins = f" · 마지막 보고 {int(age) // 60:,}분 전" if isinstance(age, (int, float)) else ""
        raise FactError(f"에이전트 {agent.get('state') or '상태 모름'}{mins}")
    return agent


def read_fact(fact: dict[str, Any], path: str, ctx: dict[str, Any], *, missing_ok: bool = False) -> Any:
    """사실 경로 → 값. 못 읽으면 ``FactError``. ``missing_ok`` 면 에이전트가 없을 때 None(= 보고 없음)."""
    if path.startswith("sysctl:"):
        param = path.split(":", 1)[1]
        agent = _agent_block(fact, ctx)
        st = (agent.get("params") or {}).get(param)
        if not isinstance(st, dict) or not st.get("reported", True):
            raise FactError(f"에이전트가 {param} 을 보고하지 않음 (OS 파라미터 감시 규칙에 없으면 보고하지 않습니다)")
        return st
    src, _, key = path.partition(".")
    if src == "ssh":
        ssh = fact.get("ssh")
        if not isinstance(ssh, dict):
            raise FactError((fact.get("errors") or {}).get("ssh") or "SSH 수집 안 함")
        errs = fact.get("ssh_errors") or {}
        if key in errs:
            raise FactError(errs[key])
        if key not in ssh:
            raise FactError("SSH 출력 없음")
        return ssh[key]
    if src == "api":
        api = fact.get("api")
        if not isinstance(api, dict):
            raise FactError((fact.get("errors") or {}).get("api") or "K8S API 에 노드가 없음")
        return api.get(key)
    if src == "agent":
        try:
            agent = _agent_block(fact, ctx)
        except FactError:
            if missing_ok:
                return None
            raise
        return agent.get(key)
    raise FactError(f"이 단계에서 지원하지 않는 사실 경로: {path}")


def split_display(raw: Any) -> tuple[Any, Any]:
    """SSH 파서가 낸 ``{"value", "display"}`` → (비교 값, 화면 값). 그 밖의 값은 둘이 같다."""
    if isinstance(raw, dict) and "value" in raw:
        return raw.get("value"), raw.get("display", raw.get("value"))
    return raw, raw


def _compare(op: str, expected: Optional[str], value: Any) -> tuple[bool, str]:
    actual = normalize_value(value)
    if op in ("eq", "ne", "gte", "lte", "in"):
        return check_expected(op, expected, actual)
    if op == "regex":
        try:
            ok = actual is not None and re.search(expected or "", actual) is not None
        except re.error:
            return False, f"정규식 오류: {expected}"
        return ok, "" if ok else f"{expected} 와 일치하지 않음 (현재 {actual})"
    if op == "empty":
        return (not actual), "" if not actual else f"비어 있어야 함 (현재 {actual})"
    if op == "nonempty":
        return bool(actual), "" if actual else "값이 없음"
    if op == "glob_deny":
        pats = [p.strip() for p in (expected or "").split(",") if p.strip()]
        hit = next((p for p in pats if actual and node_matches(p, actual)), None)
        return hit is None, "" if hit is None else f"금지 목록 {hit} 에 해당"
    return True, ""


def _violation_status(check: dict[str, Any]) -> str:
    return "fail" if check.get("severity") == "fail" else "warn"


def _base(check: dict[str, Any]) -> dict[str, Any]:
    return {
        "check_id": check["check_id"], "title": check.get("title") or check["check_id"],
        "group": check.get("group"), "scope": check.get("scope"), "severity": check.get("severity"),
        "origin": check.get("origin"), "remediation": check.get("remediation") or {},
        "nodes": [], "error_nodes": [], "evidence": [], "evaluated": 0,
    }


def _finish(f: dict[str, Any], check: dict[str, Any], status: str, values: dict[str, Any]) -> dict[str, Any]:
    f["status"] = status
    tmpl = check.get("msg_fail") if status in ("warn", "fail") else check.get("msg_pass")
    if status == "error":
        reasons = sorted({e["value"] for e in f["evidence"] if e.get("tone") == "err"})
        tmpl = check.get("title", "") + " — 판정할 사실을 읽지 못함" + (f" ({reasons[0]})" if reasons else "")
    if status == "skip":
        tmpl = values.pop("_skip_msg", None) or "해당 노드 없음"
    base_vals = {"count": len(f["nodes"]), "nodes": MSG.nodes_text(f["nodes"]), "total": f["evaluated"],
                 "expected": check.get("expected") or ""}
    f["message"] = MSG.fill(tmpl or "", {**base_vals, **values})
    return f


def _error_rows(f: dict[str, Any], errors: dict[str, str]) -> None:
    for node, why in sorted(errors.items()):
        f["error_nodes"].append(node)
        f["evidence"].append({"node": node, "value": why, "verdict": "수집 실패", "tone": "err"})


# ── 노드 단독(local) ─────────────────────────────────────────────────────────

def _eval_local(check: dict[str, Any], facts: dict[str, dict], nodes: list[str], ctx: dict[str, Any]) -> dict[str, Any]:
    f = _base(check)
    op = check.get("op") or "eq"
    path = check["fact"]
    params = check.get("params") or {}
    if op == "glob_deny" and not (check.get("expected") or "").strip():
        f["rule"] = MSG.rule_text(check, ctx)
        return _finish(f, check, "skip", {"_skip_msg": "금지 목록이 비어 있어 검사하지 않음"})
    errors: dict[str, str] = {}
    seen: dict[str, Any] = {}
    hard_nodes: list[str] = []
    rule_override = ""
    for node in nodes:
        try:
            raw = read_fact(facts.get(node) or {}, path, ctx)
        except FactError as e:
            errors[node] = str(e)
            continue
        if path.startswith("sysctl:"):
            # OS 파라미터 감시 규칙에 기준(any 가 아닌 연산자)이 있으면 그 규칙의 판정이 단일 원본이다.
            value = raw.get("runtime")
            if raw.get("operator") and raw.get("operator") != "any":
                ok, why = bool(raw.get("ok")), raw.get("reason") or ""
                rule_override = (f"OS 파라미터 감시 규칙: {MSG.OP_LABELS.get(raw['operator'], raw['operator'])} "
                                 f"{raw.get('expected') or ''}").strip()
            else:
                ok, why = _compare(op, check.get("expected"), value)
        else:
            value, display = split_display(raw)
            ok, why = _compare(op, check.get("expected"), value)
            value = display
            # 2단계 기준 — 경고 기준(op/expected)과 별도로 실패 기준(params.fail_op/fail_expected)에 걸리면 실패.
            if params.get("fail_op"):
                hard, _ = _compare(params["fail_op"], params.get("fail_expected"), split_display(raw)[0])
                if hard:
                    ok = False
                    hard_nodes.append(node)
                    why = f"실패 기준 {MSG.OP_LABELS.get(params['fail_op'], params['fail_op'])} {params.get('fail_expected') or ''}".strip()
        f["evaluated"] += 1
        seen[node] = normalize_value(value)
        if not ok:
            f["nodes"].append(node)
            tone = "bad" if (_violation_status(check) == "fail" or node in hard_nodes) else "warn"
            f["evidence"].append({"node": node, "value": seen[node] if seen[node] is not None else "없음",
                                  "verdict": why or "기준과 다름", "tone": tone})
    f["rule"] = MSG.rule_text(check, ctx, rule_override)
    # 정상 노드는 대표 몇 개만 근거에 남긴다(펼쳤을 때 비교 기준이 보이게).
    ok_nodes = [n for n in nodes if n in seen and n not in f["nodes"]]
    for n in ok_nodes[:2]:
        f["evidence"].append({"node": n, "value": seen[n] if seen[n] is not None else "없음", "verdict": "정상", "tone": "ok"})
    _error_rows(f, errors)
    uniq = {v for v in seen.values()}
    vals = {"value": next(iter(uniq)) if len(uniq) == 1 else "", "values": ", ".join(sorted(str(v) for v in uniq if v))}
    if f["evaluated"] == 0:
        return _finish(f, check, "error" if errors else "skip", vals)
    if hard_nodes:
        return _finish(f, check, "fail", vals)
    return _finish(f, check, _violation_status(check) if f["nodes"] else "pass", vals)


# ── 노드 간(cross, 다수결) ───────────────────────────────────────────────────

def _eval_majority(check: dict[str, Any], facts: dict[str, dict], nodes: list[str], ctx: dict[str, Any]) -> dict[str, Any]:
    f = _base(check)
    params = check.get("params") or {}
    missing_flag = params.get("missing") == "flag"
    empty_skip = bool(params.get("empty_skip"))
    min_size = int(ctx.get("min_group_size") or 3)
    groups = ctx.get("groups") or {}
    errors: dict[str, str] = {}
    values: dict[str, Any] = {}
    for node in nodes:
        try:
            v = read_fact(facts.get(node) or {}, check["fact"], ctx, missing_ok=missing_flag)
        except FactError as e:
            errors[node] = str(e)
            continue
        v = normalize_value(split_display(v)[1])
        if not v:
            if missing_flag:
                v = MISSING
            elif empty_skip:
                continue
            else:
                v = "없음"
        values[node] = v
    f["evaluated"] = len(values)
    f["rule"] = MSG.rule_text(check, ctx)
    if not values:
        _error_rows(f, errors)
        if errors:
            return _finish(f, check, "error", {})
        return _finish(f, check, "skip", {"_skip_msg": params.get("skip_msg") or "보고한 노드가 없어 검사하지 않음"})

    status_fail = False
    majorities: list[str] = []
    small_mixed = False
    judged = False  # 다수결이 성립한(min_size 이상) 묶음이 하나라도 있는가
    for group, members in cross.split_groups(values.keys(), groups).items():
        gvals = {n: values[n] for n in members}
        real = {n: v for n, v in gvals.items() if v != MISSING}
        missing_nodes = [n for n, v in gvals.items() if v == MISSING]
        if len(gvals) < min_size:
            if len(set(gvals.values())) > 1:
                small_mixed = True
                f["evidence"].append({"node": f"{group} {len(gvals):,}대", "value": " · ".join(sorted(set(gvals.values()))),
                                      "verdict": f"비교 노드 부족({min_size:,}대 미만)", "tone": "ok"})
            elif gvals:
                majorities.append(next(iter(gvals.values())))
            continue
        judged = True
        maj, tie = cross.majority(real)
        deviating = [n for n, v in real.items() if tie or v != maj] + missing_nodes
        if maj is not None:
            majorities.append(maj)
        for n in sorted(deviating):
            f["nodes"].append(n)
            verdict = "보고 없음" if gvals[n] == MISSING else (f"다수({maj})와 다름" if maj else "다수 없음(동률)")
            f["evidence"].append({"node": n, "value": gvals[n], "verdict": verdict,
                                  "tone": "bad" if _violation_status(check) == "fail" else "warn"})
        rest = [n for n in members if n not in deviating]
        if rest and maj is not None:
            f["evidence"].append({"node": f"그 외 {group} {len(rest):,}대", "value": maj, "verdict": "정상", "tone": "ok"})

    # kubelet 버전 skew — 컨트롤 플레인보다 허용 minor 이상 뒤처지면 심각도와 관계없이 실패.
    skew_max = params.get("skew_minor")
    if skew_max is not None:
        cp = [cross.parse_minor(values.get(n)) for n in values if cross.CONTROL_PLANE in
              ((facts.get(n) or {}).get("api") or {}).get("roles", [])]
        cp = [c for c in cp if c]
        if cp:
            ref = max(cp)
            for n, v in values.items():
                mv = cross.parse_minor(v)
                if mv and mv[0] == ref[0] and ref[1] - mv[1] > int(skew_max):
                    status_fail = True
                    if n not in f["nodes"]:
                        f["nodes"].append(n)
                    for ev in f["evidence"]:
                        if ev["node"] == n:
                            ev["verdict"] += f" · skew {ref[1] - mv[1]}"
                            ev["tone"] = "bad"
                            break
                    else:
                        f["evidence"].append({"node": n, "value": v, "verdict": f"skew {ref[1] - mv[1]}", "tone": "bad"})
    f["nodes"] = sorted(set(f["nodes"]))
    _error_rows(f, errors)
    vals = {"majority": " · ".join(dict.fromkeys(majorities)) or "없음",
            "values": ", ".join(sorted(set(values.values()))),
            "value": next(iter(set(values.values()))) if len(set(values.values())) == 1 else ""}
    if status_fail:
        return _finish(f, check, "fail", vals)
    if f["nodes"]:
        return _finish(f, check, _violation_status(check), vals)
    if small_mixed and not judged:
        return _finish(f, check, "skip", {**vals, "_skip_msg": f"비교할 노드가 부족해 다수결을 하지 않음 (묶음당 {min_size:,}대 미만)"})
    return _finish(f, check, "pass", vals)


# ── 진입점 ───────────────────────────────────────────────────────────────────

def _ran_finding(facts: dict[str, dict], ctx: dict[str, Any]) -> dict[str, Any]:
    targets = list(ctx.get("targets") or sorted(facts))
    skipped = ctx.get("skipped") or {}
    read_ok = [n for n in targets if (facts.get(n) or {}).get("api") or (facts.get(n) or {}).get("agent")
               or isinstance((facts.get(n) or {}).get("ssh"), dict)]
    failed = [n for n in targets if n not in read_ok]
    f = {"check_id": "inspector.ran", "title": "인스펙터가 대상 노드 모두에서 실행됨", "group": "inspector",
         "scope": "cross", "severity": "warn", "origin": "builtin", "remediation": {},
         "nodes": failed, "error_nodes": failed, "evaluated": len(read_ok), "evidence": [], "rule": "대상 노드 전부에서 사실을 읽음"}
    for n in failed:
        errs = (facts.get(n) or {}).get("errors") or {}
        f["evidence"].append({"node": n, "value": "; ".join(v for v in errs.values() if v) or "읽은 사실 없음",
                              "verdict": "수집 실패", "tone": "err"})
    for n, why in sorted(skipped.items()):
        f["evidence"].append({"node": n, "value": why, "verdict": "제외", "tone": "ok"})
    total = len(targets) + len(skipped)
    tail = []
    if failed:
        tail.append(f"{MSG.nodes_text(failed)} 수집 실패")
    if skipped:
        tail.append(f"{MSG.nodes_text(sorted(skipped))} 제외")
    if failed:
        f["status"] = "error"
        f["message"] = f"인스펙터가 노드 {total:,}대 중 {len(read_ok):,}대에서 실행됨 — " + ", ".join(tail)
    else:
        f["status"] = "pass"
        f["message"] = f"인스펙터가 노드 {len(read_ok):,}대 모두에서 실행됨" + (f" ({', '.join(tail)})" if tail else "")
    return f


def evaluate(facts: dict[str, dict], checks: list[dict[str, Any]], ctx: dict[str, Any]) -> list[dict[str, Any]]:
    """전 검사 판정 — finding 목록(상태 순서: 실패 → 수집 실패 → 경고 → 통과 → 해당 없음, 같은 상태는 정의 순)."""
    targets = list(ctx.get("targets") or sorted(facts))
    out = [_ran_finding(facts, ctx)]
    for idx, check in enumerate(checks):
        nodes = [n for n in targets if node_matches(check.get("node_glob"), n)]
        try:
            if not nodes:
                f = _base(check)
                f["rule"] = MSG.rule_text(check, ctx)
                f = _finish(f, check, "skip", {"_skip_msg": f"대상 노드 없음 ({check.get('node_glob')})"})
            elif ctx.get("prejoin") and "ssh" not in (check.get("sources") or []):
                f = _base(check)
                f["rule"] = MSG.rule_text(check, ctx)
                f = _finish(f, check, "skip", {"_skip_msg": "노드 추가 전 — 아직 K8S·에이전트 사실이 없어 검사하지 않음"})
            elif "ssh" in (check.get("sources") or []) and not ctx.get("ssh"):
                f = _base(check)
                f["rule"] = MSG.rule_text(check, ctx)
                f = _finish(f, check, "skip", {"_skip_msg": "SSH 접속 정보 없이 실행해 검사하지 않음"})
            elif (check.get("op") == "majority") or check.get("scope") == "cross":
                f = _eval_majority(check, facts, nodes, ctx)
            else:
                f = _eval_local(check, facts, nodes, ctx)
        except Exception as e:  # noqa: BLE001 — 한 검사 오류가 실행 전체를 막지 않게
            f = _base(check)
            f.update({"status": "error", "rule": "", "message": f"{check.get('title') or check['check_id']} — 판정 오류: {str(e)[:200]}"})
        f["order"] = idx
        out.append(f)
    out.sort(key=lambda x: (STATUS_ORDER.get(x["status"], 9), x.get("order", -1)))
    return out


def summarize(findings: list[dict[str, Any]]) -> dict[str, int]:
    out = {"pass": 0, "warn": 0, "fail": 0, "error": 0, "skip": 0}
    for f in findings:
        out[f["status"]] = out.get(f["status"], 0) + 1
    return out


def diff_previous(findings: list[dict[str, Any]], previous: Optional[list[dict[str, Any]]]) -> dict[str, int]:
    """직전 실행 대비 — (검사, 노드) 단위로 새로 생긴 문제에 ``new_nodes`` 를 달고 새로/해소 수를 센다."""
    def problems(fs: list[dict[str, Any]]) -> set[tuple[str, str]]:
        out: set[tuple[str, str]] = set()
        for f in fs or []:
            if f.get("status") in ("warn", "fail"):
                for n in f.get("nodes") or ["*"]:
                    out.add((f["check_id"], n))
        return out

    now = problems(findings)
    if previous is None:
        for f in findings:
            f["new_nodes"] = []
        return {"new": 0, "resolved": 0}
    before = problems(previous)
    for f in findings:
        f["new_nodes"] = sorted(n for (c, n) in now - before if c == f["check_id"] and n != "*")
        if f.get("status") in ("warn", "fail") and not f.get("nodes") and (f["check_id"], "*") in now - before:
            f["new_nodes"] = ["*"]
    return {"new": len(now - before), "resolved": len(before - now)}
