"""홈/네비게이션 개인화(home_prefs) 공용 로직 — 라우터 두 곳(`home_prefs`, `ui_settings`)이 공유한다.

- 조직 기본 설치 목록은 `app_settings` 의 ``home_prefs_defaults`` 에 있고, admin 이 Settings
  "화면 UI 설정" 에서 바꾼다(UI-First). 행이 없으면 내장 기본값을 쓴다.
- 사용자 행의 ``installed_apps`` 가 None 이면 조직 기본값을 따른다.
"""
from __future__ import annotations

from typing import Any

from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.models.app_setting import AppSetting
from app.schemas.home_prefs import (
    BUILTIN_DEFAULT_INSTALLED_APPS,
    MAX_HOME_LINKS,
    HomePrefs,
    HomePrefsOut,
    HomePrefsUpdate,
)

DEFAULTS_KEY = "home_prefs_defaults"


class TooManyLinks(ValueError):
    """홈 링크가 개수 상한을 넘었다."""


# 레일·상단바에서 없어진 경로 — 저장된 설치 목록·고정 경로·조직 기본값을 읽을 때 **버린다**(상태 없는 읽기 시점
# 정리 — 구 백업을 복원해도 같은 결과). 화면 쪽 옛 URL 은 App.tsx 의 `<Navigate>` 가 받는다.
# 2026-12-09 — DevOps Manager 가 로그인 첫 화면(`/`)이 되고 K8s 클러스터 허브가 Manager 클러스터 화면
# (`/manager/clusters/:id/:view`)으로 옮겨 가면서 `/manager`·`/k8s` 앱과 허브에 흡수된 옛 화면, 그리고
# 지운 나의 아일랜드(`island`·`/island`)를 레일에서 뺀다. 클러스터 화면은 로고(홈) → Manager 에서 연다.
# 목록은 프론트 `navConfig.ts` `HUB_ABSORBED_PATHS` 와 같이 고친다.
_HUB_ABSORBED_PATHS = (
    "/clusters", "/k8s-manage", "/k8s-allocation", "/cluster-trends", "/observability", "/k8s-events",
    "/k8s-logs", "/incident-analysis", "/daily-check/review", "/k8s-rbac", "/node-images", "/versions",
    "/etcdctl", "/kernel-params", "/ops-checks",
    "/os-param-watch", "/k8s-services", "/tcpdump",
    "/node-labels", "/k9s", "/node-ssh", "/nodes", "/node-inspector",
)
RETIRED_PATHS: frozenset[str] = frozenset({
    "/cluster-overview", "/k8s", "/manager", "/island", "island", *_HUB_ABSORBED_PATHS,
    # v2 정리(D-271·D-272·D-273·D-275·D-278~D-280·D-286)로 지운 화면.
    "/ontology", "/trends", "/infra-topology", "/service-topology", "/service-architecture", "/architecture",
    "/cilium-trace", "/packet-flow", "/cilium-datapath", "/mindmap",
    "/work-guides", "/ops-notes", "/commands", "/pod-bottleneck",
    # 배치잡·스프린트·오늘 할 일(D-335).
    "/batch-jobs", "/sprints", "/todo-today",
    # K8S 점검을 인스펙터 하나로 모으며 지운 화면(D-313).
    "/check-heatmap", "/daily-check/settings",
})


def _clean_ids(ids: Any) -> list[str]:
    """문자열만, 은퇴한 경로는 버리고, 중복 제거, 순서 보존."""
    out: list[str] = []
    if not isinstance(ids, list):
        return out
    for v in ids:
        if not isinstance(v, str) or not v:
            continue
        if v in RETIRED_PATHS:
            continue
        if v not in out:
            out.append(v)
    return out


def get_default_installed_apps(db: Session) -> list[str]:
    try:
        row = db.query(AppSetting).filter(AppSetting.key == DEFAULTS_KEY).first()
    except Exception:  # noqa: BLE001 — 기본값 조회 실패가 개인 설정 응답을 막으면 안 된다
        db.rollback()
        row = None
    if row is not None and isinstance(row.value, dict) and isinstance(row.value.get("installed_apps"), list):
        return _clean_ids(row.value["installed_apps"])
    return list(BUILTIN_DEFAULT_INSTALLED_APPS)


def set_default_installed_apps(db: Session, apps: list[str]) -> list[str]:
    cleaned = _clean_ids(apps)
    row = db.query(AppSetting).filter(AppSetting.key == DEFAULTS_KEY).first()
    if row is None:
        db.add(AppSetting(key=DEFAULTS_KEY, value={"installed_apps": cleaned}))
    else:
        row.value = {"installed_apps": cleaned}
    db.commit()
    return cleaned


def load_prefs(raw: Any) -> HomePrefs:
    if not isinstance(raw, dict):
        return HomePrefs()
    try:
        prefs = HomePrefs.model_validate(raw)
    except ValidationError:
        # 표시 선호(테마·강조색)가 깨져 있다고 설정 전체를 못 읽으면 안 된다 — 그 둘만 버리고 다시 읽는다.
        prefs = HomePrefs.model_validate({k: v for k, v in raw.items() if k not in ("theme", "accent")})
    # 버전 표식 없는 기존 행은 아직 부팅 이관(`_migrate_home_prefs_layout`) 전일 수 있다 — 여기서
    # 최신 버전을 찍어 저장하면 옛 그룹 id 가 변환 없이 "최신"으로 굳으므로 0 으로 유지한다.
    if "layout_version" not in raw:
        prefs.layout_version = 0
    prefs.pinned_paths = _clean_ids(prefs.pinned_paths)
    if isinstance(prefs.installed_apps, list):
        prefs.installed_apps = _clean_ids(prefs.installed_apps)
    return prefs


def to_out(prefs: HomePrefs, defaults: list[str]) -> HomePrefsOut:
    customized = isinstance(prefs.installed_apps, list)
    data = prefs.model_dump()
    data["installed_apps"] = list(prefs.installed_apps) if customized else list(defaults)
    data["installed_apps_customized"] = customized
    return HomePrefsOut.model_validate(data)


def apply_update(current: HomePrefs, payload: HomePrefsUpdate, defaults: list[str]) -> HomePrefs:
    """부분 업데이트 + installed_apps 연산 적용. 적용 순서: reset → 전체 교체 → remove → add → move."""
    fields = payload.model_dump(exclude_unset=True)
    simple = {k: fields[k] for k in ("default_home_tab", "pinned_paths", "locale", "theme", "accent") if k in fields}
    updated = current.model_copy(update=simple)

    apps: list[str] | None = list(updated.installed_apps) if isinstance(updated.installed_apps, list) else None
    touched = False
    if fields.get("installed_apps_reset"):
        apps = None
    if fields.get("installed_apps") is not None:
        apps = _clean_ids(fields["installed_apps"])
        touched = True
    remove = _clean_ids(fields.get("installed_apps_remove"))
    add = _clean_ids(fields.get("installed_apps_add"))
    if remove or add:
        # 기본값을 따르던 계정이 처음 손대는 순간 — 그때의 실효 목록을 기준으로 고정한다.
        base = apps if apps is not None else list(defaults)
        base = [a for a in base if a not in remove]
        for a in add:
            if a not in base:
                base.append(a)
        apps = base
        touched = True
    move = payload.installed_apps_move
    if move is not None:
        base = apps if apps is not None else list(defaults)
        if move.id in base:
            base = [a for a in base if a != move.id]
            idx = base.index(move.before) if move.before in base else len(base)
            base.insert(idx, move.id)
            apps = base
            touched = True
    if touched or fields.get("installed_apps_reset"):
        updated = updated.model_copy(update={"installed_apps": apps})

    links = [link for link in updated.links if link.id != payload.link_remove]
    saved = payload.link_save
    if saved is not None:
        if any(link.id == saved.id for link in links):
            links = [saved if link.id == saved.id else link for link in links]
        elif len(links) >= MAX_HOME_LINKS:
            raise TooManyLinks(f"링크는 {MAX_HOME_LINKS}개까지 추가할 수 있다")
        else:
            links.append(saved)
    return updated.model_copy(update={"links": links})
