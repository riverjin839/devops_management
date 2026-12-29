import type { BuildCheckItem, BuildEditInput, BuildHost, BuildKind, BuildRun, BuildStatus } from '@/types';
import { formatNumber } from '@/lib/utils';

export const KIND_META: Record<BuildKind, { label: string; pre: string; run: string; start: string; playbook: string }> = {
  install: { label: '신규 구축', pre: '설치 전 점검', run: '설치', start: '설치 시작', playbook: 'cluster.yml' },
  add_node: { label: '노드 추가', pre: '추가 전 점검', run: '노드 추가', start: '추가 시작', playbook: 'scale.yml' },
  upgrade: { label: '업그레이드', pre: '업그레이드 전 점검', run: '업그레이드', start: '업그레이드 시작', playbook: 'upgrade-cluster.yml' },
  remove_node: { label: '노드 삭제', pre: '삭제 전 점검', run: '노드 삭제', start: '삭제 시작', playbook: 'remove-node.yml' },
};

export const STATUS_LABEL: Record<BuildStatus, string> = {
  config: '구성 확인', check: '점검 중', blocked: '조치 필요', ready: '시작 가능', queued: '준비 중', running: '실행 중', failed: '실패', cancelled: '중지됨',
  post: '사후 점검 중', review: '확인 필요', done: '완료', closed: '그만둠',
};
export const isBad = (s: BuildStatus | undefined) => s === 'blocked' || s === 'failed' || s === 'cancelled' || s === 'review';

const BAD_ITEM = ['fail', 'error'];
export const itemBad = (i: BuildCheckItem) => BAD_ITEM.includes(i.status) && !i.waived;
/** 다음 단계를 막는 항목 — 경고 등급 항목은 막지 않는다. */
export const blockers = (items: BuildCheckItem[] | undefined) => (items ?? []).filter((i) => itemBad(i) && i.severity === 'fail');
export const ITEM_TEXT: Record<string, string> = { pass: '정상', na: '해당 없음', warn: '경고', fail: '실패', error: '오류', pending: '대기' };

export const ROLE_LABEL: Record<string, string> = { kube_control_plane: '컨트롤 플레인', etcd: 'etcd', kube_node: '워커' };
export const roles = (list: string[]) => list.map((r) => ROLE_LABEL[r] ?? r).join(' · ');

export function duration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s}초`;
  if (s < 3600) return `${Math.floor(s / 60)}분${s % 60 ? ` ${s % 60}초` : ''}`;
  return `${formatNumber(Math.floor(s / 3600))}시간${Math.floor((s % 3600) / 60) ? ` ${Math.floor((s % 3600) / 60)}분` : ''}`;
}

/** 진행률 0~1. 지난 실행 시간이 있으면 시간으로, 점검은 끝난 항목 수로. 알 수 없으면 null. */
export function progressOf(run: BuildRun): number | null {
  const check = run.status === 'check' ? run.precheck : run.status === 'post' ? run.postcheck : null;
  if (check) return check.items.length ? check.items.filter((i) => i.status !== 'pending').length / check.items.length : 0;
  if (run.status !== 'running' || !run.expectedSeconds) return null;
  return Math.min(0.99, run.seconds / run.expectedSeconds);
}

/** 업그레이드는 「지금 → 올릴 버전」, 나머지는 그 클러스터의 버전. */
export const k8sText = ({ fromK8s, k8sVersion }: BuildRun['params']) => (fromK8s && k8sVersion ? `${fromK8s} → ${k8sVersion}` : k8sVersion ?? fromK8s);
export const target = (run: Pick<BuildRun, 'kind' | 'params'>) =>
  run.params.nodes?.join(', ') || (run.kind === 'upgrade' && k8sText(run.params)) || run.params.kubesprayVersion;
export const short = (sha: string | null | undefined) => sha?.slice(0, 8) ?? '—';

/** 이 작업이 Git 에 필요한 변경 — 이미 들어 있으면 null. */
export function editFor(kind: BuildKind, params: BuildRun['params'], hosts: BuildHost[]): BuildEditInput | null {
  if (kind === 'upgrade') return { variable: 'kube_version', value: params.k8sVersion };
  if (kind === 'remove_node') return { removeNode: params.nodes?.[0] };
  return hosts.length ? { addNodes: hosts } : null;
}
