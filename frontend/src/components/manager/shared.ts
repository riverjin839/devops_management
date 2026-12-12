import { CLUSTER_BASE } from '@/lib/clusterHref';
import type { ManagerAlarmItem, ManagerCluster, ManagerDevopsKind, ManagerDevopsRow, ManagerLevel } from '@/types';

export const LEVEL_RANK: Record<ManagerLevel, number> = { critical: 0, unknown: 1, warning: 2, ok: 3 };
export const LEVEL_LABEL: Record<ManagerLevel, string> = { ok: '정상', warning: '경고', critical: '위험', unknown: '알 수 없음' };

export const BTN = 'inline-flex h-8 items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-sm text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';
export const BTN_PRIMARY = 'inline-flex h-8 items-center gap-1.5 rounded-xl bg-primary px-3 text-sm text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';
/** 시트(엑셀형 표) 머리글·칸 — DESIGN_SYSTEM §12.12.4. Manager 화면 표와 같은 밀도. */
export const SHEET_TH = 'whitespace-nowrap border-b border-border bg-secondary/60 px-3 py-1.5 text-left text-xs font-medium text-muted-foreground';
export const SHEET_TD = 'border-b border-border px-3 py-1.5 align-middle';

export function sortClusters(list: ManagerCluster[]): ManagerCluster[] {
  return [...list].sort((a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level] || a.name.localeCompare(b.name));
}

/** 서비스 이름 표시 — 키 그대로(kube-apiserver…), LINUX 는 「OS 커널 파라미터」. */
export const SERVICE_NAME: Record<string, string> = { linux: 'OS 커널 파라미터', nic: 'NIC' };
export const SERVICE_SHORT: Record<string, string> = {
  'kube-apiserver': 'API', etcd: 'etcd', 'kube-controller-manager': 'CM', 'kube-scheduler': 'SCH',
  kubelet: 'kubelet', containerd: 'ctrd', cilium: 'cilium',
};

export const serviceHref = (clusterId: string, key: string) => `${CLUSTER_BASE}/${clusterId}/services?service=${encodeURIComponent(key)}`;
export const appHref = (appId: string) => `/manager/apps/${appId}`;
/** 노드 OS — 클러스터 화면 상태 탭의 노드 OS 카드(옛 `/manager/os/:id` 화면, 2026-12-09 흡수). */
export const osHref = (clusterId: string) => `${CLUSTER_BASE}/${clusterId}/status#os`;

/** 알람 인박스 — 클러스터 + 검색어(alertname·summary·resource·namespace 부분 일치, `routers/observability.py`). */
export const alarmHref = (clusterId: string | null, q?: string | null) => {
  const sp = new URLSearchParams();
  if (clusterId) sp.set('cluster', clusterId);
  if (q) sp.set('q', q);
  const qs = sp.toString();
  return qs ? `/alerts?${qs}` : '/alerts';
};

/** 알람에서 생긴 사유 — 서비스 `judge()`(「critical 알람 N건」·「warning 알람 N건」)·앱 `evaluate_app()`(「열린 알람 N건」).
 *  알람은 「열린 알람」 한 곳에서 세므로 서비스·앱 문제 줄에서는 뺀다(중복 방지). */
const ALARM_REASON_RE = /^(critical |warning |열린 )?알람 \d+건$/;
export const nonAlarmReasons = (reasons: string[]) => reasons.filter((r) => !ALARM_REASON_RE.test(r));

/** 알람이 난 서비스·앱 — 이름과 그 화면. */
export function alarmOwner(clusterId: string, a: ManagerAlarmItem): { label: string; to: string } | null {
  if (!a.owner) return null;
  if (a.owner.kind === 'app') return { label: a.owner.name, to: appHref(a.owner.id) };
  return { label: SERVICE_NAME[a.owner.key] ?? a.owner.key, to: serviceHref(clusterId, a.owner.key) };
}
/** 알람 대상 — 리소스(파드·노드·인스턴스) 또는 네임스페이스. */
export const alarmTarget = (a: ManagerAlarmItem) => a.resource || a.namespace || '';

export interface IssueRow { level: ManagerLevel; cluster: string; target: string; text: string; to: string }

/** ``alarms: false`` — 알람 줄을 빼고(같은 화면에 열린 알람 카드가 따로 있을 때) 서비스·앱의 알람 외 문제만. */
export function collectIssues(clusters: ManagerCluster[], opts: { alarms?: boolean } = {}): IssueRow[] {
  const withAlarms = opts.alarms ?? true;
  const out: IssueRow[] = [];
  for (const c of clusters) {
    for (const p of c.problems) out.push({ level: 'unknown', cluster: c.name, target: '클러스터', text: p, to: '/cluster-manage' });
    // 알람 — 알람 한 건 = 한 줄(이름·귀속·대상), 목록에 못 실린 나머지는 「그 밖 N건」 한 줄.
    const items = withAlarms ? c.alarms.items ?? [] : [];
    for (const a of items) {
      const owner = alarmOwner(c.id, a);
      out.push({ level: a.severity, cluster: c.name, target: a.alertname,
        text: ['알람', owner?.label, alarmTarget(a), a.summary].filter(Boolean).join(' · '), to: alarmHref(c.id, a.alertname) });
    }
    const rest = c.alarms.critical + c.alarms.warning - items.length;
    if (withAlarms && rest > 0) {
      out.push({ level: c.alarms.critical > items.filter((a) => a.severity === 'critical').length ? 'critical' : 'warning',
        cluster: c.name, target: '알람', text: `그 밖 열린 알람 ${rest}건`, to: alarmHref(c.id) });
    }
    for (const a of c.apps.items) {
      const why = nonAlarmReasons(a.reasons);
      if (a.level === 'ok' || (!why.length && a.alerts.critical + a.alerts.warning > 0)) continue;
      out.push({ level: a.level, cluster: c.name, target: `${a.name} (${a.namespace})`, text: why.join(' · ') || '상태 확인 필요', to: appHref(a.id) });
    }
    if (c.hasKubeconfig && c.os.level !== 'ok') {
      const own = c.os.reasons.filter((r) => !c.os.services.some((s) => s.reasons.includes(r)) && !r.startsWith('노드 인스펙터'));
      if (own.length) out.push({ level: c.os.level, cluster: c.name, target: '노드 OS', text: own.join(' · '), to: osHref(c.id) });
    }
    for (const s of [...(c.hasKubeconfig ? c.k8s.services : []), ...c.os.services]) {
      const why = nonAlarmReasons(s.reasons);
      if (s.level === 'ok' || (!why.length && s.alerts > 0)) continue;
      out.push({ level: s.level, cluster: c.name, target: SERVICE_NAME[s.key] ?? s.key, text: why.join(' · ') || '상태 확인 필요', to: serviceHref(c.id, s.key) });
    }
    const insp = c.os.inspector;
    if (insp && insp.level !== 'ok') {
      out.push({ level: insp.level, cluster: c.name, target: '노드 검사', text: `#${insp.seq} 실패 ${insp.fail} · 경고 ${insp.warn}`, to: `${CLUSTER_BASE}/${c.id}/inspector?scope=node` });
    }
    for (const p of c.checks.problems) {
      out.push({ level: p.status === 'critical' ? 'critical' : 'warning', cluster: c.name, target: '점검', text: p.message ? `${p.name} — ${p.message}` : p.name, to: `${CLUSTER_BASE}/${c.id}/checks` });
    }
  }
  return out.sort((a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level]);
}


/** `Rocky Linux 9.4 (Blue Onyx)` → `Rocky Linux 9.4` — 표 한 칸에 들어가게(전체 값은 title 로). */
export const shortOs = (v: string | null | undefined) => (v ? v.replace(/\s*\(.*\)\s*$/, '').trim() : v ?? null);
/** `5.14.0-427.el9_4.x86_64` → `5.14.0-427`. */
export const shortKernel = (v: string | null | undefined) => (v ? (/^\d+\.\d+\.\d+(?:-\d+)?/.exec(v)?.[0] ?? v) : v ?? null);
/** `containerd://1.7.20` → `1.7.20`. */
export const shortRuntime = (v: string | null | undefined) => (v ? v.replace(/^containerd:\/\//, '') : v ?? null);

// ── DevOps 관리 서비스 ──
export const DEVOPS_KINDS: { key: ManagerDevopsKind; label: string; short: string; hostKinds: ('k8s' | 'podman' | 'external')[] }[] = [
  { key: 'jenkins', label: 'Jenkins', short: 'Jenkins', hostKinds: ['k8s', 'podman', 'external'] },
  { key: 'argocd', label: 'ArgoCD', short: 'ArgoCD', hostKinds: ['k8s'] },
  { key: 'keycloak', label: 'Keycloak', short: 'Keycloak', hostKinds: ['k8s', 'podman', 'external'] },
  { key: 'isilon', label: 'Isilon NAS', short: 'Isilon', hostKinds: [] },
  { key: 'nexus', label: 'Nexus Private Registry', short: 'Nexus', hostKinds: ['podman', 'k8s', 'external'] },
];
export const devopsKind = (k: ManagerDevopsKind) => DEVOPS_KINDS.find((x) => x.key === k) ?? DEVOPS_KINDS[0];
export const devopsHref = (kind: ManagerDevopsKind, id: string) => `/manager/devops/${kind}/${id}`;

export function collectDevopsIssues(items: ManagerDevopsRow[]): IssueRow[] {
  return items.filter((s) => s.level !== 'ok').map((s) => ({
    level: s.level, cluster: 'DevOps', target: `${s.name} (${devopsKind(s.kind).short})`,
    text: s.reasons.join(' · ') || (s.alerts.critical + s.alerts.warning ? `열린 알람 ${s.alerts.critical + s.alerts.warning}` : '상태 확인 필요'),
    to: devopsHref(s.kind, s.id),
  }));
}

/** 클러스터 문제 + DevOps 관리 서비스 문제(위치 「DevOps」) — 「모든 문제」 탭. */
export function allIssues(clusters: ManagerCluster[], devops: ManagerDevopsRow[]): IssueRow[] {
  return [...collectIssues(clusters), ...collectDevopsIssues(devops)].sort((a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level]);
}
