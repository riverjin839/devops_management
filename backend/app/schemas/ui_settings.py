from typing import Annotated
from urllib.parse import urlparse

from pydantic import BaseModel, Field, field_validator


class HomeIcons(BaseModel):
    """홈(좌상단) 버튼 아이콘 커스터마이즈. 모드별로 지정.

    값 형식: lucide-react 아이콘 이름 / 이모지 1자 / 업로드 이미지의 base64 data URL.
    None 이면 프론트엔드 기본값
    (업무=ListTodo, 플랫폼=☸) 을 사용한다.
    """
    work: str | None = None
    platform: str | None = None


class PageStyle(BaseModel):
    """페이지(라우트)별 화면 스타일 오버라이드. 모든 필드 optional —
    설정된 것만 적용되고 나머지는 전체 기본(__default__) → 테마 순으로 폴백.

    - font_family: CSS font-family 값 (예: 'Georgia, serif'). 빈/None = 미지정.
    - font_scale: 본문 영역 확대 배율 (0.8 ~ 1.5). 1 또는 None = 미지정.
    - text_color / bg_color: hex (#RRGGBB). None = 미지정.
    키 '__default__' 는 전 페이지 공통 기본값, 그 외는 라우트 경로('/path').
    """
    font_family: str | None = Field(default=None, max_length=255)
    font_scale: float | None = Field(default=None, ge=0.5, le=2.0)
    text_color: str | None = Field(default=None, max_length=32)
    bg_color: str | None = Field(default=None, max_length=32)


class UiSettingsResponse(BaseModel):
    app_title: str = "DEVOPS MANAGEMENT"
    nav_labels: dict[str, str] = Field(default_factory=dict)
    home_icons: HomeIcons | None = None
    page_styles: dict[str, PageStyle] | None = None


class UiSettingsUpdate(BaseModel):
    app_title: str | None = None
    nav_labels: dict[str, str] | None = None
    home_icons: HomeIcons | None = None
    page_styles: dict[str, PageStyle] | None = None


# 링크 URL 허용 스킴 — javascript:/data: 등은 href 로 렌더되면 스크립트가 돈다(A-18).
CLUSTER_LINK_URL_SCHEMES = frozenset({"http", "https"})


def is_http_url(value: str | None) -> bool:
    """http(s) 스킴 + 호스트가 있는 절대 URL 인지."""
    if not value:
        return False
    try:
        parsed = urlparse(value.strip())
    except ValueError:
        return False
    return parsed.scheme.lower() in CLUSTER_LINK_URL_SCHEMES and bool(parsed.netloc)


class ClusterLinkItem(BaseModel):
    id: str
    label: str
    url: str
    description: str | None = None


class ClusterLinkGroup(BaseModel):
    cluster_id: str
    cluster_name: str
    links: list[ClusterLinkItem] = Field(default_factory=list)


class ClusterLinksPayload(BaseModel):
    common_links: list[ClusterLinkItem] = Field(default_factory=list)
    # 배열 순서 = 화면의 클러스터 그룹 순서(드래그 정렬 결과를 그대로 저장한다).
    cluster_groups: list[ClusterLinkGroup] = Field(default_factory=list)
    # 문서 버전 — 저장 시각(updated_at ISO), 저장된 적이 없으면 "0". PUT 에 그대로 돌려보내면
    # 그 사이 다른 곳에서 바뀌었을 때 409 로 덮어쓰기를 막는다.
    version: str = "0"


class ClusterLinksResponse(BaseModel):
    data: ClusterLinksPayload
    # data.version 과 같은 값(최상위에서도 읽을 수 있게 둔다).
    version: str = "0"


class ClusterLinkItemIn(ClusterLinkItem):
    """저장 요청용 링크 — URL 은 http(s) 절대 URL 만(그 외 422)."""

    @field_validator("url")
    @classmethod
    def _http_only(cls, v: str) -> str:
        v = (v or "").strip()
        if not is_http_url(v):
            raise ValueError("링크 URL 은 http:// 또는 https:// 로 시작하는 주소여야 합니다")
        return v


class ClusterLinkGroupIn(ClusterLinkGroup):
    links: list[ClusterLinkItemIn] = Field(default_factory=list)


class ClusterLinksUpdate(BaseModel):
    common_links: list[ClusterLinkItemIn] = Field(default_factory=list)
    # 배열 순서가 곧 저장 순서다.
    cluster_groups: list[ClusterLinkGroupIn] = Field(default_factory=list)
    # GET 에서 받은 version. 주면 저장된 문서 버전과 다를 때 409, 생략하면 검사하지 않는다.
    version: str | None = None


# ── 운영레벨 (사용자 정의) ──────────────────────────────────────────────
class OperationLevelItem(BaseModel):
    """운영레벨 한 항목.
    - value: 클러스터.operation_level 에 저장되는 식별자 (영문 슬러그 권장).
    - label: 화면 표시 이름 (한글 가능).
    - short_label: 클러스터 패널 그룹 머리글 등 좁은 자리의 약칭 (예: PROD). 비어있으면 label 을 쓴다.
    - color: 컬러 키 (red/amber/emerald/sky/slate/purple/blue/yellow/pink/cyan/violet/orange/muted).
      custom_hex 가 지정되면 프리셋 대신 fallback 으로만 쓰인다.
    - icon: 클러스터 카드/행에 표시될 이모지 1자. 비어있으면 운영레벨별 기본값 사용.
    - custom_hex: 프리셋 13색 대신 임의의 hex(#RRGGBB) 를 시드로 bg/ring/band/text 톤을
      자동 산출할 때 지정. 비어있으면 color 프리셋을 그대로 사용.
    - guarded: 보호 레벨 — 이 레벨 클러스터의 PTY 콘솔(k9s·노드 SSH)은 접속 전 확인을 받고
      k9s 는 읽기 전용(--readonly)이 기본이다. 요청에서 생략(None)하면 value 가
      production·dr 일 때 true 로 해석한다(`default_guarded`). 응답은 항상 bool 이다.
    """
    value: str = Field(..., min_length=1, max_length=64)
    label: str = Field(..., min_length=1, max_length=64)
    short_label: str | None = Field(default=None, max_length=16)
    color: str = Field(default="slate", max_length=32)
    icon: str | None = Field(default=None, max_length=8)
    custom_hex: str | None = Field(default=None, max_length=9, pattern=r"^#[0-9a-fA-F]{3,8}$")
    guarded: bool | None = Field(default=None)


# 보호(guarded) 기본값 — 저장된 항목에 guarded 가 없을 때(구버전 데이터) 이 value 만 보호로 본다.
GUARDED_DEFAULT_VALUES = frozenset({"production", "dr"})


def default_guarded(value: str) -> bool:
    return (value or "").strip().lower() in GUARDED_DEFAULT_VALUES


class OperationLevelsResponse(BaseModel):
    levels: list[OperationLevelItem] = Field(default_factory=list)


class OperationLevelsUpdate(BaseModel):
    levels: list[OperationLevelItem]


# ── 지역(ZONE) 목록 ────────────────────────────────────────────────────
class ClusterRegions(BaseModel):
    """클러스터 지역 목록 — 배열 순서가 화면 순서. ``clusters.region`` 에 이름 그대로 저장된다."""
    regions: list[Annotated[str, Field(max_length=100)]] = Field(default_factory=list, max_length=200)
