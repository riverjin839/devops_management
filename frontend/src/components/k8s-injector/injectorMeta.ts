import type { InjectorJob, InjectorJobInput, InjectorRisk, InjectorRunStatus } from '@/types';
import { formatNumber } from '@/lib/utils';

export const RISK_LABEL: Record<InjectorRisk, string> = { low: '낮음', caution: '주의', danger: '위험' };
export const RISK_TEXT: Record<InjectorRisk, string> = { low: 'text-muted-foreground', caution: 'text-status-warning', danger: 'text-status-critical' };
export const ROLE_LABEL = { 'control-plane': '컨트롤 플레인', worker: '워커' } as const;
export const RUN_LABEL: Record<InjectorRunStatus, string> = { queued: '대기', running: '실행 중', done: '성공', failed: '실패', cancelled: '중지' };
export const RUN_TEXT: Record<InjectorRunStatus, string> = { queued: '', running: '', done: '', failed: 'text-status-critical', cancelled: 'text-muted-foreground' };
export const PHASE_LABEL = { target: '대상 확인', pre: '사전 점검', run: '실행', post: '사후 확인' } as const;
export const NODE_EXECUTORS = ['bash', 'ansible'];

/** 시트의 「대상」 칸. */
export function targetText(job: Pick<InjectorJob, 'executor' | 'spec' | 'targetMode' | 'targetRole' | 'targetNodes'>): string {
  if (job.executor === 'k8s_api') return `${job.spec.kind}/${job.spec.name}`;
  if (job.executor === 'pod_exec') return `${job.spec.namespace} 파드`;
  if (job.targetMode === 'role') return job.targetRole ? ROLE_LABEL[job.targetRole] : '-';
  if (job.targetMode === 'pick') return `선택 ${formatNumber(job.targetNodes.length)}`;
  return '전체 노드';
}

export const fmtTime = (iso: string | null | undefined) =>
  (iso ? new Date(iso).toLocaleString('ko-KR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : '-');

export const BLANK_JOB: InjectorJobInput = {
  name: '', executor: 'bash', spec: { command: '' }, params: [], targetMode: 'all', targetRole: null, targetNodes: [],
  parallel: 1, stopOnFail: true, timeout: 600, risk: 'caution', preChecks: [], postChecks: [], enabled: true,
};
