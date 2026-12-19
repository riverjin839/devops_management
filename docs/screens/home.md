# DevOps 홈 — 첫 화면 (`/`)

> 화면 명세 — 그룹 「홈 / 인증 / 시스템」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **[2026-12-17] 서비스 런처 + 롤링 공지** — 로그인 첫 화면(레일 로고 = 이 화면). 목업 캔버스(「DEVOPS MANAGER 랜딩」)를 옮겼다.

- **UX**: (2026-12-17 개정 — 목업 「DevOps 홈 (main 현재 · 편집용)」) 보이는 제목·히어로 판 없이(h1 은 화면 낭독용 `sr-only`) 화면 높이 가운데에 서비스 카드 3×2(K8S MANAGER → `/manager` · CICD · NEXUS · KEYCLOAK
  → 공통 서비스 `/common-services?service=` · OBSERVABILITY → `/observability` · DOCUMENT → `/documents`) → 그 아래 한 줄 **롤링 공지**(카드 격자 폭, 약 4초마다 다음 공지가 아래에서
  올라온다, hover·focus·`prefers-reduced-motion` 이면 멈춤, 「전체」 → `/notices`). 카드 = 반투명 유리(`bg-card/50` + blur, 그림자 약하게) · 왼쪽 위 선 아이콘(46px, 문구와 왼쪽 맞춤) +
  오른쪽 아래에 걸친 기능 미니 배지(`--chart-*` 55%, 기호 `devopsServices.ts` `Badge`) · 이름 · 한 줄 설명. 뒤에 흐린 색 번짐.
- **파일**: `frontend/src/pages/DevopsHomePage.tsx`(`NoticeTicker` 포함), 애니메이션 `index.css` `.notice-roll-in`, 훅 `hooks/useNotices.ts`.
- **Backend**: `GET /api/v1/notices?limit=10`(고정 먼저·최신순).
- **메인 레일(2026-12-16)**: 홈 버튼 아래 같은 서비스 6종 아이콘(`components/layout/ServiceRail.tsx`) — 접힌 레일은 아이콘 + hover 이름, 펼친 레일은 아이콘 + 이름. 서비스 정의(이름·설명·진입 경로·색)는 홈 카드와 함께 `components/layout/devopsServices.ts` 하나 — CICD·NEXUS·KEYCLOAK 은 공통 서비스 `?service=`, DOCUMENT 는 `/documents`. 2026-12-16 의 「DevOps 랜딩」(`DevopsLandingPage`, 3D 카드)은 이 화면으로 대체해 지웠다.
