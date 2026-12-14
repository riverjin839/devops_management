"""홈/네비게이션 개인화(home_prefs) 공용 로직 — 기본 홈 탭·고정 경로·표시 언어·테마.

사이드바/상단바 설치 앱(``installed_apps``)과 조직 기본 설치 목록(``app_settings.home_prefs_defaults``)은
2026-12-14 제거했다 — 메인 레일이 등록 클러스터로 바뀌었다. 남은 옛 데이터는 부팅 때
`main.py::_drop_home_prefs_installed_apps()` 가 지운다.
"""
from __future__ import annotations

from typing import Any

from pydantic import ValidationError

from app.schemas.home_prefs import HomePrefs, HomePrefsOut, HomePrefsUpdate

# 옛 조직 기본 설치 목록 키 — 부팅 정리(`_drop_home_prefs_installed_apps`)가 지운다.
LEGACY_DEFAULTS_KEY = "home_prefs_defaults"


# 없어진 경로 — 저장된 고정 경로를 읽을 때 **버린다**(상태 없는 읽기 시점
# 정리 — 구 백업을 복원해도 같은 결과). 화면 쪽 옛 URL 은 App.tsx 의 `<Navigate>` 가 받는다.
# 2026-12-09 — DevOps Manager 가 로그인 첫 화면(`/`)이 되고 K8s 클러스터 허브가 Manager 클러스터 화면
# (`/manager/clusters/:id/:view`)으로 옮겨 가면서 `/manager`·`/k8s` 앱과 허브에 흡수된 옛 화면, 그리고
# 지운 나의 아일랜드(`island`·`/island`)를 레일에서 뺀다. 클러스터 화면은 로고(홈) → Manager 에서 연다.
# 목록은 프론트 `navConfig.ts` `HUB_ABSORBED_PATHS` 와 같이 고친다.
_HUB_ABSORBED_PATHS = (
    "/clusters", "/k8s-manage", "/k8s-allocation", "/cluster-trends", "/observability", "/k8s-events",
    "/k8s-logs", "/incident-analysis", "/daily-check/review", "/k8s-rbac", "/node-images", "/versions",
    "/etcdctl", "/kernel-params", "/pod-bottleneck", "/cilium-trace", "/packet-flow", "/ops-checks",
    "/os-param-watch", "/k8s-services", "/cilium-datapath",
    "/node-labels", "/k9s", "/node-ssh", "/nodes", "/node-inspector",
)
RETIRED_PATHS: frozenset[str] = frozenset({
    "/cluster-overview", "/k8s", "/manager", "/island", "island", *_HUB_ABSORBED_PATHS,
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


def load_prefs(raw: Any) -> HomePrefs:
    if not isinstance(raw, dict):
        return HomePrefs()
    try:
        prefs = HomePrefs.model_validate(raw)
    except ValidationError:
        # 표시 선호(테마·강조색)가 깨져 있다고 설정 전체를 못 읽으면 안 된다 — 그 둘만 버리고 다시 읽는다.
        prefs = HomePrefs.model_validate({k: v for k, v in raw.items() if k not in ("theme", "accent")})
    prefs.pinned_paths = _clean_ids(prefs.pinned_paths)
    return prefs


def to_out(prefs: HomePrefs) -> HomePrefsOut:
    return HomePrefsOut.model_validate(prefs.model_dump())


def apply_update(current: HomePrefs, payload: HomePrefsUpdate) -> HomePrefs:
    """부분 업데이트 — 보낸 필드만 바꾼다."""
    fields = payload.model_dump(exclude_unset=True)
    simple = {k: fields[k] for k in ("default_home_tab", "pinned_paths", "locale", "theme", "accent") if k in fields}
    return current.model_copy(update=simple)
