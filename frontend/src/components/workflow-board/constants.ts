import type { WorkflowStepStatus } from '@/types';

// ─── constants ────────────────────────────────────────────────────────────────
export const CARD_W = 260;
export const CARD_H = 160;
export const CANVAS_W = 3200;
export const CANVAS_H = 2000;
export const ZOOM_MIN = 0.25;
export const ZOOM_MAX = 2.0;
export const PORT_R = 6;
export const PORT_HIT = PORT_R + 8; // drop target detection radius

// ─── step status config ───────────────────────────────────────────────────────
// 기획 게시판용 상태. 실행 색채 제거: pulse 애니메이션 없음, "실패" 빨간색 → "막힘" amber.
type StepStatusCfg = { label: string; cls: string; barCls: string };
export const STEP_STATUS: Record<WorkflowStepStatus, StepStatusCfg> = {
  'todo':        { label: '할일',     cls: 'bg-status-unknown/15 text-status-unknown',     barCls: 'bg-muted-foreground/40' },
  'in-progress': { label: '진행 중',  cls: 'bg-chart-3/15 text-chart-3-text', barCls: 'bg-chart-3' },
  'blocked':     { label: '막힘',     cls: 'bg-status-warning/15 text-status-warning',   barCls: 'bg-status-warning' },
  'done':        { label: '완료',     cls: 'bg-secondary text-muted-foreground', barCls: 'bg-muted-foreground/60' },
  'skipped':     { label: '제외',     cls: 'bg-status-unknown/10 text-status-unknown opacity-60', barCls: 'bg-muted-foreground/20' },
};
export const STEP_STATUS_KEYS = Object.keys(STEP_STATUS) as WorkflowStepStatus[];

/**
 * 레거시 상태값(idle/running/success/failed) 을 새 어휘로 normalise.
 * DB 마이그레이션이 돌기 전 / 외부에서 들어온 데이터에도 안전하게 동작하도록.
 */
export function normalizeStatus(raw: string | null | undefined): WorkflowStepStatus {
  switch (raw) {
    case 'idle':    return 'todo';
    case 'running': return 'in-progress';
    case 'success': return 'done';
    case 'failed':  return 'blocked';
    case 'todo': case 'in-progress': case 'blocked': case 'done': case 'skipped':
      return raw;
    default: return 'todo';
  }
}

// ─── port SVG colors ──────────────────────────────────────────────────────────
export const TYPE_SVG_COLOR: Record<string, { fill: string; stroke: string }> = {
  trigger:      { fill: 'hsl(var(--chart-4) / 0.6)', stroke: 'hsl(var(--chart-4))' },
  action:       { fill: 'hsl(var(--chart-1) / 0.6)', stroke: 'hsl(var(--chart-1))' },
  condition:    { fill: 'hsl(var(--chart-3) / 0.6)', stroke: 'hsl(var(--chart-3))' },
  wait:         { fill: 'hsl(var(--chart-6) / 0.6)', stroke: 'hsl(var(--chart-6))' },
  notification: { fill: 'hsl(var(--chart-2) / 0.6)', stroke: 'hsl(var(--chart-2))' },
};

// ─── reference type labels ────────────────────────────────────────────────────
export const REFERENCE_TYPE_LABELS: Record<string, string> = {
  cluster:     '클러스터',
  playbook:    '플레이북',
  issue:       '이슈',
  task:        '작업',
  work_guide:  '작업 가이드',
  metric_card: '메트릭 카드',
};
