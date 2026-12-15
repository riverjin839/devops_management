# PEP — Platform Engineering Portal

> Kubernetes 기반 인프라 서비스 운영·딥 트러블슈팅·팀 협업을 한 곳에서.

![Version](https://img.shields.io/badge/version-1.6.0-0071E3.svg)
![License](https://img.shields.io/badge/license-Proprietary-lightgrey.svg)
![React](https://img.shields.io/badge/React-18-61DAFB.svg)
![FastAPI](https://img.shields.io/badge/FastAPI-0.109-009688.svg)
![TypeScript](https://img.shields.io/badge/TypeScript-5.3-3178C6.svg)
![Kubernetes](https://img.shields.io/badge/Kubernetes-Ready-326CE5.svg)

플랫폼 엔지니어링 포털(PEP)은 다중 K8s 클러스터 운영을 위한 통합 포털이다.
일일 자동 점검과 운영 점검 콘솔, Cilium/Hubble 기반 딥 트러블슈팅, AI 장애 분석,
자원 사용률·용량 추이 분석, Ansible 자동화, 읽기전용 리소스 탐색·로그 스트리밍,
그리고 업무/문서 협업(지식 허브)까지 제공한다.

## 핵심 기능

| 영역 | 내용 |
|---|---|
| **모니터링** | check-matrix cron 기반 자동 점검, **점검 히트맵**(클러스터 × 점검 항목 정사각형 셀 — 화면 맞춤·드래그 확대), 클러스터/노드/시스템 파드/애드온 헬스, AI 리뷰, kubewatch 실시간 이벤트 수집(심각 이벤트 인앱 알림) |
| **DevOps Manager** | `/` — 등록한 클러스터 전부를 한 화면에: 운영 레벨별·문제 먼저 클러스터 목록(K8S 서비스·앱 서비스·노드 OS·점검·알람), 네임스페이스 단위 앱 서비스 등록·상세(재시작·스케일 실시간 로그), 노드 OS 서비스(기준 OS·커널 판정), DevOps 관리 서비스(Jenkins·ArgoCD·Keycloak·Isilon NAS·Nexus 상태·등록·지금 수집), 상단 메뉴(클러스터·노드·진단·감사·차트·관리), 클러스터 × 서비스·점검 상태 그리드(늘 보임), 실시간 추이 차트(상위 3개 강조, PromQL·Grafana 공유 패널을 화면에서 추가) |
| **노드 · 유지보수 모드** | K8s 허브 ▸ 노드 — K8S 상태·열린 알람·노드 에이전트 보고·DC 위치를 노드 한 행(표)/한 칸(랙 지도)으로 모아 보기, 노드 glob·클러스터 단위 **유지보수**(종료 시각·사유 필수, 기간 중 알림 억제 — 상태 판정은 계속) |
| **운영 점검 콘솔** | 점검 항목 리스트 → 선택 일괄/개별 실행(백그라운드 진행률) → 결과·로그. Deep Check 프레임워크(인증서 만료·etcd·CoreDNS·OOM·PVC 등 16종, in-cluster CronJob 지원)로 점검 추가형 구조 |
| **노드 인스펙터** | K8s 허브 ▸ 점검 — 한 번 실행으로 노드 전체의 버전(kubelet·런타임·kube-proxy·PEP 에이전트)·커널·OS 일치와 sysctl 기준을 「상태·결과」 표로(같은 역할 노드끼리 다수결, kubelet skew), 실시간 실행 로그·단계 레일·노드별·버전 표·직전 대비·경고 확인·텍스트/JSON 보고서. 조회형(조치 명령은 보여 주고 복사만) |
| **클러스터 라이프사이클 · K8S 인스펙터** | DevOps Manager ▸ 라이프사이클 탭에서 클러스터를 Day 0 설계 · Day 1 구축 · Day 2 운영 · Day 3 고도화 단계로 한눈에 보고, K8s 허브 ▸ K8S 인스펙터에서 단계별 체크 항목(클러스터 = PEP 데이터, 노드 = K8S API·에이전트·노드 인스펙터 결과)을 실시간 로그로 판정한다. 수동 항목 확인, 필수 항목 통과 뒤 다음 단계 전환, 사용자 정의 점검 종류 지원. 항목·기준 값은 화면에서 편집 |
| **자원/용량** | K8s 자원 관리(노드·NS·랭킹, req/lim/use + 사용률 R·L, 카드 열수/페이징/검색, 대형 클러스터 가상 스크롤·Redis 공유 스냅샷), **자원 효율화**(request 축소 추천·드라이런/적용/롤백·NS 자동 적용 opt-in·NS 자원 추이/저효율 랭킹·ResourceQuota 탄력·오퍼레이터 CR 어댑터·실행 로그), **일일 자원 리포트**(로그인 없는 공개 화면 · NS 일 단위 request·limit·사용량 · 비효율 랭킹 TOP 10 · 날짜 이동 · NS/파드 검색), **외부 서비스**(로그인 없는 공개 화면 · 외부 노출 도메인·IP:Port · 노드 nslookup 역조회 · 도메인 정방향 검증 · 응답 확인 · TLS 인증서 만료일 · 노출 변경 이력) · 공개 화면 공통(NS 담당자 · 만료 기한 있는 공유 링크 · 일일 리포트 주간·월간 추이), 클러스터 추이(per-node 메트릭 시계열, Prometheus) |
| **딥 트러블슈팅** | Cilium/Hubble 라이브 트레이스, **Cilium 데이터패스**(Rust 노드 에이전트가 BPF 맵 사용률을 읽기 전용으로 상시 감시 — 히트맵·설정 추천·알람, BPF 프로그램 목록), 패킷 흐름, Pod 병목 진단, AI 장애 분석(분석 전용 — 조치 실행 없음), **K8S LLM OPS**(점검 결과 AI 진단·조치 가이드 추천 + 일일 운영 점검 리포트, 사내 MD 문서 RAG 「LLM 위키」), **DEVOPS AI ASSISTANT**(상단바 아이콘 · Ctrl/⌘+J — 읽기 전용 운영 어시스턴트, 기능 센터에서 스킬 생성·편집·SKILL.md 가져오기/내보내기, 프로젝트별 지침·지식) |
| **리소스 탐색(읽기전용)** | K8s 리소스 40여 종 조회 + YAML 보기(Secret 마스킹), 파드 로그 스트리밍, 실시간 이벤트 |
| **리소스 변경 이력** | 감시 종류의 변경을 필드별 diff·변경 주체로 기록해 경고 이벤트와 한 시간축에, 리소스 서랍의 관계(소유·파드·노출·설정 참조)·변경·로그 탭 |
| **NS 마이그레이션** | 개발 → 운영 클러스터로 네임스페이스 리소스 이전(기본: SA·RBAC·ConfigMap·쿼터, 선택: 워크로드·Secret) — 치환 규칙(레지스트리·문자열·replicas·라벨), diff·서버 dry-run 미리보기, server-side apply(실시간 로그) 또는 YAML 번들 다운로드 |
| **자동화** | Ansible 플레이북(실행 취소·클러스터 콘솔에서 대상·태그·점검 모드 실행)·배치(SSH), Batch Jobs(cron), etcdctl/mc 콘솔, 노드 일괄 실행 |
| **설정 변경 이력** | 스냅샷(해시 dedup) + diff + 감사 로그, OS/커널 파라미터 드리프트, **OS 파라미터 감시**(노드 에이전트 DaemonSet — 변경·기준값 위반·영구 설정 불일치·무응답을 알람 인박스로), **서비스 구성**(etcd·containerd(certs.d 레지스트리 hosts.toml·인증서 만료 포함)·cilium·OS·kube-apiserver·controller-manager·scheduler·kubelet 설정 목록·노드별 현재 값·설정 버전), **NIC**(본딩/LACP·링크·MTU·ring buffer·드롭·offload 경고 + ring·채널·offload·본딩 설정 버전·드리프트·적용(하위 하나씩·원복 타이머·NM 기록), SSH 수집 또는 노드 에이전트) |
| **인프라/스토리지** | 인프라 물리 토폴로지, 노드 서버스펙 자산 대장, DC 인벤토리(랙·장비·케이블·IPAM, Excel 일괄 등록), Isilon NFS 모니터링, 서비스 토폴로지, LAKE 서비스 카탈로그, 공통 서비스(LDAP AD·Keycloak·Jenkins·ArgoCD·Nexus 설정 수집·변경 감지) |
| **협업/지식** | 업무 보드(칸반/표/캘린더), 스프린트, Jira 양방향 연동(Excel 가져오기·상태/내용 반영), 문서 관리 대시보드(Confluence 문서 가져오기/게시 + 동기화 상태 + AI 시맨틱 검색), 주간 타임라인, WBS, 워크플로우, 마인드맵, Excel 호환 시트(xlsx 가져오기·내보내기·수식·조건부 서식·필터·차트·피벗·동시 편집), 온톨로지 그래프, 지식 허브(문서 에디터·도구 탭 통합), 기술 트렌드 다이제스트 |
| **개인화** | 사이드바·상단바 앱 opt-in 설치·즐겨찾기, 화면 언어 선택(한국어/English) |
| **소통/알림** | 사용자 VOC 게시판, **알람 등록 요청**(서비스 담당자가 알람 추가·임계치 변경(기본/수정 expr·for)·적용 클러스터를 등록 → 상태 진행·완료·반려, PrometheusRule 자동 적용(미리보기·실시간 로그), 알람 카탈로그), **업무 알림**(알림 종 업무/운영 탭 · 지연·오늘·내일 마감 일정 알람과 라인별 오늘 그만 보기 · 배정·상태 변경·@멘션·댓글·구독 알림 · 실시간 수신 · `/notifications` 받은 알림 이력과 종류별 앱/메일/메신저 설정·하루 요약·방해 금지), 릴리즈 노트 패널(CHANGELOG 자동 파싱), 👍 공감 |
| **배포/운영** | kind / Helm / Kustomize / ArgoCD / Jenkins, 폐쇄망(airgap) 배포, JSON 백업·복원, 사용자 관리(RBAC: viewer/operator/admin), 사내 SSO(OIDC)·디렉터리(LDAP/AD) 로그인, 가입 신청 + 관리자 승인 |

## 기술 스택

- **Frontend**: React 18 · TypeScript 5.3 · Vite · Tailwind + shadcn/ui · Zustand · TanStack Query · TipTap
- **Backend**: FastAPI · SQLAlchemy 2 · Pydantic v2 · Celery · PostgreSQL · Redis · kubernetes SDK · Ansible
- **Node agent**: Rust(`agents/pep-bpf-agent` — Cilium BPF 맵 읽기 전용 수집, libbpf 없이 `bpf(2)` 직접 호출)
- **Infra**: Docker · Kustomize · Helm · Skaffold · kind · ArgoCD · GitHub Actions CI/CD

## 빠른 시작 (로컬, Docker Compose)

```bash
cp .env.example backend/.env   # 환경 변수
docker-compose up -d           # postgres + redis + backend + frontend + celery(+beat) + kubewatch + grafana-renderer
# Frontend  http://localhost:5173
# Backend   http://localhost:8000/docs
```

네이티브 개발 / 로컬 K8s(kind) / 폐쇄망 등 상세는 [docs/DEPLOY_GUIDE.md](docs/DEPLOY_GUIDE.md) 와
`make help` 참고. 로컬 테스트 클러스터를 띄워 검증하려면 OS 별 가이드:

- **Mac(Apple Silicon)**: kind + Vagrant 2대 — [docs/MAC_LOCAL_TEST_GUIDE.md](docs/MAC_LOCAL_TEST_GUIDE.md)
- **Windows**: VirtualBox kubeadm 2대 — [docs/WIN_LOCAL_TEST_GUIDE.md](docs/WIN_LOCAL_TEST_GUIDE.md)
- **폐쇄망(airgap) 운영**: [docs/DEPLOY_GUIDE.md](docs/DEPLOY_GUIDE.md) 3단계 + [docs/AIRGAP_LLM_NEXUS.md](docs/AIRGAP_LLM_NEXUS.md)(LLM/Nexus)

## 문서

문서 색인은 [docs/README.md](docs/README.md). 주요 문서:

- 배포: [배포 가이드](docs/DEPLOY_GUIDE.md) · [Mac 로컬](docs/MAC_LOCAL_TEST_GUIDE.md) · [Windows 로컬](docs/WIN_LOCAL_TEST_GUIDE.md) · [폐쇄망 LLM/Nexus](docs/AIRGAP_LLM_NEXUS.md) · [폐쇄망 LLM 아키텍처](docs/AIRGAP_LLM_ARCHITECTURE.md)
- 운영: [관리자 매뉴얼](docs/ADMIN_MANUAL.md) · [백업·복구 가이드](docs/BACKUP_RESTORE_GUIDE.md) · [요청 흐름](docs/PROJECT_FLOW_GUIDE.md)
- [브랜치·태그·릴리스 전략](docs/branch-tag-strategy.md) · [CHANGELOG](CHANGELOG.md)
- [OpenLens 차용 아키텍처 로드맵](docs/openlens-architecture-roadmap.md)
- 기여/개발: [CONTRIBUTING.md](CONTRIBUTING.md) · 보안: [SECURITY.md](SECURITY.md)
- AI 어시스턴트 컨텍스트: [CLAUDE.md](CLAUDE.md) · 재사용 작업 플레이북: `.claude/skills/`

## 저장소 구조

```
devops_management/
├── backend/        # FastAPI (app/{models,routers,services,...})
├── frontend/       # React + TS (src/{pages,components,hooks,services,stores})
├── deploy/         # k8s/(Kustomize base+overlays+superpod) helm/(Helm chart) argocd/(Application/Project)
├── ansible/        # 플레이북
├── scripts/        # deploy/(kind·airgap·재배포) lab/(로컬 테스트) release/ docs/ …
├── docs/           # 운영/설계/아카이브 문서 (색인: docs/README.md)
├── docker/ labs/  # 로컬 실험 환경
├── chart-maker/    # 차트메이커 — 자체 차트 9종 + 편집 화면 (독립 TS 프로젝트, chart-maker/README.md)
└── .claude/skills/ # 재사용 작업 플레이북
```

기능 → 파일 위치는 [CODE_MAP.md](CODE_MAP.md), 화면별 명세는 [docs/SCREENS.md](docs/SCREENS.md) 참고.

## 라이선스

Proprietary · 내부 전용. 자세한 내용은 [LICENSE](LICENSE) 참고.
