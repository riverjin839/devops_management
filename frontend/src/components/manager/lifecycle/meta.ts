// 라이프사이클(Day 0~3) 표시용 메타 — 단계 이름·설명·도구 링크. 판정은 K8S 인스펙터 DAY 그룹이 원천이다.
import type { LifecycleStage } from '@/types';

export const STAGES: readonly LifecycleStage[] = ['day0', 'day1', 'day2', 'day3'];

export const STAGE_META: Record<LifecycleStage, { label: string; name: string; hint: string; tools: { label: string; to: string }[] }> = {
  day0: {
    label: 'Day 0', name: '설계',
    hint: '무엇을 어떻게 구축할지 정의하는 단계 — 아키텍처·네트워크 대역·권한·모니터링·DR 정책·운영 가이드.',
    tools: [
      { label: 'DC 인벤토리', to: '/dc-inventory' }, { label: '서비스 아키텍처', to: '/service-architecture' },
      { label: '알람 등록 요청', to: '/alarm-requests' }, { label: '업무 가이드', to: '/work-guides' },
    ],
  },
  day1: {
    label: 'Day 1', name: '구축',
    hint: '설계한 것을 실제 환경에 구현하고 오픈하는 단계 — 노드 사전 점검·서비스 구성 적용·권한 적용·CI/CD 연결·최초 배포·오픈 전 검증.',
    tools: [
      { label: '클러스터 관리', to: '/cluster-manage' }, { label: '노드 일괄 실행', to: '/bulk-exec' },
      { label: 'Playbook', to: '/playbooks' }, { label: '공통 서비스', to: '/common-services' },
    ],
  },
  day2: {
    label: 'Day 2', name: '운영',
    hint: '오픈 이후의 지속 운영 — 장애 대응·모니터링·용량·패치·보안 점검·백업.',
    tools: [
      { label: '알람 인박스', to: '/alerts' }, { label: '점검 항목 관리', to: '/daily-check/settings' },
    ],
  },
  day3: {
    label: 'Day 3', name: '고도화',
    hint: '운영을 넘어 플랫폼을 진화·최적화하는 단계 — 자동화·AI 진단·FinOps·GitOps.',
    tools: [{ label: 'AI 운영', to: '/manager?tab=ai' }, { label: '일일 리포트', to: '/daily-report' }],
  },
};

export const stageLabel = (s: LifecycleStage) => `${STAGE_META[s].label} ${STAGE_META[s].name}`;
