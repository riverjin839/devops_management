# LAKE 서비스 상세 (`/lake-services/:id`)

> 화면 명세 — 그룹 「클러스터 — 관리 / 버전 / 실행 콘솔 / LAKE / APM」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/LakeServiceDetailPage.tsx` (+ `components/lake-services/{HealthBadge,ServiceTypeIcon}`, `components/ui/MacCard`)
- **목적 / UX**: 단일 LAKE 서비스 인스턴스의 현재 상태와 점검 이력을 확인하고 즉시 재점검하거나 인스턴스를 삭제한다.
- **UI 구성**: **ClusterSidebar 미사용**(단일 리소스 상세 페이지). `MacCard` 2장 — "현재 상태"(최근 점검 시각/메시지/details JSON 펼치기), "점검 이력"(`LakeServiceCheck` 최신순 타임라인). 헤더에 "지금 점검"/"삭제" 버튼 + 삭제 확인 `ConfirmDialog`.
- **Frontend**: `useLakeService(id)`, `useLakeServiceTypes()`, `useLakeServiceChecks(id, {limit:50})`, `useRunLakeServiceCheck()`, `useDeleteLakeService()` (모두 `hooks/useLakeServices.ts`). 호출 함수: `lakeServicesApi.{get,listChecks,runCheck,remove}`.
- **Backend**: `GET /api/v1/lake-services/{service_id}`, `GET .../checks`, `POST .../check`, `DELETE /api/v1/lake-services/{service_id}` — `backend/app/routers/lake_services.py`.
- **핵심 기능**:
  - 최근 점검 상태 + details JSON 원시 데이터 확인
  - 점검 기록(`LakeServiceCheck`)을 시간순 타임라인으로 확인
  - 즉시 재점검 실행, 인스턴스 삭제(연관 체크 이력 cascade 삭제)
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_

> ℹ️ **제거된 기능 — 트러블슈팅 가이드 / 서비스 지식 연동**: 이 화면이 `ServiceEntry`(서비스별
> 가이드/히스토리) 를 함께 보여주던 카드는 PEP/APP 서비스 삭제와 함께 제거되었다.

> ℹ️ **제거된 화면 — 애플리케이션 APM (Coroot) (`/coroot` 였음)**: COROOT APM 통합은 전체
> 제거되어 라우트/페이지/백엔드 라우터가 더 이상 존재하지 않는다
> (`navConfig.ts` 주석 참고 — 재추가하지 않음). 과거 명세는 git 히스토리에서 확인.
