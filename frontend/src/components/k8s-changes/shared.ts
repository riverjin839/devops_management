import type { K8sRelationLevel } from '@/types';
import type { ManagerLevel } from '@/types';

/** KIND_MAP 키(plural) → 화면 이름. 목록에 없는 종류는 키 그대로. */
const KIND_LABEL: Record<string, string> = {
  deployments: 'Deployment', statefulsets: 'StatefulSet', daemonsets: 'DaemonSet', replicasets: 'ReplicaSet',
  jobs: 'Job', cronjobs: 'CronJob', pods: 'Pod', services: 'Service', ingresses: 'Ingress',
  configmaps: 'ConfigMap', secrets: 'Secret', horizontalpodautoscalers: 'HPA', poddisruptionbudgets: 'PDB',
  networkpolicies: 'NetworkPolicy', persistentvolumeclaims: 'PVC', serviceaccounts: 'ServiceAccount',
  roles: 'Role', rolebindings: 'RoleBinding', clusterroles: 'ClusterRole', clusterrolebindings: 'ClusterRoleBinding',
  nodes: 'Node', helm: 'Helm',
};
export const kindLabel = (kind: string) => KIND_LABEL[kind] ?? kind;

export const RELATION_LEVEL: Record<K8sRelationLevel, ManagerLevel> = { ok: 'ok', warn: 'warning', crit: 'critical' };

/** 변경 시각 — 오늘이면 시:분, 아니면 월-일 시:분(로컬). */
export function shortTime(iso: string): string {
  const d = new Date(iso);
  const hm = d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
  if (d.toDateString() === new Date().toDateString()) return hm;
  return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${hm}`;
}

export const ACTION_LABEL = { created: '생성', updated: '변경', deleted: '삭제' } as const;
