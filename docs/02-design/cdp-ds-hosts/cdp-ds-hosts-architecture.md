# Cloudera Data Services 1.5.4 호스트 아키텍처 — 정리와 PEP 비교 검토

> 상태: **검토만**(원문 정리 2026-11-23, PEP 비교 2026-12-28). 코드 변경 없음. §1–§6 의 수치와 규칙은 Cloudera 1.5.4 원문(§9 출처)에서 옮겼다.
> 원문에서 확인하지 못한 항목은 **원문 미확인**으로 표시했다.

## 1. 개요

### 1-1. 목적

- Cloudera Data Services(이하 DS) on premises 1.5.4 설치 문서에서 **호스트(host)** 에 관한 요구사항을 한곳에 모은다.
  호스트 역할, 대수, 사양, OS, 스토리지, 네트워크, DNS 가 대상이다.
- 이 요구사항을 PEP 의 **K8S 인스펙터**와 **노드 에이전트**가 어디까지 점검하는지 비교하고, 빠진 검사를 정의한다.

### 1-2. 한 장 요약

| 구분 | 내용 |
|---|---|
| 구성 | **Base 클러스터**(Cloudera Manager + SDX/스토리지)가 먼저 있고, 그 CM 에서 **DS 컨테이너 클러스터**(ECS 또는 OpenShift)를 추가한다 |
| ECS 호스트 역할 | ECS Server(+Docker server) · ECS Agent(+Docker server). 단일 노드는 CDSW→CML 이전 용도로만 지원 |
| ECS HA | 설치 후에 켠다. Server 3대 이상(1대 장애 허용), 5대 이상(2대 장애 허용). 2대 구성은 전환 중에만 허용. 호스트 5대에서 검증, **6대 이상 권장** |
| Control Plane 최소 | 1노드(Non-HA) / 3노드(HA) · 16코어 · 32GB · 300GB (권장 32코어 · 64GB · 1TB, 노드당) |
| 공통 디스크 | `/var/lib` 300GiB 이상 여유, docker 디렉터리(기본 `/docker`) 300GiB 이상 여유, `/var/lib/longhorn` 심볼릭 링크 금지 |
| OS | ECS: RHEL 8.7–8.10 · 9.1–9.4, OEL(RHCK 커널만) 8.7–8.9 · 9.1–9.3. RHEL 7.x 는 1.5.4 부터 미지원 |
| 네트워크 | 이더넷 인터페이스 1개(멀티호밍 미지원), 와일드카드 DNS `*.apps.<도메인>`, 정·역방향 DNS, NTP 동기, docker 기본 대역 `172.17.0.0/16` 충돌 금지 |
| PEP 반영 | 새 화면 없이 K8S 인스펙터에 CDP 검사 21개를 추가한다(§8). 첫 ECS 설치 전 점검은 별도 과제 |

---

## 2. 호스트 아키텍처

### 2-1. 전체 구성

```mermaid
flowchart TB
  subgraph BASE["Cloudera Base 클러스터 (먼저 구성)"]
    CM["Cloudera Manager 7.11.3 CHF 11<br/>TLS · JKS 트러스트스토어 · LDAP · Kerberos"]
    SDX["SDX / 스토리지 서비스<br/>HDFS · Ozone · HMS · Ranger · Atlas<br/>ZooKeeper · HBase · YARN · Kafka · Solr · Hive on Tez"]
  end

  subgraph ECS["DS 컨테이너 클러스터 — ECS (RKE2 기반)"]
    S1["ECS Server 1 + Docker server"]
    S2["ECS Server 2 + Docker server (HA)"]
    S3["ECS Server 3 + Docker server (HA)"]
    A1["ECS Agent 1..N + Docker server"]
    GPU["GPU 호스트 (Agent)<br/>NVIDIA 드라이버 · nvidia-container-toolkit"]
  end

  LB["HAProxy / 상용 LB (HA 시)<br/>*.apps.&lt;도메인&gt; → LB IP"]
  REG["Docker 저장소<br/>Embedded · Cloudera · Custom(TLS)"]

  CM -- "Data Services ▸ Add Cluster<br/>호스트 지정 · 역할 할당 · 파셀 배포" --> ECS
  SDX <-- "1GB/s 이상 · Kerberos(정·역방향 DNS)" --> ECS
  LB --> S1 & S2 & S3
  REG --> ECS
```

- DS 는 Base 클러스터 없이 설치할 수 없다. "Base 클러스터를 먼저 구성한 뒤 컨테이너 클러스터를 설치한다"가 원문 규칙이다.
- ECS 는 별도 호스트로 구성하거나 **Base 노드를 DS 용도로 전환**(Repurposing)할 수 있다. 전환 절차는 원문 별도 문서다.
- OpenShift 배포는 ECS 대신 **전용 OCP 클러스터**(단일 테넌트, 타사 앱 공존 금지)를 쓴다. 호스트 역할이 다르다(§3-3).

### 2-2. ECS 호스트 역할

| 역할 | 구성 요소 | 대수 | 비고 |
|---|---|---|---|
| ECS Server | RKE2 server, etcd, Docker server | 1(기본) → 3 이상(HA) | 2대는 3대로 가는 전환 중에만 허용. 1대 장애 허용 = 3대 이상, 2대 장애 허용 = 5대 이상 |
| ECS Agent | RKE2 agent, Docker server | 1 이상(필수) | 한 번에 추가하는 Agent 는 50대 미만. 50대가 넘는 클러스터는 50대 미만으로 설치한 뒤 늘린다 |
| GPU 호스트 | Agent + NVIDIA 스택 | 선택 | `nvidia-smi` 정상, nvidia-container-toolkit 설치. OS 는 RHEL 만(8.7–8.10, 9.1–9.4) |
| Load Balancer | HAProxy(keepalived) 또는 상용 LB | HA 시 1(+이중화) | TCP 모드 · 라운드 로빈 · HTTPS 패스스루 |
| 단일 노드 | Docker + ECS Server 만 | 1 | CDSW → Cloudera AI 이전 전용 |

- 역할 할당은 CM 의 **Assign Roles** 단계에서 정한다. 원문은 특별한 사유가 없으면 기본 할당을 바꾸지 말라고 권한다.
- Longhorn 복제 수는 기본 2이고 **설치할 때만** 정할 수 있다. 3 이상은 성능 저하 가능성이 있다.
- `kubectl delete node` 를 실행하면 호스트가 영구 제거되고 데이터가 사라진다. 재투입하려면 호스트를 재포맷해야 한다.

### 2-3. HA DNS 레코드 구성 (원문 예시)

| 호스트명 | 서브도메인 | 역할 | 정방향 | 역방향 PTR |
|---|---|---|---|---|
| `*` | `apps.ecs.example.com` (`apps` 필수, `ecs` 는 임의) | 가상 앱 도메인 와일드카드 | A 와일드카드 → LB IP(또는 VIP) | N |
| apps 별칭 | `apps.ecs.example.com` | 가상 앱 도메인 별칭 | CNAME → LB A 레코드(또는 LB IP A 레코드) | N/A |
| LB | LB 도메인 | HA 로드밸런서 | 벤더별 | — |
| `ecs-master1..3` | `example.com` | ECS Server + Docker server | A → 각 IP | Y |
| `ecs-agentN` | `example.com` | ECS Agent + Docker server | A → 각 IP | Y |

- 모든 Base · ECS 호스트에서 정·역방향 조회가 돼야 한다. `/etc/hosts` 항목은 쓰지 않는다.
- 와일드카드 레코드가 준비되기 전에는 HA 설정을 진행할 수 없다.

---

## 3. 호스트별 사양

### 3-1. ECS — Control Plane (HA / Non-HA)

| 항목 | 최소 | 권장(노드당) |
|---|---|---|
| 노드 수 | 1 (Non-HA) | 3 (HA) |
| CPU | 16코어 | 32코어 |
| 메모리 | 32GB | 64GB |
| 스토리지 | 300GB | 1TB |
| 네트워크 | 모든 노드 · Base 클러스터까지 1GB/s | 1GB/s |

전체 소요량은 **Control Plane 사양 + 사용할 데이터 서비스별 추가 사양**의 합이다. 원문은 사이징 스프레드시트로
호스트 수와 사양을 모델링하라고 안내한다.

### 3-2. 데이터 서비스별 추가 사양 (ECS · Standard resource mode)

| 서비스 | 노드 수 | CPU | 메모리 | 스토리지 | 네트워크 |
|---|---|---|---|---|---|
| Data Warehouse (CDW) | 최소 4 / 권장 10 | 워커당 16코어(SMT 시 8코어·16스레드) / 32코어 이상 | 워커당 128GB / 384GB | 워커마다 로컬 SCSI(FAST 캐시) 1.2TB SATA·SSD / 1.2TB NVMe·SSD. ECS 는 Local Path Provisioner | 1GB/s / 10GB/s |
| Data Engineering (CDE) | 최소 2 / 권장 4 (원문 권장: 마스터 1 + 워커 2) | 워크스페이스 16코어 + 워크로드 8코어 / + 32코어 | 워크스페이스 64GB + 워크로드 32GB / + 64GB | 블록 200GB + NFS 500GB | 1GB/s / 10GB/s |
| Cloudera AI (CML) | 최소 1 / 워크벤치당 1 + 워크로드분 | 워크벤치당 32코어 / 48코어 (+ 워크로드) | 128GB / 워크벤치당 256GB (+ 워크로드) | SSD 기반 Longhorn 블록 누적 2600GB 권장. 운영은 외부 NFS 1000GB 이상 권장 | 1GB/s |

- **CDW 증설 단위**: 메모리 128GB, 로컬 SSD/NVMe 600GB 단위로 늘린다. 단위를 넘는 몫은 executor 파드가 쓰지 못한다.
  예) 노드당 executor 3개 = 메모리 384GB + 로컬 디스크 약 1.8TB.
- **CML 스토리지 총량**(노드당이 아님, DRS 없음): 외부 NFS 1300Gi / 내부 NFS 3300Gi(워크벤치당).
  DRS 백업 1회를 포함하면 2600Gi / 6600Gi.
- **CML 워크로드 추가분**: 동시 워크로드당 1코어 · 2GB(최소), 2–16코어 · 4–64GB(권장).
- **CDE 서비스 고정 소요**: 7 vCPU · 15GB · 110GB 블록/NFS PV. **가상 클러스터당**(Spark 3): 5.35 vCPU · 15.6GB · 400GB.
  Spark 2 는 0.5 vCPU · 4.5GB · 100GB 를 더한다.
- **CDE GPU**: Spark RAPIDS 검증 GPU 는 P100 · V100 · T4 · A2/A10/A30/A100 이다.

### 3-3. OpenShift 배포의 호스트 역할

| 역할 | CPU | 메모리 | 스토리지(SSD 만) | 대수 |
|---|---|---|---|---|
| Master | 4코어 | 16GB | 120GB | 3 이상 |
| CSAH (Cluster System Admin Host) | 4코어 | 64GB | 200GB | 1 |
| Bootstrap | 4코어 | 16GB | 120GB | 1 (설치 후 워커로 전환 가능) |
| Worker | 워크로드에 따름 | — | — | 최소 10 / 권장 20 (기본 설치 가이드) |

OCP 워커 가이드라인: CPU 16 / 32 이상, 메모리 128GB / 384GB, 스토리지 2TB SATA / 4TB SSD·NVMe,
Base 노드마다 전용 대역폭 1Gbps / 10Gbps(최소 / 권장).

### 3-4. 데이터 서비스별 스토리지 유형 (OpenShift 문서 기준)

| 서비스 | 유형 | 용량 | 용도 |
|---|---|---|---|
| Control Plane | 블록 | 외부 DB 118GB / 내장 DB 318GB (SSD) | Fluentd · Prometheus · Vault · 내장 DB |
| CDE | 블록(RWO) | 서비스당 110GB | 서비스 · 가상 클러스터 DB |
| CDE | 파일/NFS(RWX) | 가상 클러스터당 400GB | 아티팩트 · Airflow DAG · 로그 |
| CDW | 로컬 | executor 당 LITE 100GB / FULL 600GB | 캐시 |
| CML | 블록 | 노드당 600GB(최소) / 4.5TB(권장) | 워크벤치 정보 |
| CML | 외부 NFS 또는 블록 | 워크벤치당 1TB | 사용자 프로젝트 파일 |
| MonitoringApp | 블록 | 30GB + 환경 수 × 100GB | Prometheus 지표 |
| Data Catalog | CP DB | +100GB | 프로파일링 메타데이터 |

ECS 에서도 같은 용량을 Longhorn(블록) · Local Path(로컬) · 내장/외부 NFS 로 받는다.
유형별 ECS 매핑 표는 **원문 미확인**이다(위 표는 OpenShift 문서다).

---

## 4. OS · 소프트웨어 요구사항 (ECS 호스트)

| 항목 | 요구사항 |
|---|---|
| OS | RHEL 8.7 · 8.8 · 8.9 · 8.10 · 9.1 · 9.2 · 9.3 · 9.4 / OEL(RHCK 커널만) 8.7 · 8.8 · 8.9 · 9.1 · 9.2 · 9.3 |
| RHEL 7.x | 1.5.4 부터 미지원(먼저 업그레이드) |
| Cloudera Manager | 7.11.3 CHF 11 동봉. 이전 CM 은 먼저 업그레이드 |
| Python | 3.8 필수(없으면 CM 에이전트가 기동하지 않음) |
| Java | 모든 ECS 호스트에 설치되고 버전이 같아야 함(VersionInspection) |
| nfs-utils | Cloudera AI 를 쓰면 모든 ECS 노드에 필요(longhorn-nfs 마운트) |
| GPU | NVIDIA 드라이버 + nvidia-container-toolkit, `nvidia-smi` 정상 |
| iptables | 명령이 있으면 규칙이 비어 있어야 함. 없으면 설치 중 자동 설치. HA 로 추가하는 마스터에는 직접 설치 |
| RHEL 8/9 | `nm-cloud-setup.service` · `.timer` 비활성화 후 재부팅 |
| 이미지 서버 | podman 서비스 사용 금지 |
| 인증 | Kerberos(AD · FreeIPA), CM TLS(AutoTLS), JKS 트러스트스토어(PKCS12 아님), LDAP(AD · OpenLDAP) |
| ACL | `/var/lib/rancher` `/etc/rancher` `/var/log/rancher` `/var/lib/kubelet` `/etc/kubernetes` `/var/lib/etcd` `/var/log/pods` `/var/run/secrets/kubernetes.io` 의 ACL 변경 금지 |

### 4-1. 설치 마법사의 호스트 사전 점검 (CM Check Prerequisites)

| 점검 | 내용 |
|---|---|
| StorageInspection | `/var/lib` 와 docker 데이터 디렉터리 각각 300GiB 이상. `/var/lib/longhorn` 또는 상위 경로가 심볼릭 링크면 실패 |
| CPUInspection | 가상 코어 16개 이상 |
| PortsInspection | 443 · 80 사용 가능 |
| EcsHostDnsInspection | `/etc/resolv.conf` nameserver 3개 미만, CM · CDP 콘솔 연결, `vault.localhost.localdomain` 조회. `/etc/nsswitch.conf` hosts 에 `myhostname` |
| VersionInspection | Java 설치 · 버전 일치 |
| IPTablesInspection | iptables 규칙 비어 있음 |
| EcsCleanUpHostInspection | `/var/lib/rancher` · docker 데이터 디렉터리가 비어 있음 |

이어서 **Inspect Hosts / Inspect Network Performance** 로 더 넓은 호스트 · 네트워크 검사를 한다.

---

## 5. 네트워크 · 포트 · DNS

### 5-1. 포트

| 대상 | 프로토콜 | 포트 |
|---|---|---|
| Docker 저장소 · Agent (저장소 방식과 무관) | TCP | 7180–7192, 19001, 5000(Cloudera AI), 9000 |
| ECS Server 인바운드 (RKE2) | TCP | 9345, 6443, 10250, 2379, 2380, 2381, 30000–32767 |
| ECS Server 인바운드 (RKE2) | UDP | 8472 |
| ECS Agent 인바운드 (RKE2) | UDP | 4789 |
| 모든 ECS 호스트 | TCP | 80, 443 (PortsInspection) |

### 5-2. 네트워크 · DNS 규칙

- 이더넷 인터페이스는 1개만 쓴다. 멀티호밍은 지원하지 않는다.
- Base ↔ ECS 호스트 간 정·역방향 DNS 가 필요하다(Kerberos TGT 발급용).
- 앱 도메인 와일드카드 `*.apps.<도메인>` A 레코드가 필요하다. 기본값은 CM 이 클러스터 호스트 하나를 가리키므로, 설치 중 확인하고 필요하면 바꾼다.
- Base 와 ECS 의 NTP 시각이 일치해야 한다. 인터넷이 없는 환경에서 특히 중요하다.
- docker 기본 서브넷 `172.17.0.0/16` 을 다른 서비스가 쓰면 안 된다(필요하면 다른 대역 지정).
- Cluster IP Range(`cluster-cidr`) · Service IP Range(`service-cidr`) 는 **배포 후 바꿀 수 없다**. 잘못 정하면 클러스터를 해체하고 다시 배포해야 한다.
- 스파인-리프 오버서브스크립션은 4:1 이하를 권장한다.

### 5-3. Docker 저장소

| 방식 | 특징 |
|---|---|
| Embedded | 설치 중 Docker 데몬이 저장소 역할. 단일 장애점이고 다른 노드로 옮기려면 Cloudera 전문 서비스가 필요. 복사 1–2시간 |
| Cloudera | 인터넷 연결 필요. 가장 빠르며 PoC · 비운영용 |
| Custom | 직접 운영하는 저장소. **TLS 필수**, 복사 4–5시간. 비밀번호에 `$` 금지 |

---

## 6. 스토리지 경로 규칙 (ECS)

| 경로 | 규칙 |
|---|---|
| `/var/lib` | 설치 시점 여유 300GiB 이상 |
| docker 데이터 디렉터리 | 기본 `/docker`, 다른 경로 지정 가능(예: `/ecs/docker`). 여유 300GiB 이상, 설치 전에 미리 만든다 |
| `/var/lib/longhorn` | 자신과 상위 경로 모두 심볼릭 링크 금지 |
| Local Path Storage Directory | HDD · SSD 가 섞여 있으면 최적 디스크(SSD/NVMe) 경로를 지정 |
| `/var/lib/rancher` | 설치 전 비어 있어야 함 |
| 인그레스 인증서 | PEM 인증서 · 비암호화 키, 앞뒤 설명 텍스트 금지, `cloudera-scm` 이 읽을 수 있어야 함 |

---

## 7. 정보 아키텍처

**새 테이블을 만들지 않는다**(2026-12-28). 처음 설계한 `CDP_*` 4개 엔터티는 `main` 에 이미 있는 것으로 대신한다.

| 처음 설계 | 지금 쓰는 것 |
|---|---|
| 배포(Base ↔ DS 클러스터) | `clusters` 등록. 두 클러스터의 짝을 담는 필드는 없다(필요해지면 클러스터 사용자 필드) |
| 호스트별 역할 | K8S 역할 라벨과 검사마다의 대상 노드 패턴(`node_glob`) |
| 요구사항 프로필 | 검사 정의 행 `node_inspect_checks` — 공통값 + 클러스터별 재정의 |
| 판정 결과 | `node_inspect_runs` — 실행 1회 1행, 수집한 사실과 그때의 정의를 함께 보관 |

---

## 8. PEP 비교 검토 — K8S 인스펙터 · 노드 에이전트

> 2026-12-28, `main` v2.42.2 기준. 2026-11 에 쓴 설계(새 화면 `/cdp-hosts`, 점검 매트릭스 deep check 6종, 목업)를 **대체한다**.
> 그 뒤 Cloudera Host Inspector · Ambari Host Checks 를 본뜬 점검이 K8S 인스펙터에 구현됐기 때문이다.
> 두 제품의 분석은 [`host-inspector` 스킬](../../../.claude/skills/host-inspector/SKILL.md)에 있다.

### 8-1. 결론

- **새 화면 · 테이블 · 에이전트 변경은 필요 없다.** 빠진 것은 CDP 전용 기준값이고, 검사 정의를 화면에서 추가하면 된다.
- **설치 전 점검 = 노드 보기**, **운영 중 재점검 = 인스펙터 그룹의 정기 실행**, **용량 추세 = 노드 에이전트 메트릭**으로 나눈다.
- 남는 문제는 **첫 ECS 설치 전**이다. 지금 마법사는 PEP 에 등록된 클러스터가 있어야 열린다(§8-5).

### 8-2. 점검 수단 비교

| | 노드 보기 (옛 노드 인스펙터) | 인스펙터 항목 · 그룹 | 노드 에이전트 2.3.1 |
|---|---|---|---|
| 대상 | 등록된 노드 + 「노드 추가 전」 새 호스트 | 등록된 노드 | 에이전트 파드가 뜬 노드 |
| 읽는 방법 | K8S API · 에이전트 보고 · SSH 묶음 1회 | Bash · Ansible · Python · K8S API | `/proc` · `/sys` · sysctl · `stat -f` · `getent hosts` 등 정해진 읽기만. 셸 없음 |
| 실행 | 화면에서 실행. 정기 실행은 SSH 없이 되는 검사만 | 화면 · 정기 실행(SSH 접속 정보 암호화 저장) | 상시 보고 |
| 판정 | 실패 · 경고 · 수집 실패 · 통과 · 해당 없음 | 실패 · 경고 · 수집 실패 · 통과 | 연속 N회 기준을 넘으면 문제 기록 · 알림 |
| 역할별 기준 | 검사마다 대상 노드 패턴 | 항목마다 대상 노드 패턴 | 메트릭마다 기준 하나(클러스터별 재정의) |
| 코드 | `backend/app/services/node_inspector/` | `backend/app/services/inspector/` | `agent-rs/` · `backend/app/services/node_metrics/` |

### 8-3. 요구사항별 판정

| 요구사항 | 지금 있는 것 | 맡을 곳 |
|---|---|---|
| CPU 16코어, Cloudera AI 32코어 (§3) | `hw.cpu` — 기준 4, 역할 구분 없음 | 노드 보기에 추가 |
| 메모리 32GB, CDW · Cloudera AI 128GB (§3) | `hw.mem` — 기준 8GiB | 노드 보기에 추가 |
| `/var/lib` · docker 경로 여유 300GiB (§6) | 여유 비율 `disk.free`, 사용률 `os.disk_varlib` — 절대량 없음 | 설치 전은 노드 보기. 운영 중 추세는 에이전트 `capacity_free`(`/` · `/var/lib/kubelet`) |
| Longhorn 경로 심볼릭 링크 금지 (§6) | 없음 | 노드 보기에 추가 |
| 허용 OS (§4) | `os.release_consistent` — 노드끼리 같은지만 | 노드 보기에 추가 |
| Python 3.8 · Java · nfs-utils (§4) | 없음 | 노드 보기에 추가. Java 버전이 같은지는 따로 비교 |
| iptables 규칙 비움 (§4-1) | `pkg.required` — 명령이 있는지만 | 노드 보기에 추가(설치 전만) |
| `nm-cloud-setup` 끔 (§4) | 없음 | 노드 보기에 추가 |
| 정 · 역방향 DNS, 다른 노드 이름 해석 (§5-2) | **있음** — `name.self_fqdn` · `name.reverse` · `name.peer_resolve` | 그대로 |
| nameserver 3개 미만 · `myhostname` · 와일드카드 DNS | 없음 | 노드 보기에 추가 |
| NTP 동기 (§5-2) | **있음** — `time.sync_service` · `time.offset`(500ms), 에이전트 `clock_offset` | 그대로 |
| 80 · 443 비어 있음 (§5-1) | 없음. 마법사는 SSH 포트 응답만 본다 | 노드 보기에 추가(설치 전만) |
| 노드 사이 포트 개방 (§5-1) | 없음 | 별도 과제 — 양쪽에서 열고 접속해 봐야 해서 조회 명령 하나로 판정할 수 없다 |
| `172.17.0.0/16` 충돌 (§5-2) | 없음 | 노드 보기에 추가 |
| 네트워크 인터페이스 1개 (§5-2) | 전용 점검 없음. NIC 상태 화면에서 눈으로 확인 | 본딩 · 관리용 NIC 를 어떻게 셀지 먼저 정해야 한다 |
| GPU 드라이버 · toolkit (§4) | 없음 | 노드 보기에 추가(GPU 노드만) |
| 이전 설치 흔적 (§4-1) | `residue.prejoin` — kubeadm 경로만 | 노드 보기에 추가. 아래 주의 참고 |

> `residue.prejoin` 의 경로 목록에 docker 경로를 넣으면 안 된다. 이 검사는 경로가 **있기만 해도** 실패로 보는데,
> Cloudera 는 docker 경로를 설치 전에 **미리 만들라고** 한다. 그래서 "비어 있는가"를 보는 `cdp.leftover` 를 따로 둔다.

### 8-4. 추가할 검사 정의 (21개)

K8S 인스펙터 ▸ 노드 ▸ 검사 관리에서 추가한다. SSH 명령은 관리자만 정할 수 있다. 범위는 모두 노드 단독이다.
CDP 클러스터에만 필요하므로 「이 클러스터」로 저장한다.

| 검사 id | 확인 | 해석 | 판정 | 심각도 | 대상 노드 | 모드 | 근거 |
|---|---|---|---|---|---|---|---|
| `cdp.cpu_cores` | CPU 코어(가상) | `first_line` | ≥ 16 | 실패 | 모든 노드 | 정기 · 추가 전 | §3-1 · CPUInspection |
| `cdp.cpu_cores_cml` | CPU 코어 — Cloudera AI | `first_line` | ≥ 32 | 실패 | Cloudera AI 노드 | 정기 · 추가 전 | §3-2 |
| `cdp.mem_gib` | 메모리(GiB) — Control Plane | `first_line` | ≥ 30 | 실패 | ECS Server | 정기 · 추가 전 | §3-1 (32GB) |
| `cdp.mem_gib_worker` | 메모리(GiB) — CDW · Cloudera AI | `first_line` | ≥ 120 | 실패 | CDW · Cloudera AI 노드 | 정기 · 추가 전 | §3-2 (128GB) |
| `cdp.varlib_free` | /var/lib 여유(GiB) | `first_line` | ≥ 300 | 실패 | 모든 노드 | 추가 전 | §6 · StorageInspection |
| `cdp.docker_free` | docker 경로 여유(GiB) | `first_line` | ≥ 300 | 실패 | 모든 노드 | 추가 전 | §6 · StorageInspection |
| `cdp.longhorn_link` | Longhorn 경로에 심볼릭 링크 없음 | `words` | 비어 있음 | 실패 | 모든 노드 | 정기 · 추가 전 | §6 · StorageInspection |
| `cdp.leftover` | rancher · docker 경로가 비어 있음 | `words` | 비어 있음 | 실패 | 모든 노드 | 추가 전 | §4-1 · EcsCleanUpHostInspection |
| `cdp.os_release` | 허용 OS | `first_line` | 아래 정규식 | 실패 | 모든 노드 | 정기 · 추가 전 | §4 |
| `cdp.python38` | Python 3.8 설치 | `first_line` | 값 있음 | 실패 | 모든 노드 | 정기 · 추가 전 | §4 |
| `cdp.java` | Java 설치 | `first_line` | 값 있음 | 실패 | 모든 노드 | 정기 · 추가 전 | §4-1 · VersionInspection |
| `cdp.nfs_utils` | nfs-utils 설치 | `first_line` | = nfs-utils | 실패 | 모든 노드(Cloudera AI 사용 시) | 정기 · 추가 전 | §4 |
| `cdp.iptables_clear` | iptables 규칙 없음 | `first_line` | = 0 | 실패 | 모든 노드 | 추가 전 | §4-1 · IPTablesInspection |
| `cdp.nm_cloud_setup` | nm-cloud-setup 꺼짐 | `first_line` | = 0 | 실패 | 모든 노드 | 정기 · 추가 전 | §4 |
| `cdp.nameservers` | nameserver 3개 미만 | `first_line` | ≤ 2 | 실패 | 모든 노드 | 정기 · 추가 전 | §4-1 · EcsHostDnsInspection |
| `cdp.myhostname` | nsswitch hosts 에 myhostname | `first_line` | = yes | 실패 | 모든 노드 | 정기 · 추가 전 | §4-1 · EcsHostDnsInspection |
| `cdp.wildcard_dns` | 앱 도메인 와일드카드 해석 | `first_line` | 값 있음 | 실패 | 모든 노드 | 정기 · 추가 전 | §5-2 |
| `cdp.ports_free` | 80 · 443 비어 있음 | `words` | 비어 있음 | 실패 | 모든 노드 | 추가 전 | §5-1 · PortsInspection |
| `cdp.docker_subnet` | 172.17.0.0/16 미사용 | `words` | 비어 있음 | 경고 | 모든 노드 | 정기 · 추가 전 | §5-2 |
| `cdp.gpu_driver` | GPU 드라이버 동작 | `first_line` | ≥ 1 | 실패 | GPU 노드 | 정기 · 추가 전 | §4 |
| `cdp.gpu_toolkit` | nvidia-container-toolkit 설치 | `first_line` | 값 있음 | 실패 | GPU 노드 | 정기 · 추가 전 | §4 |

- 대상 노드는 이름 패턴이다. 현장 이름 규칙에 맞춰 넣는다(예: `ecs-gpu-*`). 역할이 다르면 검사를 나눈다.
- 메모리 기준 30 · 120 은 **PEP 제안값**이다. `MemTotal` 은 커널 예약분을 뺀 값이라 32GB 장비도 32 보다 작게 나온다.
- `cdp.docker_free` · `cdp.leftover` 의 `/docker` 는 실제 docker 경로로, `cdp.wildcard_dns` 의 도메인은 실제 앱 도메인으로 바꾼다.
- `cdp.docker_subnet` 은 `172.17.0.0/16` 안의 경로만 찾는다. `172.16.0.0/12` 처럼 더 넓은 경로는 잡지 못한다.

조회 명령:

```bash
# cdp.cpu_cores
nproc
# cdp.cpu_cores_cml
nproc
# cdp.mem_gib
awk '/^MemTotal/ {printf "%d\n", $2/1048576}' /proc/meminfo
# cdp.mem_gib_worker
awk '/^MemTotal/ {printf "%d\n", $2/1048576}' /proc/meminfo
# cdp.varlib_free
df -Pk /var/lib | awk 'NR==2 {printf "%d\n", $4/1048576}'
# cdp.docker_free
df -Pk /docker 2>/dev/null | awk 'NR==2 {printf "%d\n", $4/1048576}'
# cdp.longhorn_link
p=/var/lib/longhorn; while [ "$p" != / ]; do [ -L "$p" ] && echo "$p"; p=$(dirname "$p"); done
# cdp.leftover
find /var/lib/rancher /docker -mindepth 1 -maxdepth 1 2>/dev/null | head -5
# cdp.os_release
(. /etc/os-release; k=; [ "$ID" = ol ] && case "$(uname -r)" in *uek*) k=' uek';; *) k=' rhck';; esac; echo "$ID $VERSION_ID$k")
# cdp.python38
command -v python3.8
# cdp.java
command -v java
# cdp.nfs_utils
rpm -q --qf '%{NAME}\n' nfs-utils
# cdp.iptables_clear
if ! command -v iptables >/dev/null 2>&1; then echo 0; elif r=$(iptables -S 2>&1); then printf '%s\n' "$r" | grep -vcE '^-P (INPUT|FORWARD|OUTPUT) ACCEPT$'; else echo "읽지 못함: $r"; fi
# cdp.nm_cloud_setup
systemctl is-enabled nm-cloud-setup.service nm-cloud-setup.timer 2>/dev/null | grep -c '^enabled'
# cdp.nameservers
grep -c '^nameserver' /etc/resolv.conf
# cdp.myhostname
awk '/^hosts:/ {print (/myhostname/ ? "yes" : "no")}' /etc/nsswitch.conf
# cdp.wildcard_dns
getent hosts pep-check.apps.ecs.example.com | awk 'NR==1 {print $1}'
# cdp.ports_free
r=$(ss -Hltn '( sport = :80 or sport = :443 )' 2>&1) || r="ss-실패"; printf '%s\n' "$r" | awk 'NF == 1 {print $1} NF != 0 && NF != 1 {print $4}'
# cdp.docker_subnet
ip -4 route show root 172.17.0.0/16 | grep -v ' docker0 ' | awk '{print $1}'
# cdp.gpu_driver
nvidia-smi -L 2>/dev/null | grep -c '^GPU '
# cdp.gpu_toolkit
command -v nvidia-ctk
```

`cdp.os_release` 기준값(RHEL 8.7–8.10 · 9.1–9.4, OEL 은 RHCK 커널만 8.7–8.9 · 9.1–9.3):

```text
^(rhel (8\.([789]|10)|9\.[1-4])|ol (8\.[789]|9\.[123]) rhck)$
```

**검증한 것**: 21개 모두 `main` 의 저장 검증(`checks.validate`)과 조회 전용 검사(`script.validate_command`)를 통과했다.
실제 묶음 스크립트로 Ubuntu 컨테이너에서 실행해 출력 해석과 판정까지 확인했다.
**검증하지 못한 것**: RHEL · OEL · GPU 노드와 실제 SSH 접속, 화면에서의 저장.

운영 중에도 어긋날 수 있는 항목(OS · `nm-cloud-setup` · nameserver · 와일드카드 DNS · GPU)은 같은 명령을
인스펙터 항목으로도 만들어 「CDP」 그룹의 정기 실행에 넣는다. 노드 보기의 SSH 검사는 정기 실행에서 돌지 않기 때문이다.

### 8-5. 한계와 결정할 것

| 항목 | 내용 | 제안 |
|---|---|---|
| 첫 ECS 설치 전 점검 | 마법사가 등록된 클러스터를 요구한다. 설치 전에는 고를 DS 클러스터가 없다 | 클러스터 없이 여는 방식을 별도 설계. 그 전까지는 CM 의 Check Prerequisites(§4-1)를 쓴다 |
| 에이전트 확장 | OS 버전 · 패키지 · 심볼릭 링크 · GPU 를 읽지 못한다. 셸이 없고 정해진 경로만 마운트하는 보안 설계다 | 넓히지 않는다. SSH 검사로 충분하다 |
| docker 경로 추세 | 에이전트에 연결된 경로가 아니라서 용량을 읽지 못한다 | 필요하면 매니페스트에 읽기 전용 마운트를 추가 |
| RKE2 경로 | ECS 는 RKE2 기반이다. `os.ulimit_nofile`(systemd `containerd`)과 에이전트의 `/etc/containerd` 감시가 맞게 도는지 모른다 | 실제 ECS 노드에서 확인한 뒤 끄거나 재정의 |
| 겹치는 점검 | 열린 파일 한도가 노드 보기 1048576, 인스펙터 항목 `os.nofile` 65536 으로 다르다(재는 대상도 containerd 와 로그인 셸로 다르다) | CDP 와 별개 과제 — 이름에 대상을 드러낸다 |

### 8-6. 처음 설계에서 버린 것과 남긴 것

| 처음 설계 | 판단 |
|---|---|
| 새 화면 `/cdp-hosts` · 요구사항 프로필 | 버림 — 검사 관리의 클러스터별 재정의가 같은 일을 한다 |
| 점검 매트릭스 deep check 6종 | 버림 — 그 엔진이 v2.28.0 에서 삭제됐다 |
| 실시간 실행 로그 패널 | 버림 — 실행 버튼에 로그 화면을 붙이지 않는다(D-261) |
| 목업 HTML | 버림 — `docs/02-design` 목업을 2026-12-19 에 정리했다 |
| 문제별 · 노드별 보기, 텍스트 보고서, 수집 실패 분리 | 이미 구현됨 |
| 실패한 노드만 다시 실행 | 개선 후보 — 지금은 대상 노드 패턴을 직접 넣는다 |
| 노드별 표의 수집 시각, 노드 상세 | 개선 후보 — 지금은 출처만 보인다 |

---

## 9. 출처 (Cloudera 1.5.4, 2026-11-23 확인)

| 내용 | URL |
|---|---|
| 1.5.4 문서 루트 | https://docs.cloudera.com/cdp-private-cloud-data-services/1.5.4/ |
| ECS 요구사항 목차 | https://docs.cloudera.com/cdp-private-cloud-data-services/1.5.4/installation-ecs/topics/cdppvc-requirements-ecs.html |
| 하드웨어 요구사항(합산 규칙) | https://docs.cloudera.com/cdp-private-cloud-data-services/1.5.4/installation-ecs/topics/cdppvc-installation-ecs-hardware-requirements.html |
| Control Plane HA / Non-HA | https://docs.cloudera.com/cdp-private-cloud-data-services/1.5.4/installation-ecs/topics/cdppvc-installation-standalone-hanha-requirements.html |
| CDW 추가 사양 | https://docs.cloudera.com/cdp-private-cloud-data-services/1.5.4/installation-ecs/topics/cdppvc-installation-standalone-cdw-requirements.html |
| CDE 추가 사양 | https://docs.cloudera.com/cdp-private-cloud-data-services/1.5.4/installation-ecs/topics/cdppvc-installation-standalone-cde-requirements.html |
| Cloudera AI 추가 사양 | https://docs.cloudera.com/cdp-private-cloud-data-services/1.5.4/installation-ecs/topics/cdppvc-installation-standalone-cml-requirements.html |
| DS 소프트웨어 요구사항 | https://docs.cloudera.com/cdp-private-cloud-data-services/1.5.4/installation-ecs/topics/cdppvc-installation-ecs-software-requirements.html |
| Base 소프트웨어 요구사항 | https://docs.cloudera.com/cdp-private-cloud-data-services/1.5.4/installation-ecs/topics/cdppvc-installation-base-software-requirements.html |
| ECS 지원 매트릭스 | https://docs.cloudera.com/cdp-private-cloud-data-services/1.5.4/installation-ecs/topics/cdppvc-installation-software-support-matrix-base-and-ds-ecs.html |
| Base 체크리스트 | https://docs.cloudera.com/cdp-private-cloud-data-services/1.5.4/installation-ecs/topics/cdppvc-installation-pvcbase-checklist.html |
| DS 체크리스트(네트워크 · DNS · NTP) | https://docs.cloudera.com/cdp-private-cloud-data-services/1.5.4/installation-ecs/topics/cdppvc-installation-ds-checklist.html |
| Docker 저장소 | https://docs.cloudera.com/cdp-private-cloud-data-services/1.5.4/installation-ecs/topics/cdppvc-installation-docker-access.html |
| ECS 설치 절차(포트 · 사전 점검 · 경로) | https://docs.cloudera.com/cdp-private-cloud-data-services/1.5.4/installation-ecs/topics/cdppvc-installation-ecs-steps.html |
| ECS Server HA 시나리오 | https://docs.cloudera.com/cdp-private-cloud-data-services/1.5.4/installation-ecs/topics/cdppvc-install-ecsha.html |
| HA 준비(DNS 표 · 호스트 수) | https://docs.cloudera.com/cdp-private-cloud-data-services/1.5.4/installation-ecs/topics/cdppvc-install-ecsha-2.html |
| OpenShift 노드 역할 | https://docs.cloudera.com/cdp-private-cloud-data-services/1.5.4/installation/topics/cdppvc-installation-openshift-requirements.html |
| OpenShift 워커 가이드라인 | https://docs.cloudera.com/cdp-private-cloud-data-services/1.5.4/installation/topics/cdppvc-installation-deployment-hardware-considerations.html |
| 서비스별 스토리지 유형 | https://docs.cloudera.com/cdp-private-cloud-data-services/1.5.4/installation/topics/cdppvc-installation-storage-requirements-ocp.html |
| Base 노드 전환 | https://docs.cloudera.com/cdp-private-cloud-data-services/1.5.4/repurposing-nodes/ |

**원문 미확인 · 후속 확인 필요**

- 스토리지 유형별 ECS 매핑 표(Longhorn · Local Path · NFS). §3-4 는 OpenShift 문서 기준이다.
- `cluster-cidr` · `service-cidr` 권장 대역(원문 "best practices" 링크를 아직 읽지 않음).
- Base 노드 전환(Repurposing)의 세부 절차와 제약.
- NTP 허용 오차 수치(원문에 없음 → PEP 기본값 제안).
- Base OS · Java 세부 버전(원문은 Base 요구사항 문서로 위임).
