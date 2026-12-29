# DevOps 홈 — 첫 화면 (`/`)

> 화면 명세 — 그룹 「홈 / 인증 / 시스템」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **[2026-12-23] 히어로 글씨 확대(D-323)** — `sm` 이상에서 제목 60px · 키워드 줄 20px · 찾기 칸 글자 18px. 640px 미만은 그대로(제목 24px).
>
> **[2026-12-28] 카드 7장(D-349)** — 첫 줄 K8S 운영·점검·구축(3장, 넓게), 둘째 줄 CICD·NEXUS·KEYCLOAK·DOCUMENT(4장). 640px 미만은 2열. 키워드 줄에 「구축」을 더했다. 아래 설명의 「카드 6장」·「3×2」는 이력이다.

> **[2026-12-23] 내 링크 카드** — 서비스 카드 아래 낮은 카드 줄(`components/home/HomeLinks.tsx`, 높이 56px). 마지막 칸 「+ LINK」 → 창(`HomeLinkDialog.tsx`): 이름 · URL(http/https 만) · 링크 옵션(새 탭·새 창) · 취소 · 저장. 카드 hover 연필 = 같은 창에서 수정·삭제(되돌리기 토스트). 새 창은 1280×860. 개인별 저장 — `GET/PUT /me/home-prefs` 의 `links`, 한 건씩 `link_save`·`link_remove`, 최대 30개(넘으면 409).
>
> **[2026-12-23] 넓은 화면 가운데 정렬** — `PageShell density="hub"` 는 1600px 에서 멈추고 왼쪽에 붙으므로 홈만 `mx-auto` 를 준다(축소·FHD 이상에서 치우침 방지).
>
> **[2026-12-23] 공통 디자인 규칙(D-322)** — 글자 검정·보조 65%, 「전체」 링크 파랑, 홈 버튼·제목 그라디언트 시작색은 액션 보라, 찾기 칸 테두리 `#8f9094`(→ D-330 로 대체). 공지 종류 칩은 링크가 아니라 검정 글자다.
>
> **[2026-12-22] 전체 확대·카드 모서리(D-310)** — `sm`(640px) 이상에서 묶음 폭 736px · 제목 36px · 찾기 칸 56px · 카드 최소 높이 184px(대표 아이콘 60px, 배지 32px) · 공지 줄 48px. 카드 모서리는 `rounded-launcher`(16px). 640px 미만은 옛 크기다.
>
> **[2026-12-25] 고스트 그레이 바탕(D-329)** — 라이트 바탕은 `#F1F1F6`, 상단바도 같은 색조다. 찾기 칸 테두리는 입력칸과 같은 색이다(D-330).
>
> **[2026-12-29] 더 연한 바탕(D-350)** — 라이트 바탕은 `#F7F7FA`.
>
> **[2026-12-22] 회색 바탕(D-309)** — 라이트에서 바탕은 연회색, 상단바는 조금 진한 회색, 서비스 카드는 거의 불투명한 흰 면(`bg-card/90`, 다크는 `/50` 그대로).
>
> **[2026-12-22] 카드 6장 — K8S 를 운영·점검으로(D-305)** — `K8S 운영`(→ `/manager`) · `K8S 점검`(→ `/inspect`) · CICD · NEXUS · KEYCLOAK · DOCUMENT(3열 2줄). 아래 설명의 「카드 5장」·「K8S MANAGER」는 이력이다. 정의는 레일과 함께 쓰는 `components/layout/devopsServices.ts`.

> **[2026-12-21] NEXUS 카드 새 탭** — 공통 서비스에 등록된 Nexus 웹 주소가 있으면 카드가 그 주소를 새 탭으로 연다.
>
> **[2026-12-20] 히어로 추가** — 카드 위 제목·찾기 칸, 홈 상단바 밑줄 없음.
>
> **[2026-12-17] 서비스 런처 + 롤링 공지** — 로그인 첫 화면(레일 로고 = 이 화면). 목업 캔버스(「DEVOPS MANAGER 랜딩」)를 옮겼다.

- **UX**: (2026-12-20 개정 — 목업 「main 기준 + 히어로」) 화면 높이 가운데에 **히어로**(제목 「DEVOPS MANAGER」 `h1` — 흐르는 그라디언트 글자 `index.css` `.home-flow-text`, 강조색→보라→장미 8초, 움직임 줄이기면 멈춤 · 키워드 한 줄 · 「찾기」 칸 — 누르면 Ctrl/⌘+K 화면 검색 `CommandPalette` 가 열린다) → 서비스 카드 5장(3열, K8S MANAGER → `/manager` · CICD · NEXUS · KEYCLOAK
  → 공통 서비스 `/common-services?service=` · DOCUMENT → `/documents`. 단 NEXUS 는 공통 서비스에 등록된 Nexus 인스턴스의 웹 주소(첫 http/https `endpointUrl`, `*.svc` 제외)가 있으면 그 주소를 **새 탭**으로 열고 이름 옆에 새 탭 아이콘, hover 에 인스턴스 이름·주소 — 정의 `devopsServices.ts` `webService`, 조회 `GET /api/v1/common-services/instances?service_type=nexus`) → 그 아래 한 줄 **롤링 공지**(카드 격자 폭, 약 4초마다 다음 공지가 아래에서
  올라온다, hover·focus·`prefers-reduced-motion` 이면 멈춤, 「전체」 → `/notices`). 카드 = 반투명 유리(`bg-card/50` + blur, 그림자 약하게) · 왼쪽 위 선 아이콘(문구와 왼쪽 맞춤) +
  오른쪽 아래에 걸친 기능 미니 배지(`--chart-*` 55%, 기호 `devopsServices.ts` `Badge`) · 이름 · 한 줄 설명. 뒤에 흐린 색 번짐.
- **상단바**: 홈에서만 밑줄(`border-b`)을 투명하게 — `components/layout/AppTopBar.tsx` `onHome`.
- **레일 홈 버튼(2026-12-20)**: 클레이 모양 — `index.css` `.home-clay`(--primary 에서 섞은 방사형 그라디언트 + 안쪽 명암, 누를 때만 `scale`, hover 들어 올림 없음). `components/layout/Sidebar.tsx` 로고 버튼.
- **파일**: `frontend/src/pages/DevopsHomePage.tsx`(`NoticeTicker` 포함, 찾기 칸은 `stores/commandPaletteStore.ts`), 애니메이션 `index.css` `.notice-roll-in`, 훅 `hooks/useNotices.ts`.
- **Backend**: `GET /api/v1/notices?limit=10`(고정 먼저·최신순).
- **메인 레일(2026-12-16)**: 홈 버튼 아래 같은 서비스 5종 아이콘(`components/layout/ServiceRail.tsx`) — 접힌 레일은 아이콘 + hover 이름, 펼친 레일은 아이콘 + 이름. 서비스 정의(이름·설명·진입 경로·색)는 홈 카드와 함께 `components/layout/devopsServices.ts` 하나 — CICD·NEXUS·KEYCLOAK 은 공통 서비스 `?service=`, DOCUMENT 는 `/documents`. 2026-12-16 의 「DevOps 랜딩」(`DevopsLandingPage`, 3D 카드)은 이 화면으로 대체해 지웠다.
