"""노드 인스펙터 보고서 — 실행 1건을 텍스트·JSON 으로 내보낸다(화면의 「텍스트 보고서」「JSON 내보내기」).

결과 문장은 판정 때 만든 ``message`` 를 그대로 쓴다(화면·보고서가 같은 문장). 사실 원본(``facts``)과
실행 로그는 넣지 않는다 — 보고서는 공유용이고, 로그의 실제 명령 줄은 관리자만 화면에서 본다.
"""
from __future__ import annotations

from typing import Any

from app.models.node_inspector import NodeInspectRun
from app.services.number_format import fmt_num

STATUS_LABEL = {"fail": "실패", "error": "수집 실패", "warn": "경고", "pass": "통과", "skip": "해당 없음"}
MODE_LABEL = {"regular": "정기 점검", "preupgrade": "업그레이드 전", "prejoin": "노드 추가 전"}
MATRIX_LABEL = {"kubelet": "kubelet", "containerd": "컨테이너 런타임", "kernel": "커널", "os_image": "OS",
                "pep_agent": "PEP 에이전트"}


def _ts(v) -> str:
    return v.strftime("%Y-%m-%d %H:%M:%S UTC") if v else "—"


def file_stem(run: NodeInspectRun, cluster_name: str) -> str:
    stamp = run.started_at.strftime("%Y%m%d-%H%M") if run.started_at else "run"
    safe = "".join(ch if ch.isalnum() or ch in "-_." else "-" for ch in cluster_name) or "cluster"
    return f"node-inspector-{safe}-{run.seq}-{stamp}"


def as_json(run: NodeInspectRun, cluster_name: str) -> dict[str, Any]:
    from app.services.node_inspector.service import node_rows

    return {
        "cluster": cluster_name, "run": run.seq, "mode": run.mode, "status": run.status,
        "requested_by": run.requested_by,
        "started_at": run.started_at.isoformat() if run.started_at else None,
        "finished_at": run.finished_at.isoformat() if run.finished_at else None,
        "node_count": run.node_count, "inspected_count": run.inspected_count,
        "skipped_nodes": (run.options or {}).get("_skipped") or {},
        "summary": run.summary or {}, "ack": run.ack,
        "findings": [{k: f.get(k) for k in ("check_id", "title", "status", "severity", "message", "rule", "nodes",
                                            "error_nodes", "new_nodes", "evidence", "remediation")}
                     for f in run.findings or []],
        "nodes": node_rows(run),
        "version_matrix": run.version_matrix or {},
        "error": run.error,
    }


def as_text(run: NodeInspectRun, cluster_name: str) -> str:
    s = run.summary or {}
    out = [
        f"K8S 인스펙터 노드 검사 보고서 — {cluster_name} #{run.seq}",
        f"모드      {MODE_LABEL.get(run.mode, run.mode)}",
        f"실행      {_ts(run.started_at)} ~ {_ts(run.finished_at)} · 요청 {run.requested_by or 'system'}",
        f"대상      {fmt_num(run.inspected_count or 0)}/{fmt_num(run.node_count or 0)}대 검사",
        f"요약      실패 {fmt_num(s.get('fail', 0))} · 수집 실패 {fmt_num(s.get('error', 0))} · 경고 {fmt_num(s.get('warn', 0))} · "
        f"통과 {fmt_num(s.get('pass', 0))} · 해당 없음 {fmt_num(s.get('skip', 0))}",
    ]
    if s.get("previous_seq"):
        out.append(f"직전 대비  #{s['previous_seq']} 대비 새로 {s.get('new', 0)} · 해소 {s.get('resolved', 0)}")
    skipped = (run.options or {}).get("_skipped") or {}
    if skipped:
        out.append("제외      " + ", ".join(f"{n}({why})" for n, why in sorted(skipped.items())))
    if run.ack:
        out.append(f"경고 확인  {run.ack.get('by')} · {run.ack.get('at')}" + (f" · {run.ack['note']}" if run.ack.get("note") else ""))
    if run.error:
        out.append(f"오류      {run.error}")
    out += ["", "── 검사 결과 ─────────────────────────────"]
    for f in run.findings or []:
        out.append(f"[{STATUS_LABEL.get(f['status'], f['status'])}] {f.get('message') or f.get('title')}  ({f['check_id']})")
        if f["status"] in ("warn", "fail"):
            if f.get("nodes"):
                out.append(f"    해당 노드: {', '.join(f['nodes'])}")
            if f.get("rule"):
                out.append(f"    기준: {f['rule']}")
            rem = f.get("remediation") or {}
            for cmd in rem.get("commands") or []:
                out.append(f"    조치: {cmd}")
            for cmd in rem.get("persist") or []:
                out.append(f"    영구: {cmd}")
        if f.get("error_nodes"):
            out.append(f"    읽지 못한 노드: {', '.join(f['error_nodes'])}")
    matrix = run.version_matrix or {}
    if matrix:
        out += ["", "── 버전 ─────────────────────────────────"]
        for key, label in MATRIX_LABEL.items():
            vals = matrix.get(key) or {}
            if not vals:
                continue
            out.append(f"{label}")
            for v, nodes in sorted(vals.items(), key=lambda kv: -len(kv[1])):
                out.append(f"    {v}  {len(nodes):,}대" + (f" — {', '.join(nodes)}" if len(vals) > 1 else ""))
    return "\n".join(out) + "\n"
