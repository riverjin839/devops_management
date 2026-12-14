from typing import Literal, Optional

from pydantic import BaseModel, Field

MAX_PINNED_PATHS = 30
# 테마 id 는 프론트 `stores/themeStore.ts` 의 THEMES 가 원천이다 — 목록이 자주 늘어서 여기서는 모양만
# 검사하고, 모르는 값은 화면이 무시하고 자기 값으로 덮어쓴다(서버가 테마 추가를 따라 배포될 필요 없음).
THEME_PATTERN = r"^[a-z0-9-]{1,40}$"
Accent = Literal["blue", "teal", "green", "amber", "coral", "violet"]


class HomePrefs(BaseModel):
    """홈/네비게이션 개인화 설정 — `user_settings` 의 ``home_prefs`` 키에 저장되는 **원본** 모양."""

    default_home_tab: Optional[Literal["work", "platform"]] = None
    pinned_paths: list[str] = Field(default_factory=list, max_length=MAX_PINNED_PATHS)
    # R-6 i18n 2단계 — 표시 언어. 기기/브라우저를 넘어 따라오는 서버 저장 선호로 여기 얹는다
    # (localStorage 는 이 값을 즉시 적용용 캐시로만 사용, 원천은 서버).
    locale: Optional[Literal["ko", "en"]] = None
    # 바탕 테마·강조색 — 기기·브라우저를 넘어 따라온다. localStorage(`k8s:theme`/`k8s:accent`)는 첫 화면을
    # 깜빡임 없이 그리기 위한 캐시이고 원천은 여기다. None = 아직 서버에 저장한 적 없음(화면이 로컬 값을 올린다).
    theme: Optional[str] = Field(None, pattern=THEME_PATTERN)
    accent: Optional[Accent] = None
    # 사이드바/상단바 설치 앱(`installed_apps`)·이관 표식(`layout_version`)은 2026-12-14 제거 — 메인 레일이 등록 클러스터로
    # 바뀌었다. 옛 행에 남은 두 키는 부팅 때 `main.py::_drop_home_prefs_installed_apps()` 가 지우고, 읽을 때도 무시한다.


class HomePrefsOut(HomePrefs):
    """API 응답 — 저장 모양과 같다."""


class HomePrefsUpdate(BaseModel):
    default_home_tab: Optional[Literal["work", "platform"]] = None
    pinned_paths: Optional[list[str]] = Field(None, max_length=MAX_PINNED_PATHS)
    locale: Optional[Literal["ko", "en"]] = None
    theme: Optional[str] = Field(None, pattern=THEME_PATTERN)
    accent: Optional[Accent] = None
