# 로그인 (route guard, `AuthGate`)

> 화면 명세 — 그룹 「홈 / 인증 / 시스템」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/LoginPage.tsx` (+ `frontend/src/components/auth/AuthGate.tsx`)
- **목적 / UX**: 별도 라우트 경로 없이 앱 전체를 감싸는 `AuthGate`가 유효한 세션(token+user)이 없으면 자동으로 `LoginPage`를 렌더링하는 방식의 게이트. 사용자명/비밀번호로 로그인하면 세션이 저장되고 `AuthGate`가 재렌더링되어 원래 화면으로 자연 전환된다(수동 navigate 없음).
- **UI 구성**:
  - 중앙 정렬 단일 카드(`max-w-sm`): 로고+타이틀("PEP" / "Platform Engineering Portal" — D-069 로 구 제품명 표기 제거), 카드 하단 앱 버전 `v{__APP_VERSION__}`(vite `define`, `package.json` 원천), 사용자명·비밀번호 입력, 에러 메시지(`role="alert"`), 로그인 버튼(제출 중 스피너).
  - **계정 잠금(2026-11-30)**: 로컬 비밀번호 계정이 연속으로 틀리면 401 상세에 "n회 더 틀리면 계정이 잠깁니다", 잠기면 423(`detail.code = account_locked`, 가린 메일 `email_masked`) → 폼 자리에 `components/auth/AccountUnlockPanel.tsx`(잠금 안내 · "인증번호 메일로 받기" `POST /auth/unlock/request`(재발송 대기 초) · 6칸 입력(붙여넣기 지원) `POST /auth/unlock/verify` · 로그인으로 돌아가기). 해제되면 폼에 "잠금이 해제됐습니다" 안내 후 비밀번호로 다시 로그인. 등록 IP(담당자 표 IP)에서 온 요청은 잠그지 않는다. 판정 `backend/app/services/account_lockout.py`, 정책 Settings ▸ 접근 제어 ▸ 계정 잠금 정책.
  - **세션 만료 안내 배너**(D-079, `role="status"`): `authStore.logoutReason === 'expired'` 일 때 폼 위에 "세션이 만료되어 로그아웃되었습니다. 다시 로그인하면 보던 화면으로 돌아갑니다" 표시. 수동 로그아웃(`'manual'`)에는 없음.
- **Frontend**: 로컬 state만 사용(`username`, `password`, `error`, `submitting`) — TanStack Query/Zustand 쿼리 훅 없음. `useAuthStore((s) => s.setSession)`으로 세션 저장. 호출 함수: `authApi.login(username, password)`. `authStore.setSession()`은 홈 탭을 더 이상 강제로 리셋하지 않는다(R-4 5차 D-056) — 로그인 직후 홈 탭은 이전 localStorage 값 또는 서버에 저장된 `home_prefs.defaultHomeTab` 을 따른다.
- **Backend**: `POST /api/v1/auth/login` (`backend/app/routers/auth.py`) — `User` 모델(`backend/app/models/user.py`) 조회 후 `verify_password` 검증, 성공 시 `create_access_token`으로 JWT 발급 + `audit_logger.record(action="login.success"/"login.failure")` 감사 로그 기록. 실패 시 401 + 한글 상세 메시지.
- **핵심 기능**:
  - 사용자명/비밀번호 로그인, JWT + `AuthUser` 세션을 `localStorage`(`k8s:auth:token`, `k8s:auth:user`)에 저장.
  - **계정별 로컬 설정 분리**: 로그인 시 `lib/personalStorage.ts` `activateProfile` 이 브라우저에 깔린 개인 설정(테마·접힘·보기 모드 등)의 주인(`pep:profile-owner`)을 확인해, 다른 계정 것이면 `pep:profile:{id}` 로 보관하고 이 계정 것으로 바꿔 끼운 뒤 `/` 로 새로 고친다(공용 PC). 창·패널 폭 등 기기 설정과 로그인 토큰은 대상이 아니다. 로그아웃·세션 만료 시 탭에 기억된 플레이북 SSH 자격증명(sessionStorage)을 지운다.
  - **세션 만료 흐름(D-079)**: axios 401 → `expireAuthSession()`(보던 `pathname+search` 를 `returnTo` 로 기록 + 사유 `'expired'`) / `hooks/useSessionExpiryWatch`(AppShell 에서 JWT `exp` 를 읽어 만료 5분 전 경고 토스트, 만료 시각 지나면 401 을 기다리지 않고 같은 처리). 재로그인 성공 시 `consumeReturnTo()` 로 복귀 경로를 소비해 현재 URL 과 다르면 `navigate(returnTo)`.
  - 로그인 성공 시 홈 탭을 강제로 되돌리지 않는다 — 마지막으로 보던 탭(또는 Settings 에서 지정한 기본 홈 탭)이 로그인 후에도 유지된다.
  - 로그인 성공/실패 모두 감사 로그(`audit_logs`)에 기록.
  - 401 등 실패 응답의 `detail`을 그대로 폼 하단에 노출.
  - 이후 모든 API 호출은 axios 인터셉터가 저장된 token을 `Authorization: Bearer` 헤더로 첨부(`get_current_user`가 `OAuth2PasswordBearer(tokenUrl="/api/v1/auth/login")`로 검증).
  - **사내 SSO(OIDC, R-7)**: `GET /auth/oidc/config` 가 켜져 있으면 폼 아래 "또는" 구분선과 "{표시 이름}(으)로 로그인" 링크 버튼(`authApi.oidcLoginUrl(returnTo)` → 서버가 state·PKCE 를 만들어 IdP 로 302). 실패하면 서버가 `/login?error=<code>` 로 돌려보내고, 폼 위에 코드별 안내 배너(`role="alert"`)를 띄운다.
  - **사내 토큰 SSO(D-264)**: `GET /auth/token-sso/config` 가 켜져 있으면 같은 구분선 아래 "{표시 이름}(으)로 로그인" 링크 버튼(`authApi.tokenSsoLoginUrl(returnTo)` → 서버가 바인딩 쿠키를 심고 SSO 로그인 페이지로 302). `auto_redirect` 가 켜져 있으면 폼을 그리지 않고 "{표시 이름}(으)로 이동 중…" 만 보인 뒤 바로 SSO 로 보낸다 — `?error=` 로 돌아왔거나 `/login?local=1`(관리자 비밀번호 로그인)이면 자동 진입하지 않는다. 사유 코드 `token_missing`·`verify_failed`·`verify_rejected` 가 추가됐다.
  - **가입 신청**: `GET /auth/signup/config` 가 켜져 있으면 카드 하단에 "계정이 없나요? 가입 신청" 링크. 누르면 같은 카드가 `components/auth/SignupForm.tsx` 로 바뀐다(라우트 아님 — AuthGate 가 어느 경로든 이 화면을 그린다). 아이디·이름·소속·이메일(허용 도메인 안내)·사유·비밀번호(실시간 조건 체크 `lib/signupPolicy.ts`)·확인 → `POST /auth/signup`(202). 접수 후 "로그인으로 돌아가기" 가 아이디를 채워 준다. 승인 전에 로그인하면 `/auth/login` 이 403 으로 승인 대기·거절(사유)·만료를 알려 준다(비밀번호 일치 시만).
  - **문구 i18n(R-6)**: 화면 문자열은 `login.*` 키(`frontend/src/i18n/resources/ko.ts`·`en.ts`). 로그인 전에는 서버 설정이 없으므로 localStorage `pep.locale` 를 따른다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
