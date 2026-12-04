import type { ManagerCluster, ManagerLevel } from '@/types';

export const LEVEL_RANK: Record<ManagerLevel, number> = { critical: 0, unknown: 1, warning: 2, ok: 3 };
export const LEVEL_LABEL: Record<ManagerLevel, string> = { ok: '정상', warning: '경고', critical: '위험', unknown: '알 수 없음' };

export const BTN = 'inline-flex h-8 items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-sm text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';
export const BTN_PRIMARY = 'inline-flex h-8 items-center gap-1.5 rounded-xl bg-primary px-3 text-sm text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';

export function sortClusters(list: ManagerCluster[]): ManagerCluster[] {
  return [...list].sort((a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level] || a.name.localeCompare(b.name));
}

/** 서비스 이름 표시 — 키 그대로(kube-apiserver…), LINUX 는 「OS 커널 파라미터」. */
export const SERVICE_NAME: Record<string, string> = { linux: 'OS 커널 파라미터', nic: 'NIC' };
export const SERVICE_SHORT: Record<string, string> = {
  'kube-apiserver': 'API', etcd: 'etcd', 'kube-controller-manager': 'CM', 'kube-scheduler': 'SCH',
  kubelet: 'kubelet', containerd: 'ctrd', cilium: 'cilium',
};

export const serviceHref = (clusterId: string, key: string) => `/k8s/${clusterId}/services?service=${encodeURIComponent(key)}`;

export interface IssueRow { level: ManagerLevel; cluster: string; target: string; text: string; to: string }

export function collectIssues(clusters: ManagerCluster[]): IssueRow[] {
  const out: IssueRow[] = [];
  for (const c of clusters) {
    for (const p of c.problems) out.push({ level: 'unknown', cluster: c.name, target: '클러스터', text: p, to: '/cluster-manage' });
    if (c.alarms.critical + c.alarms.warning > 0) {
      out.push({ level: c.alarms.critical ? 'critical' : 'warning', cluster: c.name, target: '알람',
        text: `열린 알람 — 위험 ${c.alarms.critical} · 경고 ${c.alarms.warning}`, to: `/alerts?cluster=${c.id}` });
    }
    for (const s of [...(c.hasKubeconfig ? c.k8s.services : []), ...c.os.services]) {
      if (s.level === 'ok') continue;
      out.push({ level: s.level, cluster: c.name, target: SERVICE_NAME[s.key] ?? s.key, text: s.reasons.join(' · ') || '상태 확인 필요', to: serviceHref(c.id, s.key) });
    }
    const insp = c.os.inspector;
    if (insp && insp.level !== 'ok') {
      out.push({ level: insp.level, cluster: c.name, target: '노드 인스펙터', text: `#${insp.seq} 실패 ${insp.fail} · 경고 ${insp.warn}`, to: `/k8s/${c.id}/node-inspector` });
    }
    for (const p of c.checks.problems) {
      out.push({ level: p.status === 'critical' ? 'critical' : 'warning', cluster: c.name, target: '점검', text: p.message ? `${p.name} — ${p.message}` : p.name, to: `/k8s/${c.id}/checks` });
    }
  }
  return out.sort((a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level]);
}

