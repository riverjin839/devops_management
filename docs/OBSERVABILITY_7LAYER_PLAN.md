# OBSERVABILITY 7계층 관측 — 검토 계획

> 상태: **1차 구현 완료(2026-12-18)** — 이 문서는 사용자가 직접 고쳐 가는 계획서다. 목표·완료 기준·금지선을 바꾸면
> 다음 세션에서 "docs/OBSERVABILITY_7LAYER_PLAN.md 반영해줘" 로 이어 간다.

## 1. 목표

**K8S 를 중심으로, 서비스를 OSI 7계층 전부의 기준에서 가시화·관측한다.**
장애가 났을 때 "어느 계층에서 깨졌나"를 한 화면에서 먼저 답하고, 그 계층의 신호와 원인 화면으로 바로 내려간다.

| 계층 | K8S 에서 보는 것 | 1차 신호(기본값 — 화면에서 고침) |
|---|---|---|
| L7 애플리케이션 | Ingress·DNS·API 서버·파드 | Ingress 5xx·p99, CoreDNS SERVFAIL, apiserver 5xx, CrashLoop |
| L6 표현 | TLS·인증서 | 인증서 만료 일수(blackbox), cert-manager 미발급 |
| L5 세션 | TCP 연결 수명 | ESTABLISHED, 연결 리셋, TIME_WAIT |
| L4 전송 | TCP·conntrack·Service | 재전송률, conntrack 사용률, Listen 큐 넘침, 엔드포인트 없는 Service |
| L3 네트워크 | 파드 IP·라우팅·정책 | CNI 드롭, 정책 거부, ICMP 오류 |
| L2 데이터링크 | veth·ARP·CNI 엔드포인트 | 인터페이스 드롭, ARP 항목, CNI 엔드포인트 비정상 |
| L1 물리 | 노드·NIC·디스크 | 노드 NotReady, NIC 링크 다운, NIC 오류, 디스크 포화 |

## 2. 완료 기준

### 1차 (이번 구현) — 클러스터 단위 계층 매트릭스
- [x] 관측 지표 화면에 **K8S 7계층** 모듈이 첫 모듈로 뜨고, 기본 보기가 **계층**(L7→L1 시트)이다.
- [x] 계층 행 = 상태(가장 나쁜 신호) · 이상/신호 `n/m` · 대표 이상 값과 신호 이름. 이상 계층은 처음부터 펼친다.
- [x] 신호 = `observability_metrics` 행(카테고리 `L1`~`L7`). PromQL·임계값·표시 형식·계층을 **화면에서 편집**(연필 → 지표 수정).
- [x] 카테고리가 L1~L7 이 아닌 신호는 「미분류」로 모아 보여 준다(사라지지 않는다).
- [x] 수집 실패 신호는 「오류/미연결」 + 사유 hover — 정상으로 보이지 않는다. Prometheus 미연결은 기존 `OfflineState`.
- [x] pull/push(스냅샷) 두 수집 경로를 그대로 탄다(기존 `metrics/values`).

### 2차 — 서비스 단위 (목표의 "서비스 중심")
- [ ] 행 = 서비스(NS/Service·Ingress), 열 = L1~L7 인 **매트릭스 시트**. 칸 = 상태, 사유는 칸 hover.
- [ ] 신호 PromQL 에 서비스 라벨 템플릿(`{namespace="$ns", service="$svc"}`)을 두고 `sum by` 로 한 번에 질의.
- [ ] 서비스 → 파드 → 노드 매핑으로 L1~L3 신호를 그 서비스가 올라간 노드·파드에 귀속.

### 3차 — 원인 화면 연결
- [ ] 계층 행 → 원인 화면 링크: L1 노드, L2·L3 Cilium 데이터패스·패킷 흐름, L4 서비스 구성, L7 파드 로그·이벤트.
- [ ] 계층 상태 시간축(최근 24시간 계층별 상태 띠).

## 3. 금지선

- **계층 정의·신호를 코드에 박지 않는다.** 신호는 DB 행(UI-First). 시드는 최초 1회 기본값일 뿐 — 운영자가 지운 신호를 다시 살리지 않는다.
- **조회만 한다.** 이 화면은 클러스터를 바꾸는 실행(재시작·스케일·정책 변경)을 갖지 않는다.
- **새 수집 에이전트를 만들지 않는다.** 표준 exporter(node-exporter·kube-state-metrics·cilium·ingress-nginx·coredns·blackbox·cert-manager)가 노출한 것만 읽는다. 없는 지표는 "값 없음/오류"로 보이게 둔다.
- **값을 지어내지 않는다.** 실패·미연결·스냅샷 오래됨을 "정상"이나 빈 표로 숨기지 않는다(D-183).
- **카드 그리드·KPI 타일·계층별 카드 금지.** 계층은 시트 행이다(§12.12.4). 설명 문장은 hover(ⓘ).
- **실행 로그 패널 금지**(CLAUDE.md custom 요청) — 오류는 표 안 상태와 toast.
- **알람 수신을 되살리지 않는다.** 알람은 Alertmanager 가 원래 수신처로 보낸다(2026-12-16 결정).

## 4. 구현 위치 (1차)

| 구분 | 파일 |
|---|---|
| 기본 신호 시드 | `backend/app/services/observability/catalog_seed.py` (`LAYER_MODULE`·`LAYER_METRICS`) |
| 계층 시트 | `frontend/src/components/observability/LayerMatrix.tsx`, 계층 목록 `shared.tsx` `OSI_LAYERS` |
| 화면 연결 | `frontend/src/pages/ObservabilityPage.tsx` (보기 탭 「계층」) |

## 5. 검토할 것 (사용자 결정 필요)

1. 2차 서비스 매트릭스의 "서비스" 단위 — Service 기준인가, Ingress 호스트 기준인가, 서비스 아키텍처 문서의 서비스 기준인가.
2. L5·L6 은 K8S 표준 지표가 얇다 — 서비스 메시(Istio/Cilium mTLS) 지표를 신호 후보로 넣을지.
3. 계층 보기를 허브 탭(지금은 숨은 「관측」 묶음)으로 올릴지.

## 6. 1차 화면

목업 데이터로 찍은 화면(`docs/mockups/`):

- 계층 시트 — ![계층](mockups/observability-7layer.png)
- 신호 편집 — ![편집](mockups/observability-7layer-edit.png)
