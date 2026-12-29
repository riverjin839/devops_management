# 권장 설정 점검 (`/manager/clusters/:clusterId/audit`)

> 화면 명세 — 그룹 「클러스터 — 관리 / 버전 / 실행 콘솔 / LAKE / APM」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **[2026-12-29] K8S 인스펙터 보기에서 옮김(D-353).** 옛 `/inspect/clusters/:id/inspector?scope=audit` 는 이 화면으로 넘어온다.

- **파일**: `frontend/src/pages/K8sAuditPage.tsx` + `components/k8s-audit/AuditRulesDialog.tsx`, `hooks/useK8sAudit.ts`, api.ts `k8sAuditApi`. 허브 ▸ 구성 ▸ 권장 설정 점검(허브 뷰 `audit`, 접근 권한은 인스펙터와 같은 `/node-inspector`).
- **목적 / UX**: 워크로드 설정이 권장 기준에 맞는지 규칙으로 본다. 조회 전용이다.
- **UI 구성**:
  - **시트**: Deployment·StatefulSet·DaemonSet·CronJob 파드 템플릿을 규칙 9개(보안 root 실행·특권·호스트 네임스페이스·hostPath 쓰기 / 자원 limits·requests 없음 / 안정성 readiness 없음·latest 태그·PDB 없음)로 판정. 시트 = 수준(위험·주의만 상태색)·대상·네임스페이스·규칙(설명 hover)·근거, 문제 먼저, 「정상 N개」 접기, 네임스페이스·분류·이름 거르기. 「규칙」 = 규칙 켜고 끄기·제외 네임스페이스(저장 admin, AppSetting `k8s_audit.settings`). 일부 종류 조회 실패는 토스트. 클러스터에 쓰지 않는다.
- **Backend**: `backend/app/routers/k8s_audit.py`(`_cluster_scoped`) — `GET /k8s/{id}/audit/best-practices` · `GET|PUT /k8s-audit/settings`(PUT admin, 감사 `k8s_audit.settings.update`). 서비스 `services/k8s_audit/`(`best_practice` 규칙·판정 순수 함수, `settings`, `service` 화면·MCP 공용 진입점).
- **요청사항 (수정 요청)**:
  - _(여기에 적어주세요)_
