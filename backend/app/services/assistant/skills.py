"""기능 센터(스킬) — 검증·가시 범위·저장 권한·버전 스냅샷·시드·SKILL.md 변환.

범위
- ``all``     — 모든 사용자에게 보인다. 저장·켜기/끄기는 admin.
- ``project`` — 그 프로젝트를 볼 수 있는 사용자에게 보인다. 저장은 operator 이상(프로젝트를 볼 수 있어야 함).
- ``me``      — 만든 사람에게만 보인다. 저장은 본인.

호출(slug)은 한 사용자에게 보이는 기능 안에서 겹치지 않아야 한다 — 대화에서 ``/slug`` 가 하나로 풀려야 하므로.
"""
from __future__ import annotations

import re
import uuid
from typing import Any, Iterable, Optional

from fastapi import HTTPException, status
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.models.assistant import AssistantSkill, AssistantSkillVersion
from app.models.user import User
from app.services.assistant.tools import TOOL_NAMES

SCOPES = ("me", "project", "all")
EFFORTS = ("low", "medium", "high")
CATEGORIES = ("장애 분석", "로그", "점검", "문서", "위키")
SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9-]{2,31}$")
# 지침에 이런 동사가 있으면 저장을 거부한다 — 도구가 읽기뿐이어도 "실행하라"는 지침 자체를 막는다.
WRITE_VERB_RE = re.compile(r"\b(apply|patch|delete|scale|exec|restart|drain|cordon|uncordon|taint|rollout\s+undo)\b", re.I)
MAX_BODY = 8000
MAX_TEMPLATE = 2000
MAX_EXAMPLES = 2000
SEED_STATE_KEY = "assistant.seeded"


def _role(user: User) -> str:
    return "viewer" if user.role == "user" else (user.role or "viewer")


def is_admin(user: User) -> bool:
    return _role(user) == "admin"


def is_operator(user: User) -> bool:
    return _role(user) in ("admin", "operator")


# ── 가시 범위 ─────────────────────────────────────────────────────────

def visible_query(db: Session, user: User):
    from app.services.assistant.projects import visible_project_ids

    pids = visible_project_ids(db, user)
    conds = [AssistantSkill.scope == "all", (AssistantSkill.scope == "me") & (AssistantSkill.owner == user.username)]
    if pids:
        conds.append((AssistantSkill.scope == "project") & (AssistantSkill.project_id.in_(list(pids))))
    return db.query(AssistantSkill).filter(or_(*conds))


def get_visible(db: Session, skill_id: str, user: User) -> AssistantSkill:
    try:
        sid = uuid.UUID(str(skill_id))
    except ValueError:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "기능을 찾을 수 없습니다.")
    row = visible_query(db, user).filter(AssistantSkill.id == sid).first()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "기능을 찾을 수 없습니다.")
    return row


def can_edit(user: User, skill: AssistantSkill) -> tuple[bool, Optional[str]]:
    """(가능, 불가 사유) — 화면이 버튼을 비활성 + 사유로 그린다."""
    if skill.scope == "all":
        return (True, None) if is_admin(user) else (False, "전체 범위 기능은 관리자만 고칠 수 있습니다")
    if skill.scope == "project":
        return (True, None) if is_operator(user) else (False, "프로젝트 기능은 operator 이상만 고칠 수 있습니다")
    if skill.owner == user.username:
        return True, None
    return False, "본인 기능만 고칠 수 있습니다"


def assert_can_save_scope(db: Session, user: User, scope: str, project_id: Optional[str]) -> None:
    if scope == "all" and not is_admin(user):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "전체 범위는 관리자만 저장할 수 있습니다.")
    if scope == "project":
        if not is_operator(user):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "프로젝트 범위는 operator 이상만 저장할 수 있습니다.")
        from app.services.assistant.projects import get_visible_project

        if not project_id:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "프로젝트 범위에는 프로젝트가 필요합니다.")
        get_visible_project(db, project_id, user)


# ── 검증 ──────────────────────────────────────────────────────────────

def validate(data: dict[str, Any]) -> list[str]:
    """화면과 같은 규칙. 오류 문구 목록(비면 통과)."""
    errs: list[str] = []
    if not (data.get("label") or "").strip():
        errs.append("이름 없음")
    elif len(data["label"]) > 60:
        errs.append("이름 60자 초과")
    slug = data.get("slug") or ""
    if not SLUG_RE.match(slug):
        errs.append("호출 형식: 영문 소문자·숫자·- 3~32자")
    desc = (data.get("description") or "").strip()
    if len(desc) < 10:
        errs.append("설명 10자 이상")
    elif len(desc) > 200:
        errs.append("설명 200자 초과")
    if data.get("category") not in CATEGORIES:
        errs.append("분류 값이 올바르지 않음")
    if data.get("scope") not in SCOPES:
        errs.append("범위 값이 올바르지 않음")
    if data.get("effort") not in EFFORTS:
        errs.append("effort 값이 올바르지 않음")
    tools = data.get("tools") or []
    if not tools:
        errs.append("도구 1개 이상")
    unknown = [t for t in tools if t not in TOOL_NAMES]
    if unknown:
        errs.append(f"없는 도구: {', '.join(unknown)}")
    body = data.get("body") or ""
    if len(body) > MAX_BODY:
        errs.append("지침 8,000자 초과")
    verbs = sorted({m.group(0).lower() for m in WRITE_VERB_RE.finditer(body)})
    if verbs:
        errs.append(f"지침에 쓰기 동사({', '.join(verbs)}) — 실행 지시는 둘 수 없음(제안만)")
    if len(data.get("output_template") or "") > MAX_TEMPLATE:
        errs.append("출력 틀 2,000자 초과")
    if len(data.get("examples") or "") > MAX_EXAMPLES:
        errs.append("예시 질문 2,000자 초과")
    return errs


def assert_slug_free(db: Session, user: User, slug: str, exclude_id: Optional[uuid.UUID] = None) -> None:
    q = visible_query(db, user).filter(AssistantSkill.slug == slug)
    if exclude_id is not None:
        q = q.filter(AssistantSkill.id != exclude_id)
    if q.first() is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, f"호출 중복: /{slug}")


# ── 직렬화·스냅샷 ─────────────────────────────────────────────────────

EDITABLE = ("slug", "label", "description", "category", "scope", "effort", "body", "tools",
            "output_template", "refs", "examples", "enabled", "pinned")


def snapshot(skill: AssistantSkill) -> dict[str, Any]:
    d = {k: getattr(skill, k) for k in EDITABLE}
    d["project_id"] = str(skill.project_id) if skill.project_id else None
    return d


def to_dict(skill: AssistantSkill, user: Optional[User] = None) -> dict[str, Any]:
    d = snapshot(skill)
    d.update(
        id=str(skill.id), owner=skill.owner, is_seed=skill.is_seed, version=skill.version, use_count=skill.use_count or 0,
        updated_by=skill.updated_by,
        created_at=skill.created_at.isoformat() if skill.created_at else None,
        updated_at=skill.updated_at.isoformat() if skill.updated_at else None,
    )
    if user is not None:
        ok, why = can_edit(user, skill)
        d["can_edit"], d["edit_hint"] = ok, why
    return d


def apply_fields(skill: AssistantSkill, data: dict[str, Any], user: User) -> None:
    for k in EDITABLE:
        if k in data:
            setattr(skill, k, data[k])
    pid = data.get("project_id")
    skill.project_id = uuid.UUID(str(pid)) if (skill.scope == "project" and pid) else None
    if skill.scope == "me" and not skill.owner:
        skill.owner = user.username
    skill.updated_by = user.username


def record_version(db: Session, skill: AssistantSkill, user: User) -> None:
    db.add(AssistantSkillVersion(skill_id=skill.id, version=skill.version, snapshot=snapshot(skill), saved_by=user.username))


def normalize(data: dict[str, Any]) -> dict[str, Any]:
    out = dict(data)
    out["slug"] = (out.get("slug") or "").strip().lower()
    out["label"] = (out.get("label") or "").strip()
    out["description"] = (out.get("description") or "").strip()
    out["tools"] = list(dict.fromkeys(out.get("tools") or []))
    out["refs"] = [r for r in (out.get("refs") or []) if isinstance(r, dict) and r.get("title")][:20]
    return out


# ── SKILL.md (Agent Skills 호환) ──────────────────────────────────────

def render_skill_md(d: dict[str, Any]) -> str:
    lines = [
        "---",
        f"name: {d.get('slug', '')}",
        f"description: {d.get('description', '')}",
        "x-pep:",
        f"  label: {d.get('label', '')}",
        f"  category: {d.get('category', '')}",
        f"  scope: {d.get('scope', '')}",
        f"  effort: {d.get('effort', '')}",
        f"  allowed-tools: [{', '.join(d.get('tools') or [])}]",
        f"  pinned: {str(bool(d.get('pinned'))).lower()}",
        f"  enabled: {str(bool(d.get('enabled', True))).lower()}",
        "---",
        "",
        (d.get("body") or "").rstrip(),
    ]
    if d.get("output_template"):
        lines += ["", "## 출력 틀", d["output_template"].rstrip()]
    if d.get("refs"):
        lines += ["", "## 참고 자료"] + [f"- {r.get('kind', '')}: {r.get('title', '')}" for r in d["refs"]]
    ex = [x.strip() for x in (d.get("examples") or "").splitlines() if x.strip()]
    if ex:
        lines += ["", "## 예시 질문"] + [f"- {x}" for x in ex]
    return "\n".join(lines) + "\n"


_SECTION_RE = re.compile(r"^##\s+(출력 틀|참고 자료|예시 질문)\s*$", re.M)


def parse_skill_md(text: str) -> dict[str, Any]:
    """SKILL.md → 편집기 초안(저장 안 함). 모르는 도구는 버리고 ``dropped_tools`` 로 알려 준다."""
    text = text.replace("\r\n", "\n")
    meta: dict[str, str] = {}
    body = text
    m = re.match(r"^---\n(.*?)\n---\n?(.*)$", text, re.S)
    if m:
        for ln in m.group(1).splitlines():
            km = re.match(r"^\s*([A-Za-z-]+):\s*(.*)$", ln)
            if km:
                meta[km.group(1).lower()] = km.group(2).strip()
        body = m.group(2)
    sections: dict[str, str] = {}
    parts = _SECTION_RE.split(body)
    main = parts[0]
    for i in range(1, len(parts) - 1, 2):
        sections[parts[i]] = parts[i + 1].strip()
    raw_tools = [t.strip() for t in meta.get("allowed-tools", "").strip("[]").split(",") if t.strip()]
    tools = [t for t in raw_tools if t in TOOL_NAMES]
    examples = "\n".join(x.lstrip("- ").strip() for x in sections.get("예시 질문", "").splitlines() if x.strip())
    slug = re.sub(r"[^a-z0-9-]", "-", meta.get("name", "").lower()).strip("-")[:32]
    return {
        "slug": slug,
        "label": meta.get("label") or meta.get("name", ""),
        "description": meta.get("description", "")[:200],
        "category": meta.get("category") if meta.get("category") in CATEGORIES else "장애 분석",
        "effort": meta.get("effort") if meta.get("effort") in EFFORTS else "medium",
        "tools": tools,
        "dropped_tools": [t for t in raw_tools if t not in TOOL_NAMES],
        "body": main.strip(),
        "output_template": sections.get("출력 틀", ""),
        "examples": examples,
    }


# ── 시드 ──────────────────────────────────────────────────────────────

_GUARD = "규칙\n- 클러스터를 바꾸는 명령은 실행하지 않는다. 조치는 제안과 PEP 화면 링크만.\n- 근거마다 인용 번호를 단다."

DEFAULT_SKILLS: tuple[dict[str, Any], ...] = (
    dict(slug="pod-triage", label="파드 장애 분석", category="장애 분석", effort="high", pinned=True,
         description="재시작·CrashLoopBackOff·OOMKilled·Pending 파드의 원인을 찾을 때. describe·이전 로그·지표·변경 이력·위키를 대조한다.",
         tools=["k8s_list", "k8s_describe", "k8s_logs", "promql", "changes", "wiki_search"],
         body="# 파드 장애 분석\n\n대상: {{cluster}} / {{namespace}}\n\n1. k8s_list 로 재시작 수·상태가 나쁜 파드부터 고른다.\n"
              "2. k8s_describe 로 lastState·종료 사유·이벤트를 본다.\n3. 종료 사유가 있으면 k8s_logs previous=true 로 직전 로그를 본다.\n"
              "4. 시작 시각 전후 promql(메모리·CPU·GPU)과 changes(배포·설정 변경)를 대조한다.\n5. wiki_search 로 같은 증상의 과거 사건·런북을 찾는다.\n\n" + _GUARD,
         output_template="## 결론\n## 근거\n## 확인 명령\n## 제안 (실행 안 함)",
         examples="파드가 새벽에 계속 재시작됐어\nPending 파드 원인"),
    dict(slug="log-summary", label="로그 요약", category="로그", effort="medium", pinned=True,
         description="긴 파드 로그나 붙여넣은 로그를 오류 패턴·빈도·첫 발생 시각으로 묶어 요약할 때.",
         tools=["k8s_logs", "k8s_list", "wiki_search"],
         body="# 로그 요약\n\n- 같은 메시지는 숫자·id 를 지운 패턴으로 묶어 횟수를 센다.\n- 첫 발생·마지막 발생 시각과 대표 줄 1개를 남긴다.\n"
              "- 비밀값은 이미 가려져 있다. 다시 추정하지 않는다.\n\n" + _GUARD,
         output_template="## 패턴 (횟수순)\n## 처음 나온 오류\n## 추정 원인", examples="이 로그 요약해줘"),
    dict(slug="alarm-cause", label="알람 원인", category="장애 분석", effort="high", pinned=True,
         description="발생 중인 알람의 원인을 지표·이벤트·변경 이력으로 좁힐 때.",
         tools=["alarms", "promql", "k8s_describe", "changes", "wiki_search"],
         body="# 알람 원인\n\n1. alarms 로 열린 알람과 라벨을 본다.\n2. 알람 식의 지표를 promql 로 6시간 범위로 다시 본다.\n"
              "3. 관련 리소스를 describe 하고 changes 로 직전 변경을 찾는다.\n\n" + _GUARD,
         output_template="## 결론\n## 근거\n## 제안 (실행 안 함)", examples="etcd 경고 알람 원인"),
    dict(slug="event-timeline", label="이벤트 타임라인", category="장애 분석", effort="medium",
         description="장애 구간의 K8S 이벤트·알람·변경을 시간순 한 표로 정리할 때.",
         tools=["k8s_list", "alarms", "changes", "check_results"],
         body="# 이벤트 타임라인\n\n- 구간 안의 이벤트·알람·변경·점검 결과를 시각순 표(시각 · 출처 · 대상 · 내용)로 만든다.\n- 같은 원인으로 보이는 줄은 묶어 표시한다.\n\n" + _GUARD,
         output_template="## 타임라인\n## 처음 이상\n## 추정 원인", examples="어제 02시~03시 사이에 무슨 일이 있었어"),
    dict(slug="daily-check", label="일일 점검 요약", category="점검", effort="medium",
         description="오늘 점검 매트릭스·심층 점검·노드 인스펙터 결과에서 이상만 모아 요약할 때.",
         tools=["check_results", "node_inspector", "alarms", "k8s_top"],
         body="# 일일 점검 요약\n\n- 정상 항목은 개수만, 이상 항목은 클러스터·항목·값·직전 대비를 표로.\n- 어제와 같은 이상은 '지속', 새 이상은 '신규'로 표시한다.\n\n" + _GUARD,
         output_template="## 신규 이상\n## 지속 이상\n## 정상 개수", examples="오늘 점검 결과 요약"),
    dict(slug="change-review", label="변경 영향 검토", category="점검", effort="high",
         description="최근 설정·배포 변경이 어떤 서비스에 영향을 줬는지 지표 전후로 비교할 때.",
         tools=["changes", "promql", "k8s_rollout_history", "alarms", "k8s_list"],
         body="# 변경 영향 검토\n\n1. changes 로 기간 안 변경을 찾는다.\n2. 변경 시각 전후 30분 지표(오류율·지연·재시작)를 비교한다.\n3. 변경 뒤 새로 열린 알람을 찾는다.\n\n" + _GUARD,
         output_template="## 변경 목록\n## 영향 있음\n## 영향 없음", examples="어제 배포 뒤 영향 있었어?"),
    dict(slug="weekly-report", label="주간보고 초안", category="문서", effort="medium",
         description="이번 주 완료 업무·장애·변경을 모아 주간보고 초안을 쓸 때.",
         tools=["work_items_search", "alarms", "changes"],
         body="# 주간보고 초안\n\n- 완료 업무는 프로젝트별로 묶어 한 줄씩.\n- 장애는 영향·원인·조치 한 줄씩.\n- 다음 주 예정은 진행 중 업무에서.\n\n" + _GUARD,
         output_template="## 완료\n## 장애\n## 변경\n## 다음 주", examples="이번 주 주간보고 초안"),
    dict(slug="wiki-ingest", label="위키 정리", category="위키", effort="medium", pinned=True,
         description="대화·완료 업무·운영 노트를 위키 페이지 수정안으로 만들 때(관리자 승인 후 반영).",
         tools=["wiki_search", "work_items_search", "ops_notes_search", "changes"],
         body="# 위키 정리\n\n1. wiki_search 로 고칠 페이지를 찾는다(없으면 새 페이지 초안).\n2. 원천에서 사실만 옮기고 원천 링크를 단다.\n3. 결과는 페이지별 수정안(추가·바꿈)으로 낸다.\n\n" + _GUARD,
         output_template="## 대상 페이지\n## 수정안\n## 근거 원천", examples="이 대화 내용 위키에 정리해줘"),
    dict(slug="wiki-lint", label="위키 점검", category="위키", effort="medium", enabled=False,
         description="위키 페이지 간 모순·오래된 값·실제 클러스터와 다른 내용을 찾을 때.",
         tools=["wiki_search", "k8s_list", "k8s_top"],
         body="# 위키 점검\n\n- 같은 대상에 대한 페이지끼리 값이 다르면 모순으로 표시한다.\n- 위키의 노드 수·버전이 실제 조회 값과 다르면 '실제와 다름'.\n\n" + _GUARD,
         output_template="## 모순\n## 실제와 다름\n## 오래됨", examples="gpu-prod 위키 점검"),
    dict(slug="vllm-tuning", label="vLLM 튜닝 점검", category="장애 분석", effort="high",
         description="vLLM 서빙의 KV 캐시·배치·GPU 메모리 설정이 부하에 맞는지 볼 때.",
         tools=["k8s_describe", "promql", "k8s_logs", "wiki_search"],
         body="# vLLM 튜닝 점검\n\n- 컨테이너 인자(max_num_seqs·gpu_memory_utilization·max_model_len)를 describe 로 읽는다.\n"
              "- KV 캐시 사용률·대기 요청·GPU 메모리를 promql 로 본다.\n- OOM·preemption 로그를 찾는다.\n\n" + _GUARD,
         output_template="## 현재 설정\n## 부하 대비\n## 제안 (실행 안 함)", examples="qwen 서빙 설정 괜찮아?"),
    dict(slug="aistor-buckets", label="AIStor 버킷 조회", category="점검", effort="medium", pinned=True,
         description="정해진 클러스터의 AIStor(MinIO) 버킷 목록·용량·버전 관리·쿼터·수명 주기 규칙을 mc 조회로 볼 때.",
         tools=["aistor_mc", "promql"],
         body="# AIStor 버킷 조회\n\n대상: {{cluster}}\n\n"
              "1. aistor_mc action=buckets 로 버킷 목록을 본다.\n"
              "2. 용량을 물으면 action=du(버킷을 주면 그 버킷의 1단계 경로별)로 본다.\n"
              "3. 특정 버킷을 물으면 stat·versioning·quota·ilm 중 질문에 맞는 것만 부른다.\n"
              "4. 서버·드라이브 상태를 물으면 action=info 를 쓴다.\n"
              "5. 객체 목록(ls)은 버킷과 prefix 를 좁혀서만 부른다.\n\n"
              "- AIStor 인스턴스가 여럿이면 instance 인자로 고른다. 등록이 없으면 공통 서비스 화면 등록을 안내한다.\n"
              "- 크기는 사람이 읽는 단위로, 버킷은 표(버킷 · 크기 · 객체 수 · 수정 시각)로 낸다.\n\n" + _GUARD,
         output_template="## 버킷\n## 확인한 명령\n## 참고", examples="prod-a AIStor 버킷 목록 보여줘\nml-data 버킷 용량과 버전 관리 상태"),
)


def seed_default_skills(db: Session) -> int:
    """기본 기능 — 한 번도 시드하지 않은 slug 만 넣는다(지운 시드는 되살리지 않는다, AppSetting 에 기록)."""
    from app.models.app_setting import AppSetting

    row = db.query(AppSetting).filter(AppSetting.key == SEED_STATE_KEY).first()
    done = set((row.value or {}).get("slugs", [])) if row else set()
    existing = {s for (s,) in db.query(AssistantSkill.slug).filter(AssistantSkill.scope == "all").all()}
    added = 0
    for spec in DEFAULT_SKILLS:
        if spec["slug"] in done:
            continue
        done.add(spec["slug"])
        if spec["slug"] in existing:
            continue
        sk = AssistantSkill(scope="all", is_seed=True, owner=None, updated_by="system", version=1,
                            enabled=spec.get("enabled", True), pinned=spec.get("pinned", False), refs=[],
                            **{k: v for k, v in spec.items() if k not in ("enabled", "pinned")})
        db.add(sk)
        db.flush()
        db.add(AssistantSkillVersion(skill_id=sk.id, version=1, snapshot=snapshot(sk), saved_by="system"))
        added += 1
    if row is None:
        db.add(AppSetting(key=SEED_STATE_KEY, value={"slugs": sorted(done)}))
    else:
        row.value = {"slugs": sorted(done)}
    db.commit()
    return added


def enabled_for(db: Session, user: User, project_id: Optional[uuid.UUID] = None) -> Iterable[AssistantSkill]:
    q = visible_query(db, user).filter(AssistantSkill.enabled.is_(True))
    rows = q.all()
    return [s for s in rows if s.scope != "project" or (project_id is not None and s.project_id == project_id)]
