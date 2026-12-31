# 사용 매뉴얼 (`/manual`, `/manual/:topic`)

> 화면 명세 — 그룹 「홈 / 인증 / 시스템」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `pages/ManualPage.tsx` · `components/manual/ManualEditor.tsx` · `manual/`(`content/*.ts` 기본 내용, `manuals.ts` 라우트 매칭) · `components/common/ManualLink.tsx`
- **목적 / UX**: 화면 안 설명 문장 대신 화면별 설명서. 상단바 「사용법」(책 아이콘)이 현재 라우트의 매뉴얼을 새 탭으로 연다(D-359). 문장은 짧게 끊는다.
- **UI 구성**: `PageShell density="doc"`. `/manual` 은 영역별 목록, `/manual/:topic` 은 목차 + 섹션별 `MacCard`(`RichContent`). 머리에 「편집」·「화면 열기」, 저장본이 있으면 「기본값」과 수정자·날짜.
- **편집**: 제목·요약·섹션 추가/삭제/순서, 본문은 `RichTextEditor`. viewer 는 버튼 비활성. 저장 안 하고 나가면 경고, 그사이 다른 사람이 저장했으면 409.
- **Frontend**: `hooks/useManuals.ts` → `manualsApi`. 새 화면은 `content/*.ts` 에 토픽(`paths`)을 더한다.
- **Backend**: `routers/manuals.py` — `GET /manuals`, `PUT`·`DELETE /manuals/{key}`(operator 이상). 저장본은 `app_settings` `manual:<key>`(백업에 포함).
- **목록에서만 여는 매뉴얼**(특정 화면이 아닌 절차, `paths` 비움): `getting-started`(시작하기) · `k8s-daily`(K8S 일상 운영) · `airgap-dev`(폐쇄망 개발 — 화면이 없어 `route` 도 비움, 명령은 `docs/airgap-dev-guide/` 와 같게 유지).
