# Observability 가이드 — 관측 스택 연동(백엔드)

PEP 가 클러스터의 관측 스택(kube-prometheus-stack 등)에서 지표·규칙·타겟·발화 중 알람을 읽는 연동이다.

> **2026-12-19**: 조회 화면 `/observability`(관측 지표)는 지웠다(#1216). 옛 주소는 K8S 클러스터 화면 상태 탭으로 이동하고,
> DevOps 홈·메인 레일의 OBSERVABILITY 바로가기도 뺐다. 백엔드 API(`/api/v1/observability/*`)·push 수집기·지표 카탈로그는 남아 있다 —
> 아래 설정·카탈로그 편집은 API 로 한다.
>
> **2026-12-16**: PEP 의 알람 수신 기능(`/alerts` 인박스·알림 규칙·`/observability/alerts/ingest`)은 제거했다. 알람은 Alertmanager 가
> 원래 수신처(사내 메신저 등)로 보낸다.

---

## 1. 연동 설정과 지표 카탈로그

> **K8S 7계층**(2026-12-18): 카탈로그에 「K8S 7계층」 모듈과 기본 신호 24개가 시드된다. 신호는 이 모듈의 지표 행이고 **카테고리 `L1`~`L7` 이 계층**이다.
> 계층 시트 화면은 관측 지표 화면 제거로 보류. 목표·완료 기준·금지선은 [OBSERVABILITY_7LAYER_PLAN.md](OBSERVABILITY_7LAYER_PLAN.md).

### 1-1. 클러스터 설정

**클러스터 관리 → 정보 수정 → 모니터링 연동** 에서 클러스터마다 켠다.

| 항목 | 설명 |
|---|---|
| Observability 대시보드 사용 | 꺼져 있으면 조회 API 가 `offline`(미연결)으로 답한다. **켜야 조회한다.** |
| Prometheus URL | 비우면 전역 `PROMETHEUS_URL`. (클러스터 추이와 같은 값을 공유한다) |
| Alertmanager URL | 비우면 전역 `ALERTMANAGER_URL` |
| 수집 모드 | `pull` = PEP 가 직접 조회 / `push` = in-cluster 수집기가 스냅샷 전송 |

### 1-2. 수집 모드 — pull vs push

**pull (기본)** — PEP 백엔드에서 클러스터의 Prometheus·Alertmanager 로 HTTP 가 통하는 환경.
설정만 하면 끝이고, 조회 응답의 `source` 가 `live` 다.

**push** — 폐쇄망/네트워크 분리로 PEP 에서 클러스터에 닿지 않는 환경. 클러스터 안에서 수집기가
주기적으로 긁어 PEP 로 밀어넣고, 조회 응답은 `source: snapshot` 과 `snapshot_age_sec`·`stale` 로 신선도를 알려준다.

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
`services/observability/catalog_seed.py` 의 기본값이 seed 되고, 그 뒤로는 편집한 값이
원천이다 (seed 는 테이블이 비었을 때만 동작하므로 편집한 값을 덮어쓰지 않는다).
편집 화면은 지웠으므로 `PUT /api/v1/observability/metrics/{id}`(추가 `POST /metrics`, 미리 조회 `POST /metrics/preview`)로 고친다.

**기본 지표가 안 맞으면 API 로 고친다.** 특히 job 라벨은 배포마다 다르다:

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
| `설명` | 운영자가 읽는 도움말. 무엇을 의심해야 하는지 적어둔다 |

### 1-4. 모듈 추가 (alert-forwarder / opensearch-stack / fluent-operator)

세 모듈은 "준비중"(`status: planned`)으로 자리만 잡혀 있다. **지표를 1개라도 추가하면 자동으로 활성화**된다 —
백엔드 코드를 고칠 필요가 없다.

- `POST /api/v1/observability/metrics` 로 `module_key` 를 지정해 1건 추가하거나,
  `catalog_seed.py` 의 `METRICS` 에 기본값을 넣어 배포한다.
- 예: fluent-operator 라면 `fluentbit_output_retries_failed_total`,
  `fluentbit_input_records_total` 같은 지표를 등록한다.

조회 API 중 `prometheus/rules`·`prometheus/targets`·`prometheus/active-alerts` 는 Prometheus·Alertmanager HTTP API 를
직접 읽으므로 `kube-prometheus-stack` 모듈에서만 의미가 있다. 다른 모듈은 `metrics/values` 만 쓴다.

---

## 2. 트러블슈팅

| 증상 | 확인할 것 |
|---|---|
| 조회 API 가 계속 `offline`(미연결) | 클러스터 정보 수정에서 **Observability 사용**이 켜져 있는지. Prometheus URL 이 백엔드 파드에서 도달 가능한지 |
| 지표가 전부 "오류" | job 라벨 불일치가 가장 흔하다. `POST /metrics/preview` 로 시험한 뒤 PromQL 의 `job=~"..."` 를 실제 값으로 |
| 규칙/타겟 조회가 비어 있음 | Prometheus HTTP API(`/api/v1/rules`)가 열려 있는지. push 모드면 수집기가 `rules`/`targets` 스냅샷을 보내는지 |

관련 코드: `backend/app/routers/observability.py`,
`backend/app/services/observability/catalog_seed.py`,
`backend/app/services/alertmanager_service.py`.
지운 화면의 기록은 `docs/screens/observability.md`, 환경변수는 `docs/ENVIRONMENT.md`.
