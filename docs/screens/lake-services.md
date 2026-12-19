# LAKE 서비스 (`/lake-services`)

> 화면 명세 — 그룹 「클러스터 — 관리 / 버전 / 실행 콘솔 / LAKE / APM」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **2026-10-14 (D-128) → 2026-12-14 D-261 로 대체**: 목록 카드·상세의 "지금 점검" 은 결과(상태·응답 ms·메시지)를 보이고, 비활성 409 등 오류·경고는 토스트로 알린다.

- **파일**: `frontend/src/pages/LakeServicesPage.tsx` (+ `components/lake-services/{LakeServiceCard,AddLakeServiceModal}`)
- **목적 / UX**: K8s 위에 올라간 LAKE 도메인 OSS(airflow/spark/iceberg/trino/starrocks/jupyterlab/superset/polaris) 인스턴스를 클러스터·카테고리(카탈로그/런타임/분석)별로 목록 조회하고, 카드에서 바로 헬스체크를 실행하거나 상세로 진입한다.
- **UI 구성**:
  - `ClusterSidebar` — `allowAll` + `allLabel="전체 클러스터"` + `iconOnly` (`sticky top-4`로 고정)
  - 헤더 + "서비스 등록" 버튼(`AddLakeServiceModal`)
  - 카테고리 필터 칩(전체/카탈로그/런타임/분석, 카운트 표시)
  - 서비스 카드 그리드(`LakeServiceCard` — 클릭 시 상세 이동, "지금 점검" 버튼)
- **Frontend**: `useLakeServiceTypes()`(카탈로그 타입 라벨 매핑), `useLakeServices({clusterId, category, limit:200})`, `useRunLakeServiceCheck()` mutation. 로컬 state: `selectedClusterId`, `category`, `addOpen`. 호출 함수: `lakeServicesApi.{listTypes,list,runCheck}` (via `hooks/useLakeServices.ts`).
- **Backend**: `GET /api/v1/lake-services/types`, `GET /api/v1/lake-services`(필터: clusterId/serviceType/category/enabled), `POST /api/v1/lake-services/{id}/check` — `backend/app/routers/lake_services.py`. 모델 `LakeService`/`LakeServiceCheck`(`backend/app/models/lake_service.py`) — `service_type`은 코드 catalog(정적 enum), `category`는 catalog/runtime/analytics, cluster FK로 cascade 삭제. 서비스 타입 카탈로그 자체의 CRUD는 별도 라우터 `backend/app/routers/lake_service_types.py`(`/lake-service-types`, `LakeServiceType` 모델)로 관리.
- **핵심 기능**:
  - 클러스터(전체 포함)/카테고리 필터로 LAKE 서비스 조회
  - 카드에서 즉시 헬스체크 실행("지금 점검", 실행 중 로딩 표시)
  - 서비스 등록 모달(`AddLakeServiceModal` — 클러스터/타입/엔드포인트 입력)
  - 상세 페이지(`/lake-services/:id`)로 드릴다운
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
