# Observability 가이드 — 관측 스택 대시보드

`/observability` 는 PEP → 클러스터 방향의 **조회** 화면이다. 관측 스택(kube-prometheus-stack 등)의 개별 지표·규칙·타겟·발화 중 알람을 dense 테이블로 훑는다.

> **2026-12-16**: PEP 의 알람 수신 기능(`/alerts` 인박스·알림 규칙·`/observability/alerts/ingest`)은 제거했다. 알람은 Alertmanager 가
> 원래 수신처(사내 메신저 등)로 보낸다. 발화 중 알람은 이 화면의 「발화 중 알람」 뷰에서 Alertmanager 를 읽어 본다.

---

## 1. `/observability` — 지표 대시보드

> **K8S 7계층**(2026-12-18): 첫 모듈 「K8S 7계층」의 「계층」 보기가 기본이다. 신호는 이 모듈의 지표 행이고 **카테고리 `L1`~`L7` 이 계층**이다 —
> 지표 편집에서 카테고리를 바꾸면 계층이 바뀐다. 목표·완료 기준·금지선은 [OBSERVABILITY_7LAYER_PLAN.md](OBSERVABILITY_7LAYER_PLAN.md).

### 1-1. 클러스터 설정

**클러스터 관리 → 정보 수정 → 모니터링 연동** 에서 클러스터마다 켠다.

| 항목 | 설명 |
|---|---|
| Observability 대시보드 사용 | 꺼져 있으면 화면이 "미연결"로만 뜬다. **켜야 조회한다.** |
| Prometheus URL | 비우면 전역 `PROMETHEUS_URL`. (클러스터 추이와 같은 값을 공유한다) |
| Alertmanager URL | 비우면 전역 `ALERTMANAGER_URL` |
| 수집 모드 | `pull` = PEP 가 직접 조회 / `push` = in-cluster 수집기가 스냅샷 전송 |

### 1-2. 수집 모드 — pull vs push

**pull (기본)** — PEP 백엔드에서 클러스터의 Prometheus·Alertmanager 로 HTTP 가 통하는 환경.
설정만 하면 끝이고, 화면에 `실시간` 배지가 뜬다.

**push** — 폐쇄망/네트워크 분리로 PEP 에서 클러스터에 닿지 않는 환경. 클러스터 안에서 수집기가
주기적으로 긁어 PEP 로 밀어넣고, 화면은 `스냅샷 · n분 전` 배지로 신선도를 보여준다.

```bash
# 1) 수집기가 쓸 토큰 시크릿 생성 (PEP 의 ALERT_INGEST_TOKEN 과 같은 값)
kubectl -n monitoring create secret generic pep-ingest \
  --from-literal=token=<ALERT_INGEST_TOKEN>

# 2) 매니페스트의 PEP_URL / 네임스페이스 / 서비스명을 환경에 맞게 고친 뒤 적용
kubectl apply -f deploy/k8s/base/observability/pep-collector-cronjob.yaml
```

수집기는 5분마다 아래를 PEP 로 POST 한다 (`kind` 별로 1건씩):

| kind | 소스 |
|---|---|
| `metrics` | 지표 카탈로그의 PromQL 을 `/api/v1/query` 로 실행한 결과 `{key: {value, labels}}` |
| `rules` | `/api/v1/rules` 원본 |
| `targets` | `/api/v1/targets?state=active` 원본 |
| `alerts` | `/api/v1/alerts` 원본 |

`POST /api/v1/observability/snapshot/ingest` 는 같은 (클러스터, 모듈, kind) 의 최신 5건만
남기고 오래된 스냅샷을 정리한다.

### 1-3. 지표 카탈로그는 코드가 아니라 DB 행이다

CLAUDE.md §UI-First 원칙에 따라 **지표 목록·PromQL·임계값·표시형식이 전부 DB 행**이다
(`observability_modules` / `observability_metrics`). 최초 부팅 시
`services/observability/catalog_seed.py` 의 기본값이 seed 되고, 그 뒤로는 화면에서 편집한 값이
원천이다 (seed 는 테이블이 비었을 때만 동작하므로 편집한 값을 덮어쓰지 않는다).

**기본 지표가 안 맞으면 화면에서 고친다.** 특히 job 라벨은 배포마다 다르다:

```promql
# 기본값 (정규식으로 넓게 잡아둔 상태)
min(up{job=~".*prometheus.*"})

# 헬름 릴리스명이 다르면 예컨대 이렇게
min(up{job="kube-prometheus-stack-prometheus"})
```

지표 필드:

| 필드 | 의미 |
|---|---|
| `키` | 모듈 안에서 고유한 슬러그. push 모드 스냅샷의 키와 일치해야 한다 |
| `PromQL` | 이 지표의 표현식. 결과 시리즈가 여러 개면 **가장 나쁜 값**을 대표로 표시 |
| `임계값` | `warning:70,critical:90` 형식. 비우면 항상 정상으로 보이는 정보성 지표 |
| `값이 낮을수록 나쁨` | `up` 처럼 0 이 장애인 지표에 체크 (`critical:1` + 체크 → 1 미만이 심각) |
| `표시 형식` | 숫자 / 가동여부 / 비율(%) / 바이트 / 시간(초) — 단위 환산에 쓰인다 |
| `설명` | 운영자가 화면에서 읽는 도움말. 무엇을 의심해야 하는지 적어둔다 |

### 1-4. 모듈 추가 (alert-forwarder / opensearch-stack / fluent-operator)

세 모듈은 탭에 "준비중"으로 자리만 잡혀 있다. **지표를 1개라도 추가하면 자동으로 활성화**된다 —
백엔드 코드를 고칠 필요가 없다.

- 화면: `/observability` → 모듈 탭에서 대상 모듈 선택 불가 상태이므로, 먼저
  `POST /api/v1/observability/metrics` 로 `module_key` 를 지정해 1건 추가하거나,
  `catalog_seed.py` 의 `METRICS` 에 기본값을 넣어 배포한다.
- 예: fluent-operator 라면 `fluentbit_output_retries_failed_total`,
  `fluentbit_input_records_total` 같은 지표를 등록한다.

`지표 / 알람 규칙 / 스크레이프 타겟 / 발화중 알람` 4개 뷰 중 뒤의 3개는 Prometheus HTTP API 를
직접 읽으므로 `kube-prometheus-stack` 모듈에서만 열린다. 다른 모듈은 `지표` 뷰만 쓴다.

---

## 2. 트러블슈팅

| 증상 | 확인할 것 |
|---|---|
| `/observability` 가 계속 "미연결" | 클러스터 정보 수정에서 **Observability 사용**이 켜져 있는지. Prometheus URL 이 백엔드 파드에서 도달 가능한지 |
| 지표가 전부 "오류" | job 라벨 불일치가 가장 흔하다. 지표 편집에서 PromQL 의 `job=~"..."` 를 실제 값으로 |
| 규칙/타겟 탭이 비어 있음 | Prometheus HTTP API(`/api/v1/rules`)가 열려 있는지. push 모드면 수집기가 `rules`/`targets` 스냅샷을 보내는지 |

관련 코드: `backend/app/routers/observability.py`,
`backend/app/services/observability/catalog_seed.py`,
`backend/app/services/alertmanager_service.py`,
`frontend/src/pages/ObservabilityPage.tsx`.
화면 명세는 `docs/SCREENS.md`, 환경변수는 `docs/ENVIRONMENT.md`.
