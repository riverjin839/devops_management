# 화면 단위 명세서 (Screens Reference) — 색인

PEP(Platform Engineering Portal)의 모든 화면(라우트)을 **화면 1개 = 파일 1개**로 `docs/screens/` 에 정리했다.
이 파일은 색인이다 — 화면을 찾아 그 파일만 읽는다(2026-12-18 단일 문서 570KB 를 화면별로 분할).

## 사용법

- 화면 파일 맨 아래 **「요청사항 (수정 요청)」** 에 개선·버그·기능 요청을 적고, 세션에서
  "`docs/screens/<파일>.md` 요청사항 반영해줘" 또는 "SCREENS.md 의 `<화면명>` 요청사항 반영해줘" 처럼 가리킨다.
- 화면을 찾을 때: 아래 표에서 화면명·라우트를 보거나 `grep -rln '/route' docs/screens/` — 파일 하나는 수 KB 라 통째로 읽어도 된다.
- **새 라우트** → `docs/screens/<slug>.md` 를 만들고(헤딩에 `` `/route` `` 백틱 표기, 슬러그는 라우트에서 `:param` 을 뺀
  경로를 `-` 로 이은 것) 아래 표의 해당 그룹에 한 줄 추가한다. redirect 별칭은 대상 화면 파일 본문에 `` `/old` `` 로 적으면 된다.
  CI `docs-sync` 가 App.tsx 의 모든 라우트가 `docs/screens/*.md` 에 있는지, 모든 화면 파일이 이 표에 링크됐는지 검사한다.
- 화면 구조가 코드 변경으로 크게 바뀌면 그 화면 파일을 다시 조사해 갱신한다.
- 판단 기준(표준)은 `frontend/CLAUDE.md` §UI Design System·`DESIGN_SYSTEM.md` §12 다.
- 전 화면 공통의 앱 셸(레일·상단바·flyout·사용자 메뉴·즐겨찾기) 설명은 [`screens/shell.md`](screens/shell.md).

## 목차

1. [홈 / 인증 / 시스템](#홈--인증--시스템) — 9화면
2. [클러스터 — 모니터링 / 리소스 관리](#클러스터--모니터링--리소스-관리) — 16화면
3. [클러스터 — 운영 점검 / 로그·분석 / 파드 병목](#클러스터--운영-점검--로그분석--파드-병목) — 9화면
4. [클러스터 — 관리 / 버전 / 실행 콘솔 / LAKE / APM](#클러스터--관리--버전--실행-콘솔--lake--apm) — 13화면
5. [서버·인프라 / 네트워크 / 스토리지](#서버인프라--네트워크--스토리지) — 17화면
6. [DevOps — Playbook / Batch Job / 명령어](#devops--playbook--batch-job--명령어) — 5화면
7. [업무 관리 그룹 — 업무 관리 게시판 / 스프린트 / 워크플로우](#업무-관리-그룹--업무-관리-게시판--스프린트--워크플로우) — 10화면
8. [관리 서비스 (서비스 타입/카테고리 관리)](#관리-서비스-서비스-타입카테고리-관리) — 1화면
9. [지식 허브](#지식-허브) — 16화면

아래 장(章)은 작성 당시 `frontend/src/components/layout/navConfig.ts` 의 그룹 분류(클러스터/서버·인프라/
네트워크/스토리지/DevOps/업무 관리(구 협업)/문서 관리/시스템)를 기준으로 나눴습니다.
> **사이드바 그룹 재편(2026-10-14, D-133)**: 현재 사이드바 그룹은 작업 유형 한 축이다 — 관측 / 점검·진단 / 운영 조작 /
> 구성·자산 / 토폴로지 / 자동화·도구(이상 platform 레일) · 업무 / 지식·문서(어시스턴트 사이드바 — 2026-12-14 전엔 상단바) · 시스템. 화면 경로는 그대로라
> 이 문서의 장 구분은 바꾸지 않았다. 그룹별 소속은 `navConfig.ts` `GROUPS` 가 원천이다. 과거 있던
"PEP 서비스"/"APP 서비스" 그룹과 그 화면들(`/services`, `/pep-services`, `/app-services`)은
문서 관리 그룹과 기능이 중복되어 완전히 삭제되었다 — 아래 「관리 서비스」 참고.

## 홈 / 인증 / 시스템

| 화면 | 라우트 | 파일 |
|---|---|---|
| DevOps 홈 — 첫 화면 | `/` | [`home.md`](screens/home.md) |
| 공지사항 | `/notices` | [`notices.md`](screens/notices.md) |
| 예전 홈 대시보드 | — | [`home-dashboard-legacy.md`](screens/home-dashboard-legacy.md) |
| 로그인 | — | [`login.md`](screens/login.md) |
| SSO 로그인 콜백 | `/auth/callback` | [`auth-callback.md`](screens/auth-callback.md) |
| 사용 매뉴얼 | `/manual` · `/manual/:topic` | [`manual.md`](screens/manual.md) |
| 비밀번호 변경 | `/me/change-password` | [`me-change-password.md`](screens/me-change-password.md) |
| 알림 | `/notifications` | [`notifications.md`](screens/notifications.md) |
| 시스템 설정 | `/settings` | [`settings.md`](screens/settings.md) |

## 클러스터 — 모니터링 / 리소스 관리

| 화면 | 라우트 | 파일 |
|---|---|---|
| K8S MANAGER — 클러스터 현황 | `/manager` | [`manager.md`](screens/manager.md) |
| DevOps 관리 서비스 상세 | `/manager/devops/:kind/:id` | [`manager-devops-detail.md`](screens/manager-devops-detail.md) |
| 앱 서비스 상세 | `/manager/apps/:appId` | [`manager-apps-detail.md`](screens/manager-apps-detail.md) |
| 노드 OS 서비스 | `/manager/os/:clusterId` | [`manager-os-legacy.md`](screens/manager-os-legacy.md) |
| Manager 클러스터 화면 | `/manager/clusters/:clusterId/:view?` · `/k8s` | [`manager-clusters.md`](screens/manager-clusters.md) |
| K8s 상세 관리 | `/k8s-manage` · `/k8s-manage/:clusterId` | [`k8s-manage.md`](screens/k8s-manage.md) |
| K8s 자원 관리 | `/k8s-allocation` · `/k8s-allocation/:clusterId` | [`k8s-allocation.md`](screens/k8s-allocation.md) |
| 일일 자원 리포트 | `/daily-report` | [`daily-report.md`](screens/daily-report.md) |
| 외부 서비스 — 도메인·IP:Port | `/external-services` | [`external-services.md`](screens/external-services.md) |
| k9s 콘솔 | `/k9s` · `/k9s/:clusterId` | [`k9s.md`](screens/k9s.md) |
| SSH — 멀티 분할 터미널 | `/node-ssh` · `/node-ssh/:clusterId` | [`node-ssh.md`](screens/node-ssh.md) |
| 클러스터 추이 | `/cluster-trends` · `/cluster-trends/:clusterId` | [`cluster-trends.md`](screens/cluster-trends.md) |
| 클러스터 변경 | `/manager/clusters/:clusterId/changes` | [`manager-clusters-changes.md`](screens/manager-clusters-changes.md) |
| K8s 실시간 이벤트 | `/k8s-events` | [`k8s-events.md`](screens/k8s-events.md) |
| Observability 지표 대시보드 | `/observability` · `/observability/:clusterId` | [`observability.md`](screens/observability.md) |
| 파드 로그 | `/k8s-logs` · `/k8s-logs/:clusterId` | [`k8s-logs.md`](screens/k8s-logs.md) |

## 클러스터 — 운영 점검 / 로그·분석 / 파드 병목

| 화면 | 라우트 | 파일 |
|---|---|---|
| 운영 점검 콘솔 | `/ops-checks` · `/ops-checks/:clusterId` | [`ops-checks.md`](screens/ops-checks.md) |
| 클러스터 상세 | `/clusters` · `/clusters/:clusterId` | [`clusters.md`](screens/clusters.md) |
| 항목 상세 | `/checks/:itemId` | [`checks.md`](screens/checks.md) |
| K8s 로그 — AI 장애 분석 | `/incident-analysis` · `/incident-analysis/:clusterId` | [`incident-analysis.md`](screens/incident-analysis.md) |
| 일일 점검 리뷰 | `/daily-check/review` · `/daily-check/review/:clusterId` | [`daily-check-review.md`](screens/daily-check-review.md) |
| 점검 히트맵 | `/check-heatmap` | [`check-heatmap.md`](screens/check-heatmap.md) |
| Deep Check 정의 관리 | `/daily-check/settings` | [`daily-check-settings.md`](screens/daily-check-settings.md) |
| 파드 병목 진단 | `/pod-bottleneck` | [`pod-bottleneck.md`](screens/pod-bottleneck.md) |
| 파드 병목 진단 상세 | `/pod-bottleneck/:id` | [`pod-bottleneck-detail.md`](screens/pod-bottleneck-detail.md) |

## 클러스터 — 관리 / 버전 / 실행 콘솔 / LAKE / APM

| 화면 | 라우트 | 파일 |
|---|---|---|
| 노드 | `/manager/clusters/:clusterId/nodes` · `/nodes` | [`manager-clusters-nodes.md`](screens/manager-clusters-nodes.md) |
| K8S 노드 라벨 | `/node-labels` | [`node-labels.md`](screens/node-labels.md) |
| K8S 접근 권한 | `/k8s-rbac` | [`k8s-rbac.md`](screens/k8s-rbac.md) |
| NS 마이그레이션 | `/ns-migration` | [`ns-migration.md`](screens/ns-migration.md) |
| K8S 노드 이미지 | `/node-images` | [`node-images.md`](screens/node-images.md) |
| 노드 일괄 실행 | `/bulk-exec` | [`bulk-exec.md`](screens/bulk-exec.md) |
| etcdctl 콘솔 | `/etcdctl` | [`etcdctl.md`](screens/etcdctl.md) |
| 클러스터 콘솔 ▸ Ansible | `/manager/clusters/:clusterId/ansible` | [`manager-clusters-ansible.md`](screens/manager-clusters-ansible.md) |
| 클러스터 관리 | `/cluster-manage` | [`cluster-manage.md`](screens/cluster-manage.md) |
| 클러스터 정보 수정 | `/cluster-manage/:id/edit` | [`cluster-manage-edit.md`](screens/cluster-manage-edit.md) |
| 공통 서비스 | `/common-services` | [`common-services.md`](screens/common-services.md) |
| LAKE 서비스 | `/lake-services` | [`lake-services.md`](screens/lake-services.md) |
| LAKE 서비스 상세 | `/lake-services/:id` | [`lake-services-detail.md`](screens/lake-services-detail.md) |

## 서버·인프라 / 네트워크 / 스토리지

| 화면 | 라우트 | 파일 |
|---|---|---|
| DC 인벤토리 | `/dc-inventory` | [`dc-inventory.md`](screens/dc-inventory.md) |
| 노드 서버스펙 관리 대장 | `/node-specs` | [`node-specs.md`](screens/node-specs.md) |
| 서비스 구성 | `/k8s-services` | [`k8s-services.md`](screens/k8s-services.md) |
| K8S 인스펙터 | `/manager/clusters/:id/inspector` | [`manager-clusters-inspector.md`](screens/manager-clusters-inspector.md) |
| 노드 인스펙터 | `/node-inspector` | [`node-inspector.md`](screens/node-inspector.md) |
| OS 파라미터 감시 | `/os-param-watch` | [`os-param-watch.md`](screens/os-param-watch.md) |
| 인프라 토폴로지 | `/infra-topology` | [`infra-topology.md`](screens/infra-topology.md) |
| Cilium BPF Trace | `/cilium-trace` | [`cilium-trace.md`](screens/cilium-trace.md) |
| Cilium 데이터패스 | `/cilium-datapath` | [`cilium-datapath.md`](screens/cilium-datapath.md) |
| 서비스 토폴로지 | `/service-topology` | [`service-topology.md`](screens/service-topology.md) |
| 서비스 아키텍처 | `/service-architecture` · `/service-architecture/:clusterId` | [`service-architecture.md`](screens/service-architecture.md) |
| 서비스 모듈 관계도 | `/architecture` | [`architecture.md`](screens/architecture.md) |
| 패킷 흐름 분석 | `/packet-flow` | [`packet-flow.md`](screens/packet-flow.md) |
| TCPDUMP | `/manager/clusters/:clusterId/tcpdump` | [`manager-clusters-tcpdump.md`](screens/manager-clusters-tcpdump.md) |
| CIDR Calculator | `/cidr` | [`cidr.md`](screens/cidr.md) |
| 클러스터 주요 링크 | `/links` | [`links.md`](screens/links.md) |
| mc 클라이언트 콘솔 | `/mc` | [`mc.md`](screens/mc.md) |
| NFS 모니터링 | `/isilon-nfs` | [`isilon-nfs.md`](screens/isilon-nfs.md) |

## DevOps — Playbook / Batch Job / 명령어

| 화면 | 라우트 | 파일 |
|---|---|---|
| Ansible Playbooks | `/playbooks` | [`playbooks.md`](screens/playbooks.md) |
| Batch Jobs | `/` · `/batch-jobs` | [`batch-jobs.md`](screens/batch-jobs.md) |
| 주요 명령어 모음 목록 | `/commands` | [`commands.md`](screens/commands.md) |
| 스크립트 라이브러리 | `/scripts` | [`scripts.md`](screens/scripts.md) |
| 명령어 등록 / 수정 | `/commands/new` · `/commands/:id/edit` | [`commands-edit.md`](screens/commands-edit.md) |

## 업무 관리 그룹 — 업무 관리 게시판 / 스프린트 / 워크플로우

| 화면 | 라우트 | 파일 |
|---|---|---|
| 업무 관리 게시판 | `/tasks-mgmt` | [`tasks-mgmt.md`](screens/tasks-mgmt.md) |
| 업무 등록 | `/tasks-mgmt/new` | [`tasks-mgmt-new.md`](screens/tasks-mgmt-new.md) |
| 업무 상세 | `/tasks-mgmt/:id` | [`tasks-mgmt-detail.md`](screens/tasks-mgmt-detail.md) |
| Work To Do — 오늘의 할일 | `/todo-today` | [`todo-today.md`](screens/todo-today.md) |
| 스프린트 | `/sprints` | [`sprints.md`](screens/sprints.md) |
| 멤버별 업무 | `/members` | [`members.md`](screens/members.md) |
| 워크플로 보드 | `/workflow` | [`workflow.md`](screens/workflow.md) |
| WBS / 간트 | `/wbs` | [`wbs.md`](screens/wbs.md) |
| 주간보고 | `/weekly-report` | [`weekly-report.md`](screens/weekly-report.md) |
| Jira Excel 가져오기 | `/jira-import` | [`jira-import.md`](screens/jira-import.md) |

## 관리 서비스 (서비스 타입/카테고리 관리)

> 과거 사이드바 "PEP 서비스"/"APP 서비스" 그룹과 이들이 가리키던 `/services`(서비스 카탈로그·
> 허브)·`/pep-services`·`/app-services` 화면은 문서 관리 그룹(`/docs`·`/work-guides`·
> `/ops-notes`)과 기능이 중복되어 완전히 삭제되었다. 아래 Settings 관리 화면은 LAKE 서비스
> (`/lake-services`)와 업무 관리 화면의 서비스 아이콘/색상이 참조하는 타입·카테고리 레지스트리로
> 계속 쓰이므로 남아 있다.

백엔드 데이터는 LAKE 서비스 시스템(`LakeService`/`LakeServiceType`)을 확장해 재사용한다
(`domain`: pep/app, `category_id`: 상위 카테고리 FK).

| 화면 | 라우트 | 파일 |
|---|---|---|
| Settings — 관리 서비스 | `/settings?tab=mgmt-service` | [`settings-mgmt-service.md`](screens/settings-mgmt-service.md) |

## 지식 허브

> 아래 화면들은 사이드바 "문서 관리" 그룹(`/documents`·`/work-guides`·`/ops-notes`·
> `/mindmap`·`/ontology`·`/trends`, `navConfig.ts`)의 진입점으로 노출된다.

| 화면 | 라우트 | 파일 |
|---|---|---|
| 지식 허브 | `/docs` · `/documents` | [`docs.md`](screens/docs.md) |
| LLM 위키 | `/llm-wiki` | [`llm-wiki.md`](screens/llm-wiki.md) |
| DEVOPS AI ASSISTANT | `/assistant/*` | [`assistant.md`](screens/assistant.md) |
| DevOps Q&A / 업무 메모 | `/ops-notes` | [`ops-notes.md`](screens/ops-notes.md) |
| Q&A 상세 / 수정 | `/ops-notes/:id` · `/ops-notes/:id/edit` | [`ops-notes-detail.md`](screens/ops-notes-detail.md) |
| Q&A 새로 만들기 | `/ops-notes/new` | [`ops-notes-new.md`](screens/ops-notes-new.md) |
| 마인드맵 | `/mindmap` | [`mindmap.md`](screens/mindmap.md) |
| 시트 목록 | `/sheets` | [`sheets.md`](screens/sheets.md) |
| 시트 편집 | `/sheets/:id` | [`sheets-edit.md`](screens/sheets-edit.md) |
| 차트메이커 목록 | `/chart-maker` | [`chart-maker.md`](screens/chart-maker.md) |
| 차트메이커 편집 | `/chart-maker/new` · `/chart-maker/:id` | [`chart-maker-edit.md`](screens/chart-maker-edit.md) |
| 온톨로지 그래프 | `/ontology` · `/ontology/:clusterId` | [`ontology.md`](screens/ontology.md) |
| 기술 동향 다이제스트 | `/trends` | [`trends.md`](screens/trends.md) |
| 문서 관리 | `/documents` | [`documents.md`](screens/documents.md) |
| 문서 열람 | `/documents/:kind/:id` | [`documents-view.md`](screens/documents-view.md) |
| 작업 가이드 | `/work-guides` · `/work-guides/new` · `/work-guides/:id` · `/work-guides/:id/edit` | [`work-guides.md`](screens/work-guides.md) |
