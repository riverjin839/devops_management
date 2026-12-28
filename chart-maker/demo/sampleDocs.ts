/**
 * 샘플 운영 문서 저장소 (Markdown). 데모와 테스트에서 실제 파이프라인
 * (링크 파싱 → 링크 그래프, TF-IDF → 계층 군집)에 그대로 넣는다. 실문서가 아님.
 */
export const SAMPLE_DOCS: { path: string; content: string }[] = [
  {
    path: 'design/cluster-architecture.md',
    content: `---
category: 설계·표준
---
# 클러스터 아키텍처
컨트롤플레인 3대와 워커 노드풀 구성, etcd 백업 정책을 설명한다.
네트워크는 [네트워크 정책](network-policy.md)을, 업그레이드 절차는 [업그레이드 계획](upgrade-plan.md)을 본다.
권한 모델은 [[RBAC 가이드]] 참고. 신규 입사자는 [온보딩](../guide/onboarding.md)부터.
노드풀 오토스케일링, 컨트롤플레인 고가용성, etcd 스냅샷 보관 기간.`,
  },
  {
    path: 'design/network-policy.md',
    content: `---
category: 설계·표준
---
# 네트워크 정책
네임스페이스 기본 차단(default deny) 정책과 서비스 메시 mTLS 구성.
인그레스 허용 규칙, 이그레스 허용 목록, Cilium 네트워크 정책 예시.
[클러스터 아키텍처](cluster-architecture.md) · [보안 점검표](../security/checklist.md) · [[장애 대응 런북]]`,
  },
  {
    path: 'design/upgrade-plan.md',
    content: `---
category: 설계·표준
---
# 업그레이드 계획
쿠버네티스 마이너 버전 업그레이드 순서: 컨트롤플레인 → 워커 노드풀 롤링 업그레이드.
노드 cordon, drain, PodDisruptionBudget 확인. [배포 런북](../runbook/deploy.md)과 일정 충돌 확인.
[클러스터 아키텍처](cluster-architecture.md) [백업·복구](../runbook/backup-restore.md)`,
  },
  {
    path: 'design/naming-convention.md',
    content: `---
category: 설계·표준
---
# 명명 규칙
네임스페이스, 라벨, 어노테이션 명명 규칙. app.kubernetes.io 표준 라벨 사용.
[클러스터 아키텍처](cluster-architecture.md)`,
  },
  {
    path: 'runbook/deploy.md',
    content: `---
category: 운영 런북
---
# 배포 런북
Argo CD 동기화, 카나리 배포, 롤백 절차. 배포 전 [모니터링 가이드](monitoring.md)의 대시보드 확인.
실패 시 [[장애 대응 런북]]. 유지보수 창에는 배포 금지 — [업그레이드 계획](../design/upgrade-plan.md).
롤아웃 상태 확인, 카나리 지표, 자동 롤백 조건.`,
  },
  {
    path: 'runbook/incident.md',
    content: `---
category: 운영 런북
title: 장애 대응 런북
---
# 장애 대응 런북
장애 등급, 대응 절차, 연락 체계. Pod 재시작 반복, OOMKilled, 노드 NotReady 대응.
[모니터링 가이드](monitoring.md) 알림 기준, [백업·복구](backup-restore.md), [배포 런북](deploy.md) 롤백.
[네트워크 정책](../design/network-policy.md) 차단 여부 확인. [[모니터링 가이드]]`,
  },
  {
    path: 'runbook/backup-restore.md',
    content: `---
category: 운영 런북
---
# 백업·복구 절차
etcd 스냅샷 백업과 복구, Velero 네임스페이스 백업, 퍼시스턴트 볼륨 스냅샷.
복구 리허설 주기. [[장애 대응 런북]] [클러스터 아키텍처](../design/cluster-architecture.md)`,
  },
  {
    path: 'runbook/monitoring.md',
    content: `---
category: 운영 런북
title: 모니터링 가이드
---
# 모니터링 가이드
Prometheus 알림 규칙, Grafana 대시보드, CPU 메모리 사용률 임계치, p95 지연 시간 기준.
[[장애 대응 런북]] [배포 런북](deploy.md) [용량 계획](capacity.md)`,
  },
  {
    path: 'runbook/capacity.md',
    content: `---
category: 운영 런북
---
# 용량 계획
노드 CPU 메모리 사용률 추이, VPA 추천값 검토, HPA 설정 기준, 예측 모델 오차 점검.
[모니터링 가이드](monitoring.md)`,
  },
  {
    path: 'security/rbac.md',
    content: `---
category: 보안·거버넌스
---
# RBAC 가이드
역할(Role) 설계, 네임스페이스 단위 권한, 서비스어카운트 최소 권한, 접근 검토 주기.
[보안 점검표](checklist.md) [클러스터 아키텍처](../design/cluster-architecture.md) [온보딩](../guide/onboarding.md)`,
  },
  {
    path: 'security/checklist.md',
    content: `---
category: 보안·거버넌스
---
# 보안 점검표
이미지 서명 검증, 비밀 관리, 권한 상승 차단, 네트워크 정책 적용 여부 점검 항목.
[[RBAC 가이드]] [네트워크 정책](../design/network-policy.md) [감사 로그](audit-log.md)`,
  },
  {
    path: 'security/audit-log.md',
    content: `---
category: 보안·거버넌스
---
# 감사 로그 정책
API 서버 감사 로그 수준, 보관 기간, 접근 기록 검토. [보안 점검표](checklist.md) [[RBAC 가이드]]`,
  },
  {
    path: 'guide/onboarding.md',
    content: `---
category: 가이드
---
# 온보딩 가이드
신규 입사자 클러스터 접근 신청, kubectl 설정, 문서 읽는 순서.
[클러스터 아키텍처](../design/cluster-architecture.md) [[RBAC 가이드]] [배포 런북](../runbook/deploy.md)`,
  },
  {
    path: 'guide/glossary.md',
    content: `---
category: 가이드
---
# 용어집
사내에서 쓰는 쿠버네티스 용어 정리. 파드, 디플로이먼트, 인그레스, 서비스 메시.`,
  },
];
