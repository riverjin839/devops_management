# 내장 점검(Deep Checker) 가이드

> K8S 인스펙터의 Python 내장 점검이 어떻게 생겼고 어디서 도는지 정리한 참조 문서. 새 점검을 **실제로 추가**할 때는
> `.claude/skills/add-deep-checker` 스킬을 쓴다. 화면 명세는 `docs/screens/manager-clusters-inspector.md`.

## 1. 구조

명령 한 줄의 출력으로 판정할 수 없는 점검(인증서 잔여일, etcd 단편화율, OOM 집계 …)은 체커가 조회·계산·판정까지 한다.

| 계층 | 파일 | 역할 |
|---|---|---|
| 체커 | `backend/app/services/registered_checks/*_checker.py` | `DeepCheckerBase` 하위 클래스 1개 = 점검 1개 |
| 기반 | `registered_checks/base.py` | `DeepCheckContext`(클러스터·기준값) · `DeepCheckOutcome`(상태·메시지·세부) · `safe_run()`(예외를 결과로) |
| 레지스트리 | `registered_checks/registry.py` | `REGISTRY` = 체커 + 화면 폼 선언(`DeepCheckTypeSpec`) · `STEP_PLANS` |
| 판정기 | `backend/app/services/inspector/checks.py` | `check.<종류>` 로 인스펙터에 연결, 기본 항목 `_DEFAULTS` |
| 정기 실행 | `backend/app/services/inspector/schedule.py` | 그룹별 cron → JOB 실행·이력·알림·자동 AI 진단 |

상태는 `healthy→통과` · `warning→경고` · `critical→실패` 로 옮기고, `pending` 이거나 조회 중 예외가 났으면 **수집 실패**다 —
클러스터 문제로 세지 않는다. 기준값은 임계값(`threshold_fields`)과 파라미터(`param_fields`)를 한 묶음으로 항목의
`spec.params` 에 담고, 클러스터마다 다르면 `spec.cluster_params` 가 덮는다. 둘 다 인스펙터 ▸ 그룹 ▸ 항목 상세 ▸ 수정에서 고친다.

옛 자동 점검(점검 매트릭스·심층 점검 정의·superpod CronJob)은 2026-12-23 에 지웠다(D-319).

## 2. 목록

| check_type | 표시명 | 처음 켜짐 | 요지 |
|---|---|---|---|
| `cert_expiry` | K8s 인증서 만료 | ✅ | `kubeadm certs check-expiration` 잔여일 |
| `etcd_defrag` | etcd 단편화/알람 | ✅ | `etcdctl endpoint status`+`alarm list` 단편화율 |
| `cni_flow` | Cilium Hubble flow | ✅ | 최근 N초 flow 중 DROPPED/ERROR 비율 |
| `pvc_health` | PVC/PV 상태 | ✅ | Pending/Lost PVC + orphan PV |
| `image_pull` | ImagePull/CrashLoop | ✅ | ImagePullBackOff/ErrImagePull/CrashLoop 카운트 |
| `audit_rbac` | Audit/RBAC sprawl | ✅ | audit policy CM 존재 + cluster-admin 수 |
| `removed_api` | 제거되는 API | ✅ | 목표 버전까지 올리면 사라지는 API 를 쓰는 리소스·Helm 릴리스 |
| `node_pressure` | 노드 Pressure/Condition | ✅ | Disk/Memory/PID Pressure·NotReady |
| `coredns_health` | CoreDNS 상태 | ✅ | kube-dns Ready 비율 + 로그 에러율 |
| `stuck_terminating` | Stuck Terminating Pods | ✅ | Terminating N분 이상 지연 파드 |
| `oom_events` | OOM/Evicted 이벤트 | ✅ | 최근 N시간 OOMKilling/Evicted/SystemOOM |
| `external_to_pod` | 외부→내부 Pod 호출 | ✅ | 관리 backend 에서 노출 endpoint 도달성 |
| `pod_to_pod` | Pod-to-pod 연결성 | ✅ | 임시 busybox 파드로 nc TCP probe (**pods.create 필요**) |
| `node_health` | 노드 추가 검증(기본+네트워킹) | ✅ | Ready/Pressure/Taint/Allocatable + CNI/kube-proxy 데몬셋 |
| `node_inspector` | 노드 인스펙터 | ✅ | 노드 인스펙터 엔진을 SSH 없이(K8S API·에이전트 사실) 실행 |
| `kernel_param_drift` | OS 파라미터 변경 점검 | ❌ | `ClusterConfigSnapshot` 연속 스냅샷 sysctl 드리프트 |
| `minio_health` | MinIO 스토리지 health | ❌ | `/minio/health/cluster·live` 쿼럼/degraded |
| `isilon_nfs` | Isilon NFS (NAS) | ❌ | OneFS SSH 수집 + K8s NFS PV 매칭·쿼터 판정 |
| `custom_http` | 커스텀 HTTP/TCP 프로브 | ❌ | endpoints 프로브, 기대 status/본문 정규식/지연 임계 |
| `custom_kubectl` | 커스텀 kubectl 점검 | ❌ | 읽기전용 kubectl + lines/number/regex_count 파싱 |
| `custom_promql` | 커스텀 PromQL 점검 | ❌ | instant 쿼리 + max/min/sum/avg/count 집계 임계 |

처음 꺼진 점검은 주소·자격처럼 준비가 필요하거나 무거운 것이다. `custom_*` 3종은 기본 항목이 없고, 인스펙터에서 항목을 만들 때 판정기로 고른다.
기준값의 이름·기본값은 `registry.py` 선언이 원천이다.

## 3. SSH 스냅샷을 읽는 점검

### etcd 가 파드가 아니라 데몬(systemd)인 환경

kubeadm 이 아닌 구성에서는 etcd 가 master 노드의 **systemd 유닛**으로 뜨고 환경변수는
`/etc/etcd.env` 에 있다 — `kube-system` 에 etcd 파드가 없으므로 pod exec 경로가 통하지 않는다.
`etcd_defrag` 점검은 이 두 환경을 **파라미터로 선택**한다.

| `source` | 동작 |
|---|---|
| `auto` (기본) | etcd 파드를 먼저 찾고, 없으면 자동으로 스냅샷 경로로 폴백 |
| `pod` | 파드형 etcd 전용 (`kubectl exec … etcdctl endpoint status`) |
| `snapshot` | 데몬 etcd 전용 — 수집된 `etcdctl_config` 스냅샷만 사용 |

**스냅샷 경로 사용 절차** (데몬 etcd):

1. 클러스터 화면 ▸ **서비스 구성** 의 ETCD 에서 수집을 실행한다. master 노드에 SSH 로
   접속해 `/etc/etcd.env` 를 `source` 한 뒤 `etcdctl endpoint status -w json` 을 수집하고,
   `cluster_config_snapshots` 에 `etcdctl_config:{host}` 로 저장한다.
   - env 파일 경로가 다르면 수집 창의 `env_files` 목록에서 바꾼다.
   - **자격증명은 저장되지 않는다** — 요청 시에만 쓰이고 DB 에 남지 않는다.
2. 인스펙터의 etcd 항목은 이 스냅샷을 읽어 단편화율을 계산한다. 수집이 `snapshot_max_age_hours`
   (기본 24h)보다 오래되면 판정하지 않고 **수집 실패**로 남긴다 — 낡은 값으로 "정상"이라고
   말하지 않기 위해서다.
3. 알람(`alarm list`)은 스냅샷에 없다 — 파드 경로이거나 **etcdctl 콘솔(`/etcdctl`)** 에서
   확인한다. 그 콘솔도 `/etc/etcd.env` 를 기본 env 파일로 쓰고 경로를 바꿀 수 있다.

> 체커가 직접 SSH 하지 않는 이유: params 는 JSONB 라 화면·실행 기록에 그대로 노출된다.
> 자격증명을 거기 담지 않으려고 수집(자격증명 미저장 UI 흐름)과 판정(스냅샷 읽기)을 분리했다.

### K8s 인증서 만료(`cert_expiry`) — kube-apiserver 가 distroless 인 환경

`kubeadm certs check-expiration` 은 원래 `kubectl exec <apiserver-pod> -- kubeadm ...` 로
실행하려 했지만, **kube-apiserver 공식 이미지는 쉘/kubeadm 바이너리가 없는 distroless 이미지인
경우가 흔해** exec 자체가 실패한다(`OCI runtime exec failed: exec: "kubeadm": executable file
not found in $PATH`). `etcd_defrag` 와 동일한 이유로 이 점검도 **파라미터로 경로를 선택**한다.

| `source` | 동작 |
|---|---|
| `auto` (기본) | apiserver 파드 exec 를 먼저 시도하고, 파드가 없거나 exec 이 실패하면 자동으로 스냅샷 경로로 폴백 |
| `pod` | `kubectl exec … kubeadm certs check-expiration` 전용 — 대부분의 최신 클러스터에서 실패한다 |
| `snapshot` | SSH 로 호스트에서 직접 수집한 `kubeadm_certs` 스냅샷만 사용 |

**스냅샷 경로 사용 절차**:

1. 클러스터 화면 ▸ **서비스 구성** ▸ KUBE-APISERVER 의 **「인증서 만료」** 로 컨트롤 플레인
   노드에 SSH 접속해 `kubeadm certs check-expiration` 을 호스트에서 직접 실행하고,
   `cluster_config_snapshots` 에 `kubeadm_certs:{host}` 로 저장한다.
   - **자격증명은 저장되지 않는다** — 요청 시에만 쓰이고 DB 에 남지 않는다.
2. 인스펙터의 인증서 만료 항목은 이 스냅샷을 읽어 잔여일을 계산한다. 수집이
   `snapshot_max_age_hours`(기본 24h)보다 오래되면 판정하지 않고 **수집 실패**로 남긴다.
3. `auto` 모드는 pod exec 실패 사유(exit code + stderr)를 단계 기록에 남긴 뒤
   스냅샷으로 폴백한다 — "왜 실패했는지"가 결과에서 바로 보인다.

## 4. 주의

- **대상 클러스터를 바꾸지 않는다** — `pod_to_pod` 만 임시 Pod 를 만든다(`pods.create` 필요, 기본 namespace `devops`).
- 환경과 안 맞는데 화면에서 바꿀 수 없으면 구현 결함이다 — 값을 `param_fields` 로 노출하도록 체커를 고친다.
