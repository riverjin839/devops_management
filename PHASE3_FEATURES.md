# Phase 3 기능 정리 — K8S 진단 3종 + 읽기 전용 MCP

목업: 「PEP Phase 3 목업」 (모범 사례 · 업그레이드 영향 · 서비스 경로 진단 · 읽기 전용 MCP).
모든 기능은 **조회 전용**이다. 클러스터에 쓰기 명령을 보내지 않는다.

---

## 1. 모범 사례 점검 (Best Practices)

> 2026-12-28 삭제(D-354) — 아래는 이력이다.

**위치**: K8S 인스펙터 ▸ 「모범 사례」

**무엇을**: 워크로드(Deployment · StatefulSet · DaemonSet · CronJob)의 파드 템플릿을 규칙으로 판정한다.

### 규칙 (9개)

| 키 | 이름 | 분류 | 판정 | 수준 |
|---|---|---|---|---|
| `run_as_root` | root 실행 | 보안 | `runAsUser: 0` | 위험 |
|  |  |  | `runAsNonRoot` 미설정 | 주의 |
| `privileged` | 특권 컨테이너 | 보안 | `securityContext.privileged: true` | 위험 |
| `host_namespace` | 호스트 네임스페이스 | 보안 | `hostNetwork` · `hostPID` · `hostIPC` 사용 | 위험 |
| `host_path_write` | hostPath 쓰기 | 보안 | hostPath 볼륨을 `readOnly` 없이 마운트 | 위험 |
| `no_limits` | limits 없음 | 자원 | CPU·메모리 limits 없는 컨테이너 | 주의 |
| `no_requests` | requests 없음 | 자원 | CPU·메모리 requests 없는 컨테이너 | 주의 |
| `no_readiness` | readiness 없음 | 안정성 | readinessProbe 없음 | 주의 |
| `latest_tag` | latest 태그 | 안정성 | 이미지 태그 없음 또는 `latest` | 주의 |
| `no_pdb` | PDB 없음 | 안정성 | replicas ≥ 2 인데 맞는 PodDisruptionBudget 없음 | 주의 |

- 워크로드의 수준은 위반 중 가장 높은 것을 따른다(위험 하나라도 있으면 위험).
- 정렬 순서는 위험 → 주의, 그다음 네임스페이스 → 이름 → 규칙 순이다.
- 근거(어느 컨테이너·어느 값)는 행에 300자까지 남긴다.

### 화면

- 문제 행만 시트로 보인다. 열은 수준 · 네임스페이스 · 이름 · 종류 · 규칙 · 근거.
- 정상 워크로드는 「정상 N개」로 접어 둔다.
- 검색과 수준 필터를 둔다.

### 설정 (UI, admin)

- 「규칙」 대화상자에서 다음을 바꾼다.
  - 규칙별로 켜고 끈다.
  - 제외할 네임스페이스를 정한다. 기본은 `kube-system` · `kube-public` · `kube-node-lease`.
- 저장 위치: AppSetting `k8s_audit.settings`. 변경은 감사 로그에 남는다.

### 실패 처리

- 종류(Deployment 등)별 조회 실패는 따로 모은다. 나머지 종류는 그대로 판정한다.
- 실패 사유는 토스트 한 번으로 보인다.

### API

- `GET /k8s/{cluster_id}/audit/best-practices`: 클러스터 read 권한.
- `GET|PUT /k8s-audit/settings`: PUT 은 admin.

---

## 2. 업그레이드 영향 (Upgrade Impact)

> 2026-12-28 탭·화면 API 삭제(D-354) — 제거 API 검사는 인스펙터 항목 「제거되는 API」와 MCP `upgrade_impact` 로 남았다. 아래는 이력이다.

**위치**: K8S 인스펙터 ▸ 「업그레이드 영향」

**무엇을**: 목표 버전까지 올리면 제거되는 API 를 아직 쓰는 대상과, 노드 버전 차이를 보인다.

### 동작

- **목표 버전 선택**:
  - 현재 minor + 1 부터 + 5 까지 고를 수 있다.
  - 경로는 단계별로 보인다(예: 1.27 → 1.28 → 1.29).
- **제거 API 표**:
  - 1.22 · 1.25 · 1.26 · 1.27 · 1.29 · 1.32 에서 제거된 API 를 담는다.
  - 각 항목에는 group/version · kind · 제거 버전 · 대체 API 가 있다(PodSecurityPolicy 처럼 대체가 없는 것도 있다).
  - upstream 사실이라 코드 표로 둔다.
- **리소스 검사**:
  - 대상 리소스는 대체 API 경로로 조회하고, 그 경로가 없으면 옛 group/version 으로 조회한다.
  - 리소스가 실제로 어떤 apiVersion 으로 만들어졌는지는 `managedFields` 와 `last-applied-configuration` 으로 판단한다.
- **Helm 릴리스 검사**: 릴리스마다 최신 리비전의 매니페스트에서 제거될 apiVersion 을 찾는다.
- **kubelet 버전 차이**:
  - 노드 kubelet 이 목표 API 서버보다 허용 범위 넘게 낮은지 판정한다.
  - 허용 범위는 1.28 이상에서 3 minor, 그 아래에서 2 minor 다.
  - 먼저 올려야 할 노드 목록을 보인다.

### 화면

- 상단에 현재 버전과 경로를 표시한다(`v1.27.x · 1.27 → 1.28 → 1.29`).
- 「영향 리소스」 시트: 수준 · 종류 · 네임스페이스 · 이름 · 쓰는 API · 제거 버전 · 대체.
- 「Helm 릴리스」 시트: 릴리스 · 네임스페이스 · 차트 · 쓰는 API · 제거 버전.
- 「단계」 시트: 단계마다 제거 API 수와 발견 수를 보인다.
  - 머리에는 「kubelet N / M 호환」을 표시한다.
  - 비호환 노드가 있으면 주의 색으로 바뀐다.

### API

- `GET /k8s/{cluster_id}/audit/upgrade?target=1.NN`
  - 범위를 벗어난 target 은 오류와 함께 선택 가능한 목록을 돌려준다.

---

## 3. 서비스 경로 진단 (Service Path)

**위치**: K8S 상세 관리 서랍 ▸ 「경로」 탭. Service · Ingress 에만 있다.

**무엇을**: 트래픽 경로 Ingress → Service → EndpointSlice → Pod → 컨테이너 포트를 구간별로 판정한다. 각 구간은 통과 · 실패 · 주의 · 정보 중 하나다.

### 구간별 판정

| 구간 | 실패/주의 조건 |
|---|---|
| Ingress → Service | backend Service 없음, 또는 Service 에 그 포트가 없음 → 실패 |
| Service (ExternalName) | 클러스터 밖 이름으로 넘긴다 → 정보, 여기서 진단 종료 |
| Service → Endpoint | 준비된 엔드포인트 0개 → 실패 (`준비 N / 전체`) |
| Endpoint → Pod | selector 없음 → 정보 (엔드포인트 수동 관리) |
|  | 라벨이 맞는 Pod 0개 → 실패 |
|  | 준비 안 된 Pod 있음 → 주의 (`Pod N / M 정상`) |
| Service 포트 | `targetPort`(이름 또는 숫자)가 컨테이너 포트와 맞지 않음 → 실패 |
| NetworkPolicy | 이 Pod 들에 적용되는 정책 수를 정보로 보인다(차단 여부는 판정하지 않음) |

- Ingress 는 규칙의 backend 마다 체인을 따로 그린다.

### 화면

- 맨 위에 노드 체인(가로)을 그린다. 실패 노드는 테두리와 색으로 강조한다.
- 아래 시트의 열은 구간 · 결과 · 확인값 · 사유.

### API

- `GET /k8s/{cluster_id}/resources/{kind}/{namespace}/{name}/path`: kind 는 services 또는 ingresses.

---

## 4. 읽기 전용 MCP 서버

> 처음 만든 범위다. 2026-12-23 에 운영 도구 21개(조회 14·실행 7)를 더했다 — 지금 도구와 권한은 [docs/MCP_GUIDE.md](docs/MCP_GUIDE.md).

**위치**: 설정 ▸ 연동 ▸ 「MCP」

**무엇을**: 외부 AI 클라이언트(Claude Desktop 등)가 PEP 데이터를 조회하게 한다. 쓰기 도구는 없다.

### 프로토콜

- 엔드포인트는 `POST /api/v1/mcp` 이고 Streamable HTTP 방식으로 JSON 응답을 돌려준다. `GET` 은 405.
- JSON-RPC 메서드:
  - `initialize`: 프로토콜 버전 2025-06-18 · 2025-03-26 · 2024-11-05 협상.
  - `ping`
  - `tools/list`: 모든 도구에 `readOnlyHint` 를 붙인다.
  - `tools/call`
  - notification 에는 202 를 돌려준다.
- HTTP 응답 코드:
  - 토큰 없음·잘못됨 → 401 + `WWW-Authenticate`.
  - 기능 꺼짐 → 403.
- JSON-RPC 오류 코드:
  - -32601: 없는 메서드.
  - -32602: 잘못된 인자.
  - -32600: 잘못된 요청.
  - -32700: 파싱 실패.
- 도구 실행 오류(kubeconfig 없음 등)는 `isError: true` 와 구체적 사유로 돌려준다.

### 도구 (6개)

| 도구 | 내용 |
|---|---|
| `list_clusters` | 볼 수 있는 클러스터 목록(id · 이름 · 상태) |
| `get_resource` | 리소스 정의(정규화). Secret 값은 해시로 바꾼다 |
| `list_changes` | 변경 기록 |
| `best_practices` | 1번 결과 |
| `upgrade_impact` | 2번 결과(target 인자) |
| `service_path` | 3번 결과 |

### 인증 · 권한

- **토큰**:
  - 사용자가 각자 발급한다. viewer 도 발급할 수 있다.
  - 형식은 `pep_mcp_` 접두사 + 난수.
  - 원문은 발급할 때 한 번만 보인다. DB 에는 SHA-256 해시와 앞자리(prefix)만 저장한다.
- **만료**: 발급할 때 기간을 정한다. 최대 기간은 설정값(1–730일, 기본 365일)이다.
- **권한**: 토큰 소유자의 클러스터 **read** 범위를 그대로 따른다. 비활성 사용자의 토큰은 거부한다.
- **사용 기록**: `last_used_at` 을 1분에 한 번까지만 갱신한다.
- **감사 로그**: 도구 호출마다 `mcp.tool_call` 을 남긴다.

### 설정 (UI)

- **MCP 카드**(admin):
  - 켜기/끄기. 기본은 **꺼짐**이다.
  - 토큰 최대 기간.
  - 클라이언트 연결용 엔드포인트 주소를 복사할 수 있다.
- **토큰 카드**:
  - 내 토큰 목록을 보인다. admin 은 전체를 본다.
  - 열: 이름 · 소유자 · 앞자리 · 마지막 사용 · 만료.
  - 만료 임박은 주의 색, 만료는 위험 색으로 보인다.
  - 「발급」 대화상자에서 이름과 기간을 받는다. 발급 직후 원문 복사 화면을 보인다.
  - 「폐기」는 확인을 거친다.
- **도구 카드**(admin): 도구별로 허용을 켜고 끈다. 기본은 전부 허용이다.

### 저장

- 테이블 `mcp_tokens`: id · name · user_id · token_hash(unique) · prefix · created_at · expires_at · last_used_at.
- AppSetting `mcp.settings`: enabled · tools · max_token_days.

### API (관리)

- `GET|PUT /mcp/settings`: PUT 은 admin.
- `GET|POST /mcp/tokens`
- `DELETE /mcp/tokens/{id}`: 본인 토큰, admin 은 전체.

---

## 공통 원칙

- 전부 조회 전용이다. 클러스터를 바꾸는 동작은 없다.
- 오류는 토스트(제목 + 구체적 사유)로만 보인다. 실행 로그 패널은 없다.
- 정상은 중립색으로 접어 두고, 문제만 색 글자로 보인다.
- 환경마다 다른 값은 화면 설정으로 뺀다.
  - 모범 사례: 규칙 · 제외 네임스페이스.
  - MCP: 켜기 · 도구 허용 · 토큰 기간.
- 부분 실패는 나머지 결과를 막지 않는다. 실패 사유만 따로 알린다.
