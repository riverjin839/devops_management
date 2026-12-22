# DEVOPS_MANAGER 재설계 검토 — 기능 간소화 · 테마 재정립 · 기술 요소 개선

> 작성 2026-12-21 · 대상: 현행 `devops_management` v2.2.0 → 신규 저장소 `devops_manager`
> 상태: **검토안(결정 전)** — §9 「결정 필요」 항목을 정한 뒤 신규 저장소 골격을 만든다.

## 0. 결론 요약

1. **새로 짜되 "교체 가능한 이미지"로 짠다.** 운영 중인 Helm/Kustomize 매니페스트가 그대로 둔 채 이미지만
   `devops-manager/*` 로 바꿔 끼워도 기동해야 한다. 이를 위한 **호환 계약(§2)** 을 신규 저장소의 최상위 규칙으로 두고
   CI 에서 계약 테스트로 강제한다.
2. **DB 는 같은 것을 쓴다.** 신규 앱은 기존 스키마(테이블 155개)를 **읽고 확장만** 한다(expand-only).
   기존 컬럼·테이블은 삭제하거나 이름을 바꾸지 않으므로 **구 이미지로 롤백할 수 있다**. 기능을 빼면 화면·API 만 빼고 테이블은 남긴다.
3. **기능은 9개 메뉴 그룹·화면 약 100개 → 6개 도메인·화면 약 25개**로 줄인다(§3). 화면이 많았던 원인은
   같은 대상(클러스터)을 여러 페이지로 나눠 보여 준 것이므로, 대부분은 「클러스터 작업공간」의 탭으로 합친다.
4. **기술 스택은 판을 갈지 않고 세대만 올린다**(§4·§5). 이미지 계약 때문에 프론트는 nginx 정적 SPA를,
   백엔드는 FastAPI + Celery 를 유지해야 한다. 대신 구조(모듈형 모놀리스), 마이그레이션(Alembic),
   API 계약(OpenAPI 로 생성한 타입 클라이언트), 테스트를 바꾼다.

---

## 1. 현황 진단 (v2.2.0 기준 실측)

| 항목 | 값 | 문제 |
|---|---|---|
| 백엔드 Python | ~138k 줄 · 라우터 103 · 서비스 139 · 모델 파일 77 · 테이블 155 | 도메인 경계 없이 평면 나열. `main.py` 3,135줄 |
| 부팅 마이그레이션 | `main.py` 안 `_safe_*` 호출 369개 | 스키마 이력이 코드에 흩어져 있다. 기동 시간이 늘고(startupProbe 5분), 락 경합 대응 코드가 따로 필요 |
| 설정 | `Settings` 필드 59개 | 계약으로 묶여 있으나 문서화가 분산 |
| 프론트 TS | ~156k 줄 · 페이지 75 · 컴포넌트 디렉터리 50+ (6.0MB) | 라우트 약 100개, 같은 대상을 보는 화면 중복 |
| API 클라이언트 | 손으로 쓴 `services/api.ts` 3,136줄 | 백엔드 스키마와 어긋나도 타입 검사가 잡지 못함 |
| 무거운 의존 | three · react-force-graph-3d · d3 · world-atlas · pptxgenjs · jspdf · yjs · tiptap 14개 패키지 | 번들 크기·보안 패치 부담. 핵심 운영 기능과 무관 |
| 버전 | FastAPI 0.109 · Pydantic 2.5 · React 18 · Vite 5 · Tailwind 3 · ESLint 8 | 1~2세대 뒤처짐 |
| 테스트 | 백엔드 pytest, 프론트 단위 테스트 없음 | 화면 회귀를 lint/tsc/build 로만 막음 |
| 이미지 | `python:3.11-alpine` + gcc/cargo 빌드 | musl 에서 cryptography 등을 소스 빌드 → 빌드가 느리고 이미지가 큼 |

---

## 2. 이미지 교체 호환 계약 (신규 저장소 최상위 규칙)

운영 매니페스트(`deploy/helm/k8s-daily-monitor`, `deploy/k8s/base`)를 **바꾸지 않고** `image:` 만 교체했을 때
깨지면 안 되는 것들이다. 신규 저장소에 `tests/contract/` 로 두고 CI 에서 이미지 단위로 검사한다.

### 2.1 Backend 이미지 (API · Celery worker/beat · CronJob 공용)

| 계약 | 현행 값 | 근거 |
|---|---|---|
| 기본 CMD | `uvicorn app.main:app --host 0.0.0.0 --port 8000` | `backend/Dockerfile` |
| ASGI 모듈 경로 | `app.main:app` | CMD · 문서 |
| Celery 앱 경로 | `celery -A app.celery_app worker / beat`, LLM 큐 `-Q llm` | `celery-*.yaml` command |
| Celery 태스크 이름 | `app.celery_app.run_check_matrix_*` 등 기존 `name=` 전부 | 큐에 남은 메시지·beat 스케줄과 맞아야 함 |
| 모듈 실행 엔트리 | `python -m app.superpod.runner`, `python -m app.node_param_agent` | `deepcheck-cronjob.yaml`, node-param-agent |
| 포트 / 프로브 | 8000 · `/health/live`(startup·liveness) · `/health`(readiness) · `/health/ready` | `values.yaml` |
| API prefix | `/api/v1` (라우터 전부) | 프론트 nginx·외부 연동 |
| 외부 수신 엔드포인트 | `POST /api/v1/node-params/agent/report`(Rust/Python 에이전트), `POST /api/v1/events/kubewatch`, superpod ingest, 공개 페이지 `?t=` 공유 링크 | 클러스터에 깔린 에이전트는 함께 교체되지 않는다 |
| 스트림 경로 | `/api/v1/k8s/{id}/exec`(WebSocket), `/api/v1/analyze/.../stream`(SSE) | nginx ConfigMap 의 정규식 location 이 이 경로만 장시간 타임아웃을 준다 |
| 환경변수 | `Settings` 59개 이름·의미 그대로(`DATABASE_URL`, `REDIS_URL`, `CELERY_*`, `SECRET_KEY`, `DB_POOL_SIZE` …) | ConfigMap/Secret |
| `DATABASE_URL` 형식 | `postgresql://…` (드라이버 접미사 없음) | 드라이버를 바꾸면 코드에서 정규화한다(§4) |
| 파일 경로 | `WORKDIR /app`, `/app/ansible/playbooks`, `/app/ansible/inventory`, kubeconfig `/root/.kube` 마운트 | volumeMount |
| 동봉 CLI | `kubectl`, `helm`, `hubble`, `ssh`/`sshpass`, `git` | 체커·실행 콘솔이 subprocess 로 호출 |
| 암호화 | `SECRET_KEY` → SHA-256 → Fernet, 암호문 접두사 `v1:` | `services/secret_box.py`. 바꾸면 저장된 kubeconfig·자격증명이 복호화되지 않는다 |
| 인증 토큰 | JWT HS256(`SECRET_KEY`), bcrypt 해시, refresh 흐름 | 교체 순간 기존 세션 유지 |
| 부팅 마이그레이션 | 이미지가 스스로 스키마를 올린다(별도 migration Job 없음) | 현 매니페스트에 Job 이 없다 |
| 실행 사용자 | root (`/root/.kube` 마운트 때문) | 비루트 전환은 `KUBECONFIG` 를 쓰도록 매니페스트를 바꾼 **다음 단계**에서 |

### 2.2 Frontend 이미지

| 계약 | 현행 값 | 근거 |
|---|---|---|
| 서버 | nginx, 포트 80, `CMD nginx -g 'daemon off;'` | k8s 는 ConfigMap 으로 `/etc/nginx/conf.d/default.conf` 를 **덮어쓴다** |
| 정적 루트 | `/usr/share/nginx/html`, SPA fallback `index.html` | 덮어쓰는 ConfigMap 이 이 경로를 가정 |
| API 호출 | 같은 origin 의 `/api/...` (backend:8000 프록시) | ConfigMap |
| 결과 | **SSR(Next.js 등) 불가 — 정적 SPA 유지** | node 런타임이 필요하면 매니페스트를 바꿔야 한다 |

### 2.3 DB 스키마 규칙 (expand / contract)

- 신규 앱은 **추가만** 한다: 새 테이블, nullable 컬럼, 인덱스(`CONCURRENTLY`).
- 삭제·이름 변경·타입 축소는 **구 이미지 롤백 가능 기간이 끝난 뒤** 별도 릴리스의 contract 단계에서만 한다.
- 간소화로 뺀 기능의 테이블은 손대지 않는다(데이터 보존 + 롤백 대비).
- 기존 `backup_service` 의 백업 파일을 신규 앱이 복원할 수 있어야 한다(테이블 단위 격리 패턴 유지).

### 2.4 전환 기간 이미지 배포

- CI 는 같은 빌드를 **두 이름으로 push**: `devops-manager/backend` + 기존 `k8s-daily-monitor/backend`(Jenkins 는 `k8s-monitor/backend`).
  매니페스트를 바꾸지 않은 현장도 태그만 올리면 신규 앱을 받는다.
- 신규 이미지에 OCI 라벨 `org.opencontainers.image.source`, `io.devops-manager.compat=v2`(계약 버전)를 단다.

---

## 3. 기능 간소화 — 도메인 재구성안

현행 9개 메뉴 그룹(클러스터 화면·관측·점검·진단·운영 조작·구성·자산·자동화·도구·업무·지식·문서·시스템), 라우트 약 100개.

| 신규 도메인 | 흡수하는 현행 화면 | 화면 수(안) |
|---|---|---|
| **1. 클러스터 작업공간** `/c/:cluster/*` | manager, manager-clusters, clusters, k8s-manage, k8s-allocation, cluster-trends, observability, k8s-events, k8s-logs, nodes, node-labels, node-images, k8s-rbac, clusters-changes, k9s, inspector, tcpdump, pod-bottleneck | 1개 화면 + 탭 8개(개요·노드·워크로드·이벤트/로그·자원·변경·권한·콘솔) |
| **2. 점검** `/checks` | ops-checks, daily-check review/settings, check-heatmap, checks/:id, node-inspector, os-param-watch | 매트릭스 · 정의 · 결과 이력 (3) |
| **3. 진단·AI** `/diagnose` | incident-analysis, 리소스 서랍 「조사」, pod-bottleneck 상세 | 분석 목록 · 상세 (2) |
| **4. 실행** `/run` | bulk-exec, node-ssh, etcdctl, mc, ansible, playbooks, batch-jobs, scripts | 대상 선택 → 실행 방식(명령·플레이북·스크립트) → 결과. 터미널 1 (3) |
| **5. 자산** `/assets` | cluster-manage(+edit), dc-inventory, node-specs, common/lake-services, external-services, links | 클러스터 · 서버 · 서비스 · 링크 (4) |
| **6. 시스템** `/settings` | settings, notifications, notices, me, 사용자/RBAC/SSO/LDAP, 백업 | (4) |
| 공개 화면 | daily-report, external-services(공개) | 유지 (2) |

**빼는 후보(§9 에서 결정):**

| 영역 | 화면 | 제안 |
|---|---|---|
| 업무 관리 | tasks-mgmt, todo-today, sprints, members, workflow, wbs, weekly-report, jira-import | Jira 와 겹친다. **v1 에서 제외**하고 테이블은 보존. 필요하면 v1.x 에 「작업 기록」 하나로 축소해 되살린다 |
| 문서·지식 | documents, sheets, chart-maker, llm-wiki | Confluence 와 겹친다. **런북(점검·실행에 붙는 문서)만 남기고** 나머지는 제외 |
| 레거시·특수 | home-dashboard-legacy, manager-os-legacy, isilon-nfs, cidr, 3D 그래프·세계지도 | 제외. Isilon 등 현장 전용 기능은 점검 정의(deep check) 플러그인으로 흡수 |

간소화한 뒤에도 지키는 원칙: **UI-First**(환경 차이는 화면 설정으로), **폐쇄망 완전 대응**, **분석과 조치의 분리**(AI 는 실행하지 않는다), **명령 감사 기록**(`command_trace`).

---

## 4. 백엔드 기술 요소 검토

| 영역 | 현행 | 제안 | 호환 영향 | 판단 |
|---|---|---|---|---|
| 런타임 | Python 3.11 / alpine + gcc·cargo | **Python 3.12 / debian-slim 멀티스테이지**(wheel 빌드 단계 분리). Nexus 미러 build-arg 그대로 | 이미지 경로·CLI 동일하게 유지 | 채택. musl 소스 빌드가 사라져 빌드가 빨라지고 이미지가 작아짐 |
| 의존성 관리 | requirements.txt | **uv + pyproject.toml + uv.lock** (폐쇄망은 `uv pip install --index-url` 로 Nexus) | 없음 | 채택 |
| 프레임워크 | FastAPI 0.109, Pydantic 2.5 | FastAPI 최신 · Pydantic 2 최신 · `Annotated` 의존성 주입 | 응답 스키마 동일 | 채택 |
| 구조 | `routers/` 103 + `services/` 139 평면 | **모듈형 모놀리스** `app/domains/<도메인>/{api,service,models,schemas,tasks}.py` + `app/platform/`(db·auth·k8s·ssh·trace·crypto) | `app.main`, `app.celery_app` 은 얇은 진입점 모듈로 유지 | 채택 |
| DB 접근 | SQLAlchemy 2.0 동기, psycopg2 | SQLAlchemy 2.0 `Mapped[]` 타입 모델 + **psycopg 3**. 진입점에서 `postgresql://` → `postgresql+psycopg://` 로 정규화 | env 그대로 | 채택. 전면 async ORM 은 보류(재작성 비용 대비 이득 작음. I/O 바운드는 k8s·SSH 쪽) |
| 마이그레이션 | 부팅 시 `_safe_*` 369개 | **Alembic**. 첫 리비전 = 현행 스키마 baseline. 기존 DB 는 부팅 시 감지해 `stamp`. 부팅 시 `upgrade head` 를 advisory lock 아래에서 실행하고 lock_timeout 은 유지 | 매니페스트에 Job 이 없으므로 부팅 실행 유지(§2.1) | 채택. 핵심 리스크 — §8 의 1단계에서 먼저 검증 |
| K8s 클라이언트 | `kubernetes` 29 (동기 urllib3) + kubectl subprocess | 조회는 동기 SDK 유지. **로그·이벤트 스트림과 watch 만 `kubernetes_asyncio`** 로 바꿔 스레드풀 고갈 문제를 구조적으로 없앤다 | 경로 동일 | 채택(스트림 한정) |
| 작업 큐 | Celery 5.3 + Redis, beat | **Celery 유지**(태스크 이름 계약). 5.4+ 로 올리고 kombu/redis 버전 고정 문제 해소. 스케줄은 DB 기반(현 check-matrix cron) 하나로 통일 | 태스크 이름 유지 | 유지 + 정리. Taskiq/arq 는 계약을 깨므로 제외 |
| 인증 | JWT HS256 + bcrypt + OIDC + LDAP | 그대로. 권한 검사를 라우터 데코레이터에서 **정책 테이블(역할×도메인×동작)** 로 모은다 | 토큰 호환 | 채택 |
| 설정 | pydantic-settings 59개 | 이름 유지, 도메인별 `Settings` 하위 그룹으로 나누되 env 이름은 `validation_alias` 로 고정 | 없음 | 채택 |
| 관측성 | 텍스트 로그 | **구조화 JSON 로그 + 요청 ID**(오류 토스트의 요청 ID 와 연결) · `/metrics`(Prometheus) · OpenTelemetry 는 옵션 | 없음 | 채택 |
| 품질 도구 | pytest | **ruff(lint+format) · pyright · pytest + testcontainers(Postgres/Redis)** · 계약 테스트 | 없음 | 채택 |
| AI | Ollama(로컬) + anthropic SDK | 제공자 인터페이스 하나로 감싼다. 폐쇄망 기본값 Ollama 유지 | 없음 | 채택 |

---

## 5. 프론트엔드 기술 요소 검토

| 영역 | 현행 | 제안 | 판단 |
|---|---|---|---|
| 런타임/빌드 | React 18 · Vite 5 · TS 5.3 | **React 19 · Vite 최신 · TS 최신**(strict) | 채택 |
| 배포 형태 | nginx 정적 SPA | **유지**(§2.2 계약). SSR 프레임워크 제외 | 유지 |
| 라우팅 | React Router v6, 라우트 약 100개 | **TanStack Router**(파일 기반, 타입 안전한 path/search params). 클러스터 작업공간의 탭 상태를 URL search param 으로 둔다 | 채택. 대안 React Router 7 도 가능하나 Query·Table 과 같은 계열로 묶는 이득이 크다 |
| 서버 상태 | TanStack Query 5 + axios + 손으로 쓴 `api.ts` | Query 유지 · **OpenAPI 에서 생성한 클라이언트**(`openapi-typescript` + `openapi-fetch`). 백엔드 스키마가 바뀌면 `tsc` 가 깨진다 | 채택 — 가장 효과가 큰 개선 |
| 클라이언트 상태 | Zustand | 유지(셸·선택 클러스터 정도로 최소화) | 유지 |
| 표 | 자체 시트 컴포넌트(D-267) | **TanStack Table + `react-virtuoso`** 위에 공용 `DataSheet` 하나. 정렬·필터·열 고정·CSV 내보내기를 공용으로 | 채택. 엑셀 시트형 표가 디자인의 중심이라 투자 대비 효과가 큼 |
| 스타일 | Tailwind 3 + shadcn(Base UI) | **Tailwind 4**(CSS 변수 기반 `@theme`) + shadcn 유지. 테마 토큰을 CSS 변수 한 곳에 정의(§6) | 채택 |
| 폼 | 수작업 + zod | **react-hook-form + zod**(스키마는 OpenAPI 에서 생성) | 채택 |
| 차트 | Recharts 2 · d3 · three | **Recharts 3 하나로**. 3D·지도는 제외 | 채택 |
| 에디터 | TipTap 14개 패키지 · yjs | 런북용 **Markdown 편집(TipTap 최소 구성 또는 CodeMirror Markdown)**. 공동 편집(yjs) 제외 | 문서 기능 범위 결정에 따름(§9) |
| 터미널 | xterm 6 | 유지 | 유지 |
| i18n | i18next | 유지 여부 결정 필요 — 사용자가 한국어만 쓴다면 제거해 문자열 경로를 단순화 | §9 |
| 품질 도구 | ESLint 8 · lint/tsc/build | **ESLint 9 flat config 또는 Biome** · **Vitest**(훅·유틸) · **Playwright**(핵심 흐름 + 스크린샷) | 채택 |
| 번들 목표 | (측정 필요) | 초기 JS 250KB gzip 이하, 라우트 단위 지연 로딩 | 목표값 |

---

## 6. 테마 · 디자인

현행 `DESIGN_SYSTEM.md` 의 좋은 결정은 그대로 원칙으로 가져간다: **엑셀 시트형 표, 핵심 단어와 버튼만(설명은 hover),
KPI 타일·카드 그리드·이모지 금지, 오류는 사유 있는 토스트**(D-261). 바꾸는 것은 구현 방식이다.

- **토큰 한 곳**: 색·간격·글꼴·반경·밀도를 CSS 변수(`--dm-*`)로만 정의하고 컴포넌트는 토큰만 참조. 라이트/다크 + **밀도 2단계(기본/촘촘)**.
- **상태 색은 의미 4개만**: 정상·주의·위험·정보. 클러스터·점검·실행 결과가 같은 색 규칙을 쓴다.
- **셸 단순화**: 왼쪽 레일 6개 도메인 + 상단 클러스터 선택기 + 명령 팔레트(⌘K, 화면·클러스터·노드 검색). 현행의 flyout·어시스턴트 사이드바 이중 구조 제거.
- **위험 동작 표준**: 실행 도메인의 모든 쓰기 동작은 「대상 확인 → 실행 → 결과」 3단계 공용 컴포넌트 하나로.
- **공용 컴포넌트 목록을 먼저 고정**(DataSheet, StatusBadge, Drawer, ConfirmRun, Toast, EmptyState, Terminal)하고 화면은 이것들의 조합으로만 만든다 — 화면 수가 줄어 강제하기 쉬워진다.

---

## 7. 신규 저장소 구조(안)

```
devops_manager/
├─ backend/
│  ├─ app/
│  │  ├─ main.py              # 계약: app.main:app (조립만)
│  │  ├─ celery_app.py        # 계약: app.celery_app (태스크 이름 재수출)
│  │  ├─ superpod/runner.py   # 계약: python -m app.superpod.runner
│  │  ├─ node_param_agent/    # 계약: python -m app.node_param_agent
│  │  ├─ platform/            # db · auth · crypto(secret_box) · k8s · ssh · command_trace · settings
│  │  └─ domains/{clusters,checks,diagnose,run,assets,system}/
│  ├─ migrations/             # Alembic (0001_baseline = v2.2.0 스키마)
│  ├─ tests/{unit,integration,contract}/
│  ├─ pyproject.toml · uv.lock · Dockerfile
├─ frontend/
│  ├─ src/{app,routes,domains,shared/{ui,api,theme}}/
│  ├─ openapi/               # 백엔드에서 내보낸 스키마 → 생성 클라이언트
│  └─ Dockerfile · nginx.conf (계약: 80, /usr/share/nginx/html)
├─ agent-rs/                  # 현행 그대로 이관(수신 API 계약 유지)
├─ deploy/helm/devops-manager # 신규 차트. 기존 차트 values 를 받아들이는 호환 모드 포함
└─ docs/{CONTRACT.md,DECISIONS.md,screens/}
```

---

## 8. 전환 단계

| 단계 | 내용 | 끝났다는 기준 |
|---|---|---|
| 0. 계약 고정 | §2 를 `docs/CONTRACT.md` + 계약 테스트로 작성. 현행 이미지에 먼저 돌려 통과 확인 | 구 이미지가 계약 테스트 통과 |
| 1. 골격 + 스키마 | 신규 저장소, 플랫폼 계층, Alembic baseline(현행 DB 덤프와 diff 0), 인증·설정 | 운영 DB 사본에서 기동, 로그인·세션 유지, 구 이미지 롤백 성공 |
| 2. 핵심 도메인 | 클러스터 작업공간 → 점검 → 실행 순서. 외부 수신 API(에이전트·kubewatch) 먼저 | 해당 도메인 API 의 응답 스냅샷이 현행과 동일 |
| 3. 나머지 도메인 | 진단·AI, 자산, 시스템, 공개 화면 | 계약 테스트 전체 통과 |
| 4. 스테이징 교체 | 스테이징 매니페스트에서 `image:` 만 교체 → 1주 병행 운영 | 장애 0, 롤백 리허설 완료 |
| 5. 운영 교체 | 이중 이름 push 로 태그만 올림 | — |
| 6. 정리(contract) | 롤백 기간 종료 후 미사용 테이블·컬럼 정리, 비루트 실행, 신규 차트로 이전 | — |

---

## 9. 결정 필요

1. **업무 관리(스프린트·WBS·주간보고·Jira import)** — v1 제외(테이블 보존) / 축소 유지 / 전부 유지?
2. **문서·지식(문서·시트·차트 메이커·LLM 위키)** — 런북만 유지 / 전부 제외 / 전부 유지?
3. **i18n** — 한국어 전용으로 단순화할지, 영어를 유지할지.
4. **이미지 이름** — 신규 `devops-manager/{backend,frontend}` 와 기존 이름 이중 push 를 언제까지 할지(제안: 운영 교체 후 2개 릴리스).
5. **신규 저장소 공개 범위·이름** — `devops_manager`(private) 로 진행할지.
