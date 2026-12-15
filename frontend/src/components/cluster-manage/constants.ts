import type { ManagerLevel } from '@/types';
// 색은 전부 테마 토큰 경유 — 고정 팔레트(text-*-400 등)는 테마마다 대비가 깨진다 (D-049).
// 의미색(상태) = `status-*`(비정상만 — 정상은 무채색, DESIGN_SYSTEM §12.12-3), 범주 구분색(겹침 그룹) = categorical `chart-*`.
// (구 `OPERATION_LEVELS`/`LEVEL_BADGE` 는 운영레벨이 Settings 기반 `useOperationLevels`
//  로 옮겨간 뒤 참조가 0건이라 제거했다.)

export const STATUS_STYLE: Record<string, { dot: string; badge: string; label: string }> = {
  healthy:  { dot: 'bg-muted-foreground/40', badge: 'bg-secondary text-muted-foreground',          label: '정상'  },
  warning:  { dot: 'bg-status-warning',  badge: 'bg-status-warning/10 text-status-warning',   label: '경고'  },
  critical: { dot: 'bg-status-critical', badge: 'bg-status-critical/10 text-status-critical', label: '위험' },
  pending:  { dot: 'bg-status-unknown',  badge: 'bg-status-unknown/10 text-status-unknown',   label: '미연결'   },
};

// CIDR 겹침 그룹 구분 — 의미가 아니라 "몇 번째 겹침 묶음인지" 를 나타내는 범주색.
export const OVERLAP_COLORS = [
  { bg: 'bg-chart-7/10', text: 'text-chart-7-text', border: 'border-chart-7/40', dot: 'bg-chart-7' },
  { bg: 'bg-chart-5/10', text: 'text-chart-5-text', border: 'border-chart-5/40', dot: 'bg-chart-5' },
  { bg: 'bg-chart-6/10', text: 'text-chart-6-text', border: 'border-chart-6/40', dot: 'bg-chart-6' },
  { bg: 'bg-chart-3/10', text: 'text-chart-3-text', border: 'border-chart-3/40', dot: 'bg-chart-3' },
  { bg: 'bg-chart-4/10', text: 'text-chart-4-text', border: 'border-chart-4/40', dot: 'bg-chart-4' },
];

export type OverlapColor = typeof OVERLAP_COLORS[0];

/** 문제 행 옅은 상태색 — Manager 클러스터 목록 머리 줄과 같은 값. 정상·알 수 없음은 중립. */
export function levelRowTint(level: ManagerLevel | undefined) {
  if (level === 'critical') return 'bg-status-critical/[0.07] hover:bg-status-critical/[0.12]';
  if (level === 'warning') return 'bg-status-warning/[0.08] hover:bg-status-warning/[0.14]';
  return 'hover:bg-secondary/40';
}
