# 차트메이커 편집 (`/chart-maker/new`, `/chart-maker/:id`)

> 화면 명세 — 그룹 「지식 허브」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/ChartMakerEditorPage.tsx` · `components/chart-maker/`(`ChartSpecForm` 스펙 양식 / `ChartCanvas` 렌더러 마운트 / `ChartVersionsDialog`) · `lib/chartMaker.ts`(데이터 원천 어댑터) · `vendor/chart-maker/`(원본 `chart-maker/src` 사본 — `scripts/chart-maker/sync_vendor.py` 로만 갱신, CI 가 `--check`)
- **목적 / UX**: 좌 스펙 양식(유형 9종 · 제목 · 클러스터 · 네임스페이스 · 기간 · 유형별 데이터/필드 매핑/표시 옵션) / 우 미리보기. 「그리기」를 눌러야 실데이터를 조회한다(쿼리 비용). PromQL 필드의 「라벨 확인」은 결과 라벨을 칩으로 보여 줘 매핑 필드(계열·출발·도착·region 라벨)를 고르게 한다. 설명은 필드 옆 `InfoHint`(라벨에 괄호 설명 없음). 우측 카드는 「미리보기」 + 조회 시각, 안 그린 상태는 `EmptyState`「아직 안 그림」. 버튼·칩 모양은 `components/chart-maker/styles.ts`.
- **검증**: 스펙 zod 스키마(`vendor/chart-maker/core/spec.ts`)로 입력할 때마다 검증 — 오류는 그 필드 아래, 필드에 안 붙는 오류는 양식 위.
- **데이터**: 변환·그리기는 브라우저(`resolveChart` + D3 렌더러), 원천은 PEP 백엔드 읽기 전용 — Prometheus `query`/`query_range`(클러스터별 `prometheus_url`, 꺼져 있으면 409), K8S 목록 8종(필요한 필드만 추린 Pod·ReplicaSet·Job·노드·노드 Event·Argo CD Application·VPA·NetworkPolicy), 문서 원천 `pep`(지식 허브 표준 작업 가이드 — 분류 = 범위, 가이드 간 링크 = 참조). 전부 여는 사람의 클러스터 접근 권한(`require_cluster_access` read)으로 조회.
- **노드 메트릭**: 캔들스틱·이중 축·호라이즌의 PromQL 칸과 카토그램의 색 칸은 「PromQL / 노드 메트릭」을 고른다. 노드 메트릭이면 `NodeMetricPicker` 로 메트릭·묶기(평균·최대·최소·합계)·노드를 고르고, 그 결과가 조회식(`max by (node) (node_metric{metric="cpu_percent", node=~"w1|w2.*"})`)으로 아래 칸에 보여 손으로도 고친다. 고르면 단위·이름·기준선·시간 격자·제목(손으로 고치지 않았을 때)이 함께 맞춰진다(`lib/nodeMetricExpr.ts`). Prometheus 가 꺼진 클러스터도 그리며, 한 차트에 PromQL 과 섞어도 된다. 네임스페이스는 노드 메트릭에 쓰지 않는다. 기간이 이력 보관 시간(노드 메트릭 ▸ 설정, 기본 6시간·최대 72시간)보다 길면 미리보기 위에 「노드 메트릭 보관 N시간」, 보고한 노드가 없으면 「노드 메트릭 보고 없음」.
  노드 메트릭 화면 추이의 「차트」는 `/chart-maker/new?cluster=<id>&metric=<key>` 로 열려 노드별 호라이즌 차트를 바로 그린다.
- **색·글자·모서리**: 차트 색 변수 `--cm-*` 를 `index.css` `.cm-host .cm-root` 가 `--chart-*`·`--status-*`·`--card` 토큰으로 덮고, 글자 크기는 `--fs-*`(밀도), 버튼·툴팁 모서리는 `--corner` 를 따른다. 차트 안 상태 표시는 문자(⚠ ✕) 대신 선 아이콘(`iconSvg` — 경고·실패), 메모의 설명은 hover(`cm-hint`).
- **저장**: `POST /chart-maker/charts`(새 차트 · 「사본 저장」) · `PUT /chart-maker/charts/{id}`(`base_version`, 다른 사람이 먼저 저장했으면 409 + 사유 토스트). 저장마다 버전(차트당 최근 100개, 저장 메모) — 「버전」 대화상자에서 불러와 저장하면 새 버전.
- **Backend**: `GET /api/v1/chart-maker/meta`(쓸 수 있는 클러스터·Prometheus/kubeconfig 여부), `POST /chart-maker/clusters/{id}/prom/query|query_range`, `POST /chart-maker/clusters/{id}/node-metrics/query|query_range`(`services/node_metrics/query.py` — 응답은 Prometheus 와 같은 모양), `GET /chart-maker/clusters/{id}/k8s/{kind}`, `GET /chart-maker/docs?source=pep&scope=`, `GET/PUT /chart-maker/charts/{id}`, `GET /chart-maker/charts/{id}/versions/{v}` — `routers/chart_maker.py` + `services/chart_maker.py`. 응답은 키 변환 없이(`JSONResponse`) 보내고 프론트도 문자열로 받아 파싱한다(스펙 키·Prometheus 라벨 보존). 모델 `models/chart_maker.py` `ChartMakerChart`/`ChartMakerVersion`. 테스트 `tests/test_chart_maker.py`·`tests/test_node_metric_query.py`.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
