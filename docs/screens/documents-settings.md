# 문서 연동 (`/documents/settings`)

> 화면 명세 — 그룹 「지식 허브」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **2026-12-20 (D-293)**: 새 화면 — 폐쇄망 문서 이동(zip)·사내 메신저 알림·draw.io 주소.

- **파일**: `frontend/src/pages/DocHubSettingsPage.tsx` · 훅 `hooks/useDocHub.ts`(`useDocHubSettings`·`useSaveDocHubSettings`·`useImportDocs`) · Confluence 동기화 설정 `components/documents/ConfluenceDocsSettingsDialog.tsx`
- **목적 / UX**: 문서를 위계 그대로 zip 으로 내보내고 가져온다(다른 PEP·사내 위키 이관). 사내 메신저(CUBE 등)는 설정 › 알림 채널에 등록한 Webhook 채널을 골라 AI 정리 승인·장애 문서·열람 화면 「공유」를 보낸다. draw.io 편집기는 사내에 띄운 draw.io 주소를 넣으면 열린다.
- **UI 구성**:
  - 머리: 「문서 관리」 + 하위 화면 탭 · 「Confluence 동기화」(admin — 기존 설정 대화상자).
  - 「내보내기 · 가져오기」 키=값 시트: 내보내기(범위 — 전체 또는 문서 하나와 그 하위 · 「zip 받기」) · 가져오기(위치 · 「zip 가져오기」, operator 이상).
  - 「메신저 · 편집기」 키=값 시트(admin 만 바꿈, 그 외 비활성 + 사유): 알림 채널 · 알림(AI 정리 승인·장애 문서 스위치) · draw.io 주소 · 「저장」.
  - zip 구조: 하위가 있는 문서는 `제목.html` + `제목/` 폴더, `manifest.json` 에 유형·서비스·상태·태그. 가져오기는 .html·.md·.txt(최대 500개·업로드 30MB·압축을 푼 크기 파일당 10MB·합계 100MB), 폴더만 있으면 빈 상위 문서를 만든다.
- **Backend**: `GET/PUT /api/v1/doc-hub/settings`(PUT admin, AppSetting `doc_hub`) · `GET /api/v1/doc-hub/export?root_id=` · `POST /api/v1/doc-hub/import`(multipart `file`·`parent_id`) · `POST /api/v1/doc-hub/guides/{id}/share` — `services/doc_hub.py` `export_zip`·`import_zip`·`notify`(`services/notifier.send_via_channel`).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
