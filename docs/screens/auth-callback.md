# SSO 로그인 콜백 (`/auth/callback`)

> 화면 명세 — 그룹 「홈 / 인증 / 시스템」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/OidcCallbackPage.tsx` (미로그인 상태에서는 `LoginPage` 가 이 경로를 보고 분기, 로그인 상태의 탭은 `App.tsx` 라우트)
- **목적 / UX**: 사내 IdP 로그인 후 서버(`/api/v1/auth/oidc/callback`)가 1회용 handoff code(60초)를 붙여 보내는 착지 화면. 스피너만 보이고 곧바로 세션을 시작해 로그인 전에 보던 화면(`return_to`, 내부 경로만)으로 이동한다. 실패하면 `/login?error=exchange_failed` 로 간다.
- **Frontend**: `authApi.oidcExchange(code)`(`?via=token-sso` 면 `authApi.tokenSsoExchange(code)`) → `setSession` → `navigate(returnTo)`. 개발 모드 이중 실행에서 code 를 두 번 쓰지 않도록 요청을 모듈 단위로 공유한다. 세션 토큰은 URL 에 실리지 않는다.
- **Backend**: `backend/app/routers/auth_oidc.py` — `/login`(state·nonce·PKCE 저장 10분 + 브라우저 바인딩 HttpOnly 쿠키 `pep_oidc_bind`) → IdP → `/callback`(code 교환, id_token RS*/ES* 서명·`iss`/`aud`/`azp`/`exp`/`nonce` 검증, 필요 시 userinfo, 허용 도메인·계정 매핑·자동 생성, 감사 `login.success` `method: oidc`) → `/exchange`. 설정은 AppSetting `auth.oidc`(`services/oidc_service.py`).
- **운영자 설정**: Settings ▸ 접근 제어 ▸ "사내 SSO 로그인 (OIDC)" 카드(`components/settings/OidcSettingsPanel.tsx`, admin) — Issuer·Client ID/Secret(암호화 저장, 조회 시 `has_secret` 만)·공개 주소·claim 매핑·자동 생성 역할(viewer/operator)·허용 도메인(+ IdP 검증 이메일만 허용 `require_email_verified`, 기본 켬 — 허용 도메인이 있으면 `email_verified=true` 가 없을 때 `email_unverified` 로 거부)·표시 여부. 표시되는 Redirect URI 를 IdP 에 등록하고 "연결 확인"(discovery·JWKS 조회, 오류·경고는 토스트 — D-261)으로 검증한다.
- **사내 토큰 SSO(D-264)**: `backend/app/routers/auth_token_sso.py` — `/login`(복귀 경로를 10분 저장 + HttpOnly 바인딩 쿠키 `pep_token_sso_bind`, `login_url` 에 `return_param` 이름으로 콜백 주소를 붙여 302) → SSO 로그인 페이지(세션 있으면 자동 통과) → `/callback`(바인딩 쿠키 1회 소비 → 토큰 쿠키(`token_cookie`, 예: AMTOKEN)를 서버가 직접 읽어 IAM 검증 API(`verify_url`)에 요청 본문 템플릿으로 POST → 성공 판정·사번 경로로 사용자 매핑·자동 생성, 감사 `login.success` `method: token_sso`) → `/auth/callback?code=&via=token-sso` → `/exchange`. 설정은 AppSetting `auth.token_sso`(`services/token_sso_service.py`). PEP 주소가 SSO 쿠키 도메인 아래여야 토큰 쿠키가 온다(아니면 `token_missing`).
- **운영자 설정(토큰 SSO)**: Settings ▸ 접근 제어 ▸ "사내 토큰 SSO 로그인" 카드(`components/settings/TokenSsoSettingsPanel.tsx`, admin) — 복귀 주소(복사)·버튼 표시·자동 진입·로그인 URL·복귀 파라미터·토큰 쿠키·공개 주소 / 검증 API(URL·JSON|form·타임아웃·Client ID·Service Key(암호화, 조회 시 `has_service_key` 만)·Service Key 헤더·CA 번들·요청 본문 JSON) / 응답 매핑(사번·이름·이메일 점 경로, 성공 판정 경로·값) / 계정 자동 생성·역할. "연결 확인"(`POST /auth/token-sso/settings/test`)은 시험 토큰(비우면 관리자 브라우저의 토큰 쿠키)으로 검증 API 를 불러 보고, 가린 응답 원문(키 이름 그대로)을 카드 아래 결과로 보여 준다 — 실패 사유는 토스트(D-261).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
