// K8S 인스펙터 공용 — 라벨·상태 레벨·시트 스타일·빈 항목.
import type { InspectorArea, InspectorExecutor, InspectorItem, InspectorItemInput, InspectorStatus, ManagerLevel } from '@/types';

export const EXECUTORS: InspectorExecutor[] = ['bash', 'ansible', 'python', 'k8s_api'];
export const EX_LABEL: Record<InspectorExecutor, string> = { bash: 'Bash', ansible: 'Ansible', python: 'Python', k8s_api: 'K8S API' };
export const AREA_LABEL: Record<InspectorArea, string> = { linux: 'LINUX OS', k8s: 'K8S', hw: 'OS HW', core: '코어 서비스', ops: '운영 체계' };
export const AREAS = Object.keys(AREA_LABEL) as InspectorArea[];
export const STATUS_LEVEL: Record<InspectorStatus | 'pending', ManagerLevel> = {
  pass: 'ok', na: 'ok', warn: 'warning', fail: 'critical', error: 'unknown', pending: 'unknown',
};
export const STATUS_LABEL: Record<InspectorStatus | 'pending', string> = {
  pass: '통과', na: '해당 없음', warn: '경고', fail: '실패', error: '수집 실패', pending: '미실행',
};
export const SEVERITY_LABEL = { fail: '실패', warn: '경고' } as const;
/** 비정상 먼저 — 정렬 순위. */
export const STATUS_RANK: Record<InspectorStatus | 'pending', number> = { fail: 0, error: 1, warn: 2, pending: 3, pass: 4, na: 5 };

export const TABLE = 'w-full border-collapse whitespace-nowrap text-sm';
export const ROW = 'hover:bg-secondary/40';
export const INPUT = 'h-8 w-full rounded-xl border border-border bg-background px-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-60';
export const MONO = 'w-full rounded-xl border border-border bg-background p-2 font-mono text-xs leading-5 focus:outline-none focus:ring-1 focus:ring-primary';
export const LABEL = 'flex items-center gap-1 text-xs text-muted-foreground';
export const CHIP = 'inline-flex items-center rounded border border-border px-1.5 text-xs text-muted-foreground';
export const LAYOUT = 'grid grid-cols-1 gap-3 lg:h-[calc(100vh-var(--topbar-h)-10rem)] lg:min-h-[640px]';

export const fmtTime = (iso: string | null | undefined) => (iso ? iso.slice(5, 16).replace('T', ' ') : '');
export const targetLabel = (it: Pick<InspectorItem, 'target' | 'nodeGlob'>) =>
  it.target === 'cluster' ? '클러스터' : it.nodeGlob || '노드 전체';

export const BLANK: InspectorItemInput = {
  key: null, title: '', area: 'linux', executor: 'bash', spec: {}, target: 'node', nodeGlob: null, parse: 'first_line', parseArg: null,
  op: 'eq', expected: '', severity: 'fail', groups: [], hint: '', remediation: null, enabled: true,
};

export function toInput(it: InspectorItem): InspectorItemInput {
  const { key, title, area, executor, spec, target, nodeGlob, parse, parseArg, op, expected, severity, groups, hint, remediation, enabled } = it;
  return { key, title, area, executor, spec, target, nodeGlob, parse, parseArg, op, expected, severity, groups, hint, remediation, enabled };
}
