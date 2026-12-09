"""운영 점검 리포트 — 숫자·표는 코드가 결정적으로 집계하고, LLM 은 요약 문장과 권장 조치만 쓴다.

- 범위: 클러스터별(``scope_key`` = 클러스터 id) + 전체 1건(``scope_key`` = "all"). (scope_key, 날짜) 당 1행, 다시 만들면 덮어쓴다.
- 날짜는 설정 시간대(기본 Asia/Seoul) 기준 하루.
- LLM 이 없으면 집계만으로 리포트를 만들고 ``degraded`` 로 표시한다.
"""
from __future__ import annotations

from datetime import date, datetime, time, timedelta
from typing import Any, Optional
from zoneinfo import ZoneInfo

from sqlalchemy.orm import Session

from app.models.llm_ops import LlmOpsFinding, LlmOpsReport
from app.services.llm_ops.analyzer import extract_json
from app.services.llm_ops.runlog import RunLog, fmt_llm_line, llm_meta

STATUS_RANK = {"healthy": 0, "warning": 1, "critical": 2}
SEV_LABEL = {"critical": "심각", "warning": "경고", "info": "정보"}
STATUS_LABEL = {"healthy": "정상", "warning": "경고", "critical": "심각"}

REPORT_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {"summary": {"type": "string"}, "recommendations": {"type": "array", "items": {"type": "string"}}},
    "required": ["summary"],
}


def day_bounds_utc(day: date, tz: str) -> tuple[datetime, datetime]:
    z = ZoneInfo(tz)
    start = datetime.combine(day, time.min, tzinfo=z).astimezone(ZoneInfo("UTC")).replace(tzinfo=None)
    return start, start + timedelta(days=1)


def local_today(tz: str) -> date:
    return datetime.now(ZoneInfo(tz)).date()


def cluster_stats(db: Session, cluster, day: date, tz: str, carryover_days: int) -> dict[str, Any]:
    """클러스터 하루 집계 — LLM 과 무관한 결정적 값."""
    from app.models.alert_event import AlertEvent
    from app.models.check_matrix import CheckMatrixResult

    start, end = day_bounds_utc(day, tz)
    f_all = db.query(LlmOpsFinding).filter(LlmOpsFinding.cluster_id == cluster.id).all()
    open_ = [f for f in f_all if f.state in ("open", "acked")]
    carry_cut = end - timedelta(days=carryover_days)
    matrix = {"healthy": 0, "warning": 0, "critical": 0, "pending": 0}
    for (st,) in db.query(CheckMatrixResult.status).filter(CheckMatrixResult.cluster_id == cluster.id).all():
        key = getattr(st, "value", str(st))
        matrix[key] = matrix.get(key, 0) + 1
    alerts_fired = (db.query(AlertEvent).filter(AlertEvent.cluster_id == cluster.id, AlertEvent.received_at >= start,
                                                AlertEvent.received_at < end).count())
    alerts_firing = (db.query(AlertEvent).filter(AlertEvent.cluster_id == cluster.id,
                                                 AlertEvent.status == "firing").count())
    issues = {
        "open": len(open_),
        "critical": sum(1 for f in open_ if f.severity == "critical"),
        "warning": sum(1 for f in open_ if f.severity == "warning"),
        "new": sum(1 for f in f_all if start <= f.first_seen < end),
        "resolved": sum(1 for f in f_all if f.resolved_at and start <= f.resolved_at < end),
        "carryover": sum(1 for f in open_ if f.first_seen < carry_cut),
    }
    status = "critical" if issues["critical"] or matrix.get("critical") else (
        "warning" if issues["warning"] or matrix.get("warning") else "healthy")
    top = sorted(open_, key=lambda f: (0 if f.severity == "critical" else 1, -(f.occurrences or 0)))[:10]
    return {
        "cluster_id": str(cluster.id), "cluster_name": cluster.name, "status": status,
        "matrix": matrix, "alerts": {"received": alerts_fired, "firing": alerts_firing}, "issues": issues,
        "top": [{"id": str(f.id), "severity": f.severity, "title": f.title, "state": f.state,
                 "occurrences": f.occurrences, "first_seen": f.first_seen.isoformat() + "Z",
                 "steps": len(f.guide_steps or []), "carryover": f.first_seen < carry_cut} for f in top],
    }


def merge_stats(per: list[dict[str, Any]]) -> dict[str, Any]:
    tot_issues = {k: sum(p["issues"][k] for p in per) for k in ("open", "critical", "warning", "new", "resolved", "carryover")}
    tot_matrix: dict[str, int] = {}
    for p in per:
        for k, v in p["matrix"].items():
            tot_matrix[k] = tot_matrix.get(k, 0) + v
    status = max((p["status"] for p in per), key=lambda s: STATUS_RANK[s], default="healthy")
    return {"status": status, "clusters": len(per), "issues": tot_issues, "matrix": tot_matrix,
            "alerts": {"received": sum(p["alerts"]["received"] for p in per),
                       "firing": sum(p["alerts"]["firing"] for p in per)},
            "per_cluster": [{k: p[k] for k in ("cluster_id", "cluster_name", "status", "issues", "alerts")} for p in per]}


def render_markdown(title: str, day: date, stats: dict[str, Any], narrative: dict[str, Any], degraded: bool,
                    per: list[dict[str, Any]]) -> str:
    i = stats["issues"]
    lines = [f"# {title}", "", f"- 날짜: {day.isoformat()}",
             f"- 종합: **{STATUS_LABEL[stats['status']]}** — 열린 이슈 {i['open']} (심각 {i['critical']} · 경고 {i['warning']})"
             f" · 신규 {i['new']} · 해결 {i['resolved']} · 이월 {i['carryover']}", ""]
    lines += ["## 요약", ""]
    if narrative.get("summary"):
        lines += [narrative["summary"], ""]
    else:
        lines += ["LLM 을 쓸 수 없어 집계만 실었습니다." if degraded else "요약 없음", ""]
    if narrative.get("recommendations"):
        lines += ["### 권장 조치", ""] + [f"{n}. {r}" for n, r in enumerate(narrative["recommendations"], 1)] + [""]
    lines += ["## 집계 (코드 집계 — LLM 아님)", "", "| 클러스터 | 상태 | 심각 | 경고 | 신규 | 해결 | 이월 | 알람(수신/발생 중) |",
              "|---|---|---|---|---|---|---|---|"]
    for p in per:
        pi = p["issues"]
        lines.append(f"| {p['cluster_name']} | {STATUS_LABEL[p['status']]} | {pi['critical']} | {pi['warning']} | {pi['new']}"
                     f" | {pi['resolved']} | {pi['carryover']} | {p['alerts']['received']}/{p['alerts']['firing']} |")
    m = stats["matrix"]
    lines += ["", f"점검 매트릭스 현재 결과: 정상 {m.get('healthy', 0)} · 경고 {m.get('warning', 0)} · 심각 {m.get('critical', 0)}"
              f" · 대기 {m.get('pending', 0)}", ""]
    tops = [(p["cluster_name"], t) for p in per for t in p["top"]]
    if tops:
        lines += ["## 주요 이슈", ""]
        for name, t in tops[:20]:
            lines.append(f"- [{SEV_LABEL.get(t['severity'], t['severity'])}] {name} · {t['title']}"
                         f" (발생 {t['occurrences']}회{' · 이월' if t['carryover'] else ''})")
        lines.append("")
    return "\n".join(lines)


async def _narrate(db: Session, rl: RunLog, title: str, stats: dict[str, Any], per: list[dict[str, Any]]):
    from app.services.llm import llm_service
    from app.services.llm.prompts import wrap_untrusted

    facts = [f"{title}", f"종합 상태: {stats['status']}", f"이슈: {stats['issues']}", f"알람: {stats['alerts']}"]
    for p in per:
        facts.append(f"- {p['cluster_name']}: 상태 {p['status']}, 이슈 {p['issues']}")
        for t in p["top"][:5]:
            facts.append(f"  · [{t['severity']}] {t['title']} (발생 {t['occurrences']}회, 이월 {t['carryover']})")
    result = await llm_service.chat_for_purpose(
        "ops_daily_report", wrap_untrusted("집계", "\n".join(facts)),
        options={"temperature": 0.2, "json_schema": REPORT_SCHEMA}, db=db)
    rl.log("llm", fmt_llm_line("ops_daily_report", result))
    if result.status != "ok":
        return None, result
    obj = extract_json(result.text) or {}
    summary = str(obj.get("summary") or "").strip()[:3000]
    recs = [str(r).strip()[:400] for r in (obj.get("recommendations") or []) if str(r).strip()][:5]
    if not summary:
        return None, result
    return {"summary": summary, "recommendations": recs}, result


def _upsert(db: Session, scope_key: str, cluster_id, day: date, **values) -> LlmOpsReport:
    row = db.query(LlmOpsReport).filter(LlmOpsReport.scope_key == scope_key, LlmOpsReport.report_date == day).first()
    if row is None:
        row = LlmOpsReport(scope_key=scope_key, cluster_id=cluster_id, report_date=day)
        db.add(row)
    for k, v in values.items():
        setattr(row, k, v)
    db.commit()
    return row


async def generate(db: Session, rl: RunLog, *, day: Optional[date] = None, cluster_ids: Optional[list] = None,
                   trigger: str = "manual", analyze_first: Optional[bool] = None) -> dict[str, Any]:
    """리포트 생성. ``cluster_ids`` 가 하나면 그 클러스터 리포트만, 없으면 전체(+설정에 따라 클러스터별)."""
    from app.models.cluster import Cluster
    from app.services.llm_ops.analyzer import analyze_cluster
    from app.services.llm_ops.settings import get_settings

    cfg = get_settings(db)
    tz = cfg["report_timezone"]
    day = day or local_today(tz)
    q = db.query(Cluster).order_by(Cluster.name)
    if cluster_ids:
        q = q.filter(Cluster.id.in_(cluster_ids))
    clusters = q.all()
    single = bool(cluster_ids) and len(clusters) == 1
    rl.info(f"{day.isoformat()} 운영 점검 리포트 — 클러스터 {len(clusters)}개 ({tz})")
    do_analyze = cfg["report_analyze_first"] if analyze_first is None else analyze_first

    if do_analyze and clusters:
        with rl.stage("analyze", "클러스터별 AI 진단"):
            for c in clusters:
                rl.info(f"── {c.name} 진단")
                try:
                    s = await analyze_cluster(db, c, rl)
                    rl.info(f"{c.name}: 이슈 {s.get('findings', 0)}건")
                except Exception as e:  # noqa: BLE001
                    db.rollback()
                    rl.warn(f"{c.name} 진단 실패 — 이전 이슈로 리포트를 만듭니다: {e}")

    with rl.stage("aggregate", "집계"):
        per = [cluster_stats(db, c, day, tz, int(cfg["carryover_days"])) for c in clusters]
        for p in per:
            i = p["issues"]
            rl.info(f"{p['cluster_name']}: {STATUS_LABEL[p['status']]} · 열림 {i['open']} · 신규 {i['new']} · 해결 {i['resolved']}")

    targets: list[tuple[str, Any, str, list[dict[str, Any]]]] = []
    if single:
        targets.append((str(clusters[0].id), clusters[0].id, f"{clusters[0].name} 운영 점검 리포트", per))
    else:
        targets.append(("all", None, "전체 클러스터 운영 점검 리포트", per))
        if cfg["report_per_cluster"]:
            targets += [(p["cluster_id"], p["cluster_id"], f"{p['cluster_name']} 운영 점검 리포트", [p]) for p in per]

    made: list[dict[str, Any]] = []
    degraded_any = False
    last_result = None
    with rl.stage("narrate", "요약 작성"):
        for scope_key, cid, title, subset in targets:
            stats = merge_stats(subset)
            narrative, last_result = await _narrate(db, rl, title, stats, subset)
            degraded = narrative is None
            degraded_any = degraded_any or degraded
            md = render_markdown(title, day, stats, narrative or {}, degraded, subset)
            row = _upsert(db, scope_key, cid, day, overall_status=stats["status"], stats=stats,
                          narrative=narrative or {}, markdown=md, degraded=degraded, trigger=trigger, run_id=rl.run.id)
            made.append({"id": str(row.id), "scope_key": scope_key, "status": stats["status"], "degraded": degraded})
            rl.info(f"저장: {title} — {STATUS_LABEL[stats['status']]}" + (" (집계만)" if degraded else ""))
    if last_result is not None:
        rl.run.llm = llm_meta(last_result)

    if cfg["notify_in_app"] and made and trigger == "cron":
        try:
            from app.services.user_notify import notify_broadcast

            overall = made[0]
            notify_broadcast(db, type="llm_ops_report", title=f"{day.isoformat()} 운영 점검 리포트 — {STATUS_LABEL[overall['status']]}",
                             body=f"리포트 {len(made)}건", link=f"/manager?tab=ai&report={overall['id']}", roles=("admin",))
            db.commit()
            rl.info("관리자에게 앱 알림을 보냈습니다.")
        except Exception as e:  # noqa: BLE001
            db.rollback()
            rl.warn(f"알림 실패: {e}")
    return {"date": day.isoformat(), "reports": made, "degraded": degraded_any}


async def execute_report(db: Session, run_id, emit=None, *, day: Optional[date] = None,
                         cluster_ids: Optional[list] = None, analyze_first: Optional[bool] = None):
    from app.models.llm_ops import LlmOpsRun
    from app.services.sse import noop_emit

    run = db.get(LlmOpsRun, run_id)
    rl = RunLog(db, run, emit or noop_emit)
    try:
        summary = await generate(db, rl, day=day, cluster_ids=cluster_ids, trigger=run.trigger,
                                 analyze_first=analyze_first)
    except Exception as e:  # noqa: BLE001
        db.rollback()
        rl.error(f"리포트 생성 실패: {e}")
        return rl.finish("failed", error=str(e)[:500])
    return rl.finish("partial" if summary.get("degraded") else "succeeded", summary=summary)
