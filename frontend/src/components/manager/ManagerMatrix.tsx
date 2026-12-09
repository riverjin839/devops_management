// 서비스 매트릭스 — 클러스터 × (K8S 서비스 · 노드 OS · 앱 서비스 · 점검 · 알람). 정상 칸은 비우고 문제 칸만 색·아이콘.
// 앱 서비스 칸은 「정상/전체」 수.
import { CLUSTER_BASE } from '@/lib/clusterHref';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';
import type { ManagerCluster, ManagerLevel } from '@/types';
import { LevelIcon } from './badges';
import { LEVEL_LABEL, SERVICE_SHORT, appHref, osHref, serviceHref, sortClusters } from './shared';

const CELL: Record<ManagerLevel, string> = {
  ok: '',
  warning: 'bg-status-warning/15',
  critical: 'bg-status-critical/15',
  unknown: 'bg-secondary',
};

function Cell({ level, to, title, children }: { level: ManagerLevel; to: string; title: string; children?: React.ReactNode }) {
  return (
    <td className={cn('relative h-8 min-w-[44px] border-b border-l border-border p-0 text-center', CELL[level])}>
      <Link to={to} title={title} aria-label={title}
        className="flex h-8 w-full items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        {level !== 'ok' && <LevelIcon level={level} className="h-3.5 w-3.5" />}
        {children}
      </Link>
    </td>
  );
}

export function ManagerMatrix({ clusters }: { clusters: ManagerCluster[] }) {
  const keys = clusters.find((c) => c.k8s.services.length)?.k8s.services.map((s) => s.key) ?? [];
  return (
    <div className="overflow-x-auto rounded-md border border-border bg-card">
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="bg-secondary/60 text-muted-foreground">
            <th rowSpan={2} className="border-b border-border px-3 py-1.5 text-left font-medium">클러스터</th>
            <th colSpan={keys.length} className="border-b border-l border-border py-1 font-medium">K8S</th>
            <th rowSpan={2} className="border-b border-l-2 border-border px-2 font-medium">노드 OS</th>
            <th rowSpan={2} className="border-b border-l border-border px-2 font-medium">앱 서비스</th>
            <th rowSpan={2} className="border-b border-l border-border px-2 font-medium">점검</th>
            <th rowSpan={2} className="border-b border-l border-border px-2 font-medium">알람</th>
          </tr>
          <tr className="bg-secondary/60 text-muted-foreground">
            {keys.map((k) => <th key={k} title={k} className="border-b border-l border-border px-1.5 py-1 font-medium">{SERVICE_SHORT[k] ?? k}</th>)}
          </tr>
        </thead>
        <tbody>
          {sortClusters(clusters).map((c) => {
            const svc = new Map(c.k8s.services.map((s) => [s.key, s]));
            const alarmN = c.alarms.critical + c.alarms.warning;
            return (
              <tr key={c.id}>
                <th scope="row" className="whitespace-nowrap border-b border-border px-3 text-left font-semibold">
                  <Link to={`${CLUSTER_BASE}/${c.id}/status`} className="text-primary hover:underline">{c.name}</Link>
                </th>
                {keys.map((k) => {
                  const s = svc.get(k);
                  const lv: ManagerLevel = !c.hasKubeconfig ? 'unknown' : s?.level ?? 'unknown';
                  return (
                    <Cell key={k} level={lv} to={serviceHref(c.id, k)}
                      title={`${c.name} · ${k} — ${s?.reasons.join(' · ') || LEVEL_LABEL[lv]}`}>
                      {s && s.driftNodes > 0 && <i className="absolute right-0.5 top-0 text-xs font-semibold leading-none not-italic text-status-warning">{s.driftNodes}</i>}
                    </Cell>
                  );
                })}
                <Cell level={c.os.level} to={osHref(c.id)} title={`${c.name} · 노드 OS — ${c.os.reasons.join(' · ') || LEVEL_LABEL[c.os.level]}`} />
                <Cell level={c.apps.items.length ? c.apps.level : 'ok'} to={(() => { const a = c.apps.items.find((x) => x.level !== 'ok') ?? c.apps.items[0]; return a ? appHref(a.id) : '/'; })()}
                  title={`${c.name} · 앱 서비스 — ${c.apps.items.filter((a) => a.level !== 'ok').map((a) => `${a.name}: ${a.reasons.join(', ')}`).join(' · ') || (c.apps.items.length ? '정상' : '등록 없음')}`}>
                  <span className={cn('ml-1 tabular-nums', c.apps.items.length ? 'text-foreground' : 'text-muted-foreground')}>
                    {c.apps.items.length ? `${c.apps.items.filter((a) => a.level === 'ok').length}/${c.apps.items.length}` : '—'}
                  </span>
                </Cell>
                <Cell level={c.checks.level} to={`${CLUSTER_BASE}/${c.id}/checks`}
                  title={`${c.name} · 점검 — 위험 ${c.checks.critical} · 경고 ${c.checks.warning}`} />
                <Cell level={c.alarms.critical ? 'critical' : c.alarms.warning ? 'warning' : 'ok'} to={`/alerts?cluster=${c.id}`}
                  title={`${c.name} · 알람 — 위험 ${c.alarms.critical} · 경고 ${c.alarms.warning}`}>
                  {alarmN > 0 && <span className="sr-only">{alarmN}</span>}
                </Cell>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
