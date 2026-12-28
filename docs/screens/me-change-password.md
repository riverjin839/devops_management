# 비밀번호 변경 (`/me/change-password`)

> 화면 명세 — 그룹 「홈 / 인증 / 시스템」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/ChangePasswordPage.tsx`
- **목적 / UX**: 로그인한 사용자가 사용자 메뉴 「내 정보 변경」 패널의 「비밀번호 변경」 버튼으로 진입해 본인 비밀번호를 직접 변경하는 셀프서비스 화면. 성공 시 토스트 없이 화면 내 성공 메시지 표시 후 0.8초 뒤 이전 화면(`navigate(-1)`)으로 돌아간다.
- **UI 구성**:
  - 중앙 정렬 카드(`max-w-md`): 현재 비밀번호 / 새 비밀번호 / 새 비밀번호 확인 3개 입력, 에러(`role="alert"`)·성공(`role="status"`) 메시지, "비밀번호 변경"/"취소" 버튼.
- **Frontend**: 로컬 state만 사용(`currentPassword`, `newPassword`, `confirmPassword`, `error`, `success`, `submitting`). `useAuthStore`에서 `user`, `setUser` 사용. 프론트단 검증(4자 이상, 확인 일치, 현재 비밀번호와 동일하면 거부)을 먼저 수행 후 `authApi.changeMyPassword(currentPassword, newPassword)` 호출.
- **Backend**: `POST /api/v1/auth/me/password` (`backend/app/routers/auth.py`, `SelfPasswordChangeRequest` 스키마) — `get_current_user` 의존성으로 본인 확인, `verify_password`로 현재 비밀번호 검증 후 `hash_password`로 갱신, `must_change_password=False`로 리셋, `audit_logger.record(action="user.password.change")` 기록. 응답은 세션 갱신 이슈 방지를 위해 `UserOut`을 명시적으로 재구성해 반환.
- **핵심 기능**:
  - 현재/신규/확인 3중 검증 후 비밀번호 변경.
  - 변경 성공 시 `mustChangePassword: false`로 로컬 `AuthUser` 갱신(`setUser`) → 강제 변경 플로우 해제.
  - 실패 시(현재 비밀번호 불일치, 신규=기존과 동일 등) 서버 `detail` 메시지를 그대로 노출.
- **디렉터리·SSO 계정(R-7)**: `/auth/me` 의 `auth_source` 가 `ldap` 이면 "사내 디렉터리에서 변경", `external`(로컬 비밀번호 없는 SSO 계정)이면 "사내 IdP 에서 변경" 안내만 보여주고 폼을 그리지 않는다. 서버 `POST /auth/me/password` 도 400(`directory_account`/`no_local_password`).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
