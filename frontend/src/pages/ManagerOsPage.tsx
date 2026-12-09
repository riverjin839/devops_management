// 노드 OS 서비스 상세(`/manager/os/:clusterId`) — 클러스터 노드 OS 를 하나의 서비스로 본다.
// 노드별 OS·커널·런타임(기준 = 설정, 없으면 노드 다수결) · 파라미터 에이전트 위반·무응답 · 최근 노드 인스펙터 판정,
// 최근 OS 파라미터 변경, OS 커널 파라미터·NIC 서비스 구성 상태, 오른쪽 차트(범위 「노드 OS」 PromQL).
// 실행(인스펙터·파라미터 적용)은 기존 화면으로 보낸다 — 그 화면에 실시간 로그가 있다.
import { CLUSTER_BASE } from '@/lib/clusterHref';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ChevronRight, Monitor, ScanLine, Settings2, Wrench } from 'lucide-react';
import { useToast } from '@/components/common';
import { EmptyState } from '@/components/common/EmptyState';
import { InfoHint } from '@/components/common/InfoHint';
import { PageShell } from '@/components/common/PageShell';
import { PageHeader } from '@/components/common/PageHeader';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { MacCard } from '@/components/ui/MacCard';
import { ChartPanel, ConfigBadge, LevelIcon } from '@/components/manager';
import { BTN, BTN_PRIMARY, SERVICE_NAME, serviceHref, shortKernel, shortOs, shortRuntime } from '@/components/manager/shared';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useManagerOs, useManagerOsCharts, useSaveManagerOs } from '@/hooks/useManager';
import { cn, formatApiError } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import type { ManagerOsDetail, ManagerOsSettings } from '@/types';

const TH = 'whitespace-nowrap border-b border-border bg-secondary/60 px-3 py-1.5 text-left text-xs font-medium text-muted-foreground';
const TD = 'border-b border-border px-3 py-1.5 align-middle';
const INPUT = 'h-8 w-full rounded-xl border border-border bg-card px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const fmtTs = (iso: string | null) => (iso ? new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');

function ago(iso: string | null): string {
  if (!iso) return '—';
  const s = Math.max(0, (Date.now() - new Date(iso.endsWith('Z') || iso.includes('+') ? iso : `${iso}Z`).getTime()) / 1000);
  if (s < 60) return `${Math.round(s)}초 전`;
  if (s < 3600) return `${Math.round(s / 60)}분 전`;
  if (s < 86400) return `${Math.round(s / 3600)}시간 전`;
  return `${Math.round(s / 86400)}일 전`;
}

function OsSettingsDialog({ d, onClose }: { d: ManagerOsDetail; onClose: () => void }) {
  const toast = useToast();
  const save = useSaveManagerOs(d.cluster.id);
  const [v, setV] = useState<Partial<ManagerOsSettings>>({
    baselineOs: d.settings.baselineOs ?? '', baselineKernel: d.settings.baselineKernel ?? '',
    baselineRuntime: d.settings.baselineRuntime ?? '', owner: d.settings.owner ?? '', description: d.settings.description ?? '',
  });
  const set = (k: keyof ManagerOsSettings) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV((x) => ({ ...x, [k]: e.target.value }));
  const field = (k: 'baselineOs' | 'baselineKernel' | 'baselineRuntime', label: string, now: string | null) => (
    <label className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-3 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <input className={INPUT} value={(v[k] as string) ?? ''} onChange={set(k)} placeholder={now ? `비우면 다수결 — ${now}` : '비우면 노드 다수결'} />
    </label>
  );
  const onSave = async () => {
    try {
      await save.mutateAsync(v);
      toast.success('노드 OS 서비스 저장됨');
      onClose();
    } catch (e) {
      toast.error('저장 실패', formatApiError(e));
    }
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !save.isPending) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>노드 OS 서비스 설정</DialogTitle>
          <DialogDescription>노드 값이 기준으로 시작하지 않으면 경고로 본다(앞부분 일치). 비운 기준은 노드 다수결을 쓴다.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3 px-5 py-1">
          {field('baselineOs', '기준 OS', d.baseline.osImage)}
          {field('baselineKernel', '기준 커널', d.baseline.kernel)}
          {field('baselineRuntime', '기준 런타임', d.baseline.runtime)}
          <label className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-3 text-sm">
            <span className="text-muted-foreground">담당자</span>
            <input className={INPUT} value={(v.owner as string) ?? ''} onChange={set('owner')} />
          </label>
          <label className="grid grid-cols-[96px_minmax(0,1fr)] items-start gap-3 text-sm">
            <span className="pt-1.5 text-muted-foreground">설명</span>
            <textarea className="min-h-[52px] rounded-xl border border-border bg-card px-2.5 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              value={(v.description as string) ?? ''} onChange={set('description')} />
          </label>
        </div>
        <DialogFooter>
          <button type="button" className={BTN} onClick={onClose} disabled={save.isPending}>취소</button>
          <button type="button" className={BTN_PRIMARY} onClick={() => void onSave()} disabled={save.isPending}>저장</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ManagerOsPage() {
  const { clusterId } = useParams<{ clusterId: string }>();
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const q = useManagerOs(clusterId);
  const [range, setRange] = useState('1h');
  const charts = useManagerOsCharts(clusterId, range);
  const { canOperate, withHint, ariaWithHint } = useCanOperate(clusterId);
  const [editing, setEditing] = useState(false);
  const d = q.data;

  if (q.isError) return <PageShell density="hub"><EmptyState title="노드 OS 를 읽지 못했습니다" description={formatApiError(q.error)} /></PageShell>;
  if (!d) return <PageShell density="hub"><div className="h-64 animate-pulse rounded-md bg-secondary" /></PageShell>;

  const cid = d.cluster.id;
  const b = d.baseline;
  const baseText = [shortOs(b.osImage), b.kernel && `커널 ${shortKernel(b.kernel)}`, b.runtime && `containerd ${shortRuntime(b.runtime)}`].filter(Boolean).join(' · ');
  const srcHint = (['osImage', 'kernel', 'runtime'] as const).map((k) => `${{ osImage: 'OS', kernel: '커널', runtime: '런타임' }[k]} — ${b.source[k]}`).join('\n');

  return (
    <PageShell density="hub" className="flex flex-col gap-4">
      <nav aria-label="위치" className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
        <Link to="/" className="hover:text-foreground hover:underline">DevOps Manager</Link>
        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        <Link to={`${CLUSTER_BASE}/${cid}/nodes`} className="hover:text-foreground hover:underline">{d.cluster.name}</Link>
        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        <span>노드 OS</span>
      </nav>
      <PageHeader title="노드 OS" icon={Monitor}
        titleExtra={(
          <span className="flex flex-wrap items-center gap-2">
            <LevelIcon level={d.level} />
            {baseText && <span className="rounded-md border border-border px-1.5 text-xs text-muted-foreground">{baseText}</span>}
            <InfoHint label="기준" text={`노드 값과 비교하는 기준\n${srcHint}`} />
            <span className="text-xs text-muted-foreground">
              {[`노드 ${d.nodes.length}`, d.settings.owner && `담당 ${d.settings.owner}`].filter(Boolean).join(' · ')}
            </span>
          </span>
        )}
        actions={(
          <>
            <Link to={`${CLUSTER_BASE}/${cid}/node-inspector`} className={BTN}><ScanLine className="h-4 w-4" aria-hidden="true" />노드 인스펙터</Link>
            <Link to={serviceHref(cid, 'linux')} className={BTN}><Wrench className="h-4 w-4" aria-hidden="true" />OS 파라미터</Link>
            <button type="button" className={BTN} disabled={!canOperate} title={withHint('기준 OS·커널·런타임 · 담당자')}
              aria-label={ariaWithHint('노드 OS 서비스 설정')} onClick={() => setEditing(true)}>
              <Settings2 className="h-4 w-4" aria-hidden="true" />{d.settings.registered ? '설정' : '서비스 등록'}
            </button>
          </>
        )} />

      {d.level !== 'ok' && d.reasons.length > 0 && (
        <div role="status" className={cn('flex items-center gap-2 rounded-md border px-3 py-2 text-sm',
          d.level === 'critical' ? 'border-status-critical/40 bg-status-critical/10' : d.level === 'warning' ? 'border-status-warning/40 bg-status-warning/10' : 'border-border bg-secondary')}>
          <LevelIcon level={d.level} />
          <span>{d.reasons.join(' · ')}</span>
        </div>
      )}

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(320px,460px)]">
        <div className="flex min-w-0 flex-col gap-4">
          <MacCard title="노드" titleExtra={<span className="text-xs tabular-nums text-muted-foreground">{d.nodes.length}</span>}
            actions={d.inspector ? <span className="text-xs text-muted-foreground">인스펙터 #{d.inspector.seq} · {fmtTs(d.inspector.finishedAt)}</span> : undefined}
            bodyPadding="p-0">
            {d.nodes.length === 0 ? <EmptyState compact title={d.error ?? '노드 없음'} /> : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr>
                      <th className={TH} aria-label="상태" /><th className={TH}>노드</th><th className={TH}>OS</th><th className={TH}>커널</th>
                      <th className={TH}>containerd</th><th className={TH}>파라미터</th><th className={TH}>인스펙터</th><th className={TH}>에이전트</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.nodes.map((n) => {
                      const off = (k: 'osImage' | 'kernel' | 'runtime') => !!b[k] && !!n[k] && !String(n[k]).startsWith(String(b[k]));
                      return (
                        <tr key={n.name} className="hover:bg-secondary/40">
                          <td className={`${TD} w-8`} title={n.reasons.join('\n') || '정상'}><LevelIcon level={n.level} /></td>
                          <td className={`${TD} whitespace-nowrap`}>
                            {n.name}
                            {n.roles.length > 0 && <span className="ml-1.5 text-xs text-muted-foreground">{n.roles.join(',')}</span>}
                            {!n.ready && <span className="ml-1.5 text-xs text-status-critical">NotReady</span>}
                          </td>
                          <td className={cn(TD, 'whitespace-nowrap', off('osImage') && 'text-status-warning')} title={n.osImage ?? undefined}>{shortOs(n.osImage) ?? '—'}</td>
                          <td className={cn(TD, 'whitespace-nowrap tabular-nums', off('kernel') && 'text-status-warning')} title={n.kernel ?? undefined}>{shortKernel(n.kernel) ?? '—'}</td>
                          <td className={cn(TD, 'whitespace-nowrap tabular-nums', off('runtime') && 'text-status-warning')} title={n.runtime ?? undefined}>{shortRuntime(n.runtime) ?? '—'}</td>
                          <td className={`${TD} tabular-nums`}>{n.agent ? (n.agent.violations ? <ConfigBadge n={n.agent.violations} /> : '0') : '—'}</td>
                          <td className={`${TD} whitespace-nowrap`}>
                            {!n.inspector ? (d.inspector ? '통과' : '—') : n.inspector.fail ? <span className="text-status-critical">실패 {n.inspector.fail}</span>
                              : <span className="text-status-warning">경고 {n.inspector.warn}</span>}
                          </td>
                          <td className={cn(TD, 'whitespace-nowrap tabular-nums', n.agent?.state === 'offline' && 'text-status-warning')}
                            title={n.agent?.error ?? undefined}>
                            {n.agent ? ago(n.agent.lastSeenAt) : '에이전트 없음'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </MacCard>

          <MacCard title="서비스 구성" bodyPadding="p-0">
            <table className="w-full border-collapse text-sm">
              <tbody>
                {d.services.map((s) => (
                  <tr key={s.key} className="hover:bg-secondary/40">
                    <td className={`${TD} w-8`}><LevelIcon level={s.level} /></td>
                    <td className={`${TD} whitespace-nowrap`}>
                      <Link to={serviceHref(cid, s.key)} className="text-foreground hover:text-primary hover:underline">{SERVICE_NAME[s.key] ?? s.key}</Link>
                    </td>
                    <td className={`${TD} text-muted-foreground`}>{s.reasons.join(' · ')}</td>
                    <td className={`${TD} w-12 text-right`}><ConfigBadge n={s.driftNodes} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </MacCard>

          <MacCard title="최근 OS 파라미터 변경" bodyPadding="p-0">
            {d.changes.length === 0 ? <EmptyState compact title="변경 없음" /> : (
              <table className="w-full border-collapse text-sm">
                <tbody>
                  {d.changes.map((c, i) => (
                    <tr key={i} className="hover:bg-secondary/40">
                      <td className={`${TD} whitespace-nowrap`}>{c.node}</td>
                      <td className={`${TD} font-mono text-xs`}>{c.param}</td>
                      <td className={`${TD} tabular-nums`}>{c.old ?? '—'} → {c.new ?? '—'}</td>
                      <td className={`${TD} whitespace-nowrap text-right text-xs tabular-nums text-muted-foreground`}>{fmtTs(c.at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </MacCard>
          {d.settings.description && <p className="text-sm text-muted-foreground">{d.settings.description}</p>}
        </div>
        <ChartPanel data={charts.data} isLoading={charts.isLoading} isError={charts.isError} range={range} onRange={setRange}
          isAdmin={isAdmin} scope="os" narrow />
      </div>
      {editing && <OsSettingsDialog d={d} onClose={() => setEditing(false)} />}
    </PageShell>
  );
}
