// 노드 OS 카드 — 클러스터 화면 상태 탭(`/manager/clusters/:id/status#os`)의 한 카드.
// 2026-12-09 별도 화면이던 `/manager/os/:clusterId`(ManagerOsPage)를 흡수했다 — 옛 주소는 App.tsx 가 넘긴다.
// 클러스터 노드 OS 를 하나의 서비스로 본다: 기준(설정, 없으면 노드 다수결) · 기준 벗어난 노드 · 전체 노드(접힘)
// · OS 커널 파라미터·NIC 서비스 구성 상태 · 최근 OS 파라미터 변경. 조회만 한다 — 실행(인스펙터·파라미터 적용)은
// 실시간 로그가 있는 기존 화면으로 보낸다.
import { CLUSTER_BASE } from '@/lib/clusterHref';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronRight, ScanLine, Settings2, Wrench } from 'lucide-react';
import { useToast } from '@/components/common';
import { EmptyState } from '@/components/common/EmptyState';
import { InfoHint } from '@/components/common/InfoHint';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { MacCard } from '@/components/ui/MacCard';
import { fieldClass } from '@/components/ui/input';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useManagerOs, useSaveManagerOs } from '@/hooks/useManager';
import { cn, formatApiError } from '@/lib/utils';
import type { ManagerOsDetail, ManagerOsSettings } from '@/types';
import { ConfigBadge, LevelIcon } from './badges';
import { BTN, BTN_PRIMARY, SERVICE_NAME, serviceHref, shortKernel, shortOs, shortRuntime } from './shared';

const TH = 'whitespace-nowrap border-b border-border bg-secondary/60 px-3 py-1.5 text-left text-xs font-medium text-muted-foreground';
const TD = 'border-b border-border px-3 py-1.5 align-middle';
const INPUT = cn(fieldClass, 'h-8 w-full px-2.5 text-sm');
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
            <textarea className={cn(fieldClass, 'min-h-[52px] px-2.5 py-1.5 text-sm')}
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

const LINK_BTN = 'inline-flex h-7 items-center gap-1 rounded-xl px-2 text-xs text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40';

function NodeTable({ d, nodes }: { d: ManagerOsDetail; nodes: ManagerOsDetail['nodes'] }) {
  const b = d.baseline;
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr>
            <th className={TH} aria-label="상태" /><th className={TH}>노드</th><th className={TH}>OS</th><th className={TH}>커널</th>
            <th className={TH}>containerd</th><th className={TH}>파라미터</th><th className={TH}>인스펙터</th><th className={TH}>에이전트</th>
          </tr>
        </thead>
        <tbody>
          {nodes.map((n) => {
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
  );
}

/** 상태 탭의 노드 OS 카드 — `id="os"` 로 옛 `/manager/os/:id` 링크가 이 카드로 스크롤한다. */
export function ManagerOsCard({ clusterId }: { clusterId: string }) {
  const q = useManagerOs(clusterId);
  const { canOperate, withHint, ariaWithHint } = useCanOperate(clusterId);
  const [editing, setEditing] = useState(false);
  const [allNodes, setAllNodes] = useState(false);
  const d = q.data;

  const actions = (
    <span className="flex items-center gap-0.5">
      <Link to={`${CLUSTER_BASE}/${clusterId}/inspector?scope=node`} className={LINK_BTN} title="K8S 인스펙터 ▸ 노드 검사"><ScanLine className="h-3.5 w-3.5" aria-hidden="true" />인스펙터</Link>
      <Link to={serviceHref(clusterId, 'linux')} className={LINK_BTN} title="OS 파라미터 — 서비스 구성 LINUX(OS)"><Wrench className="h-3.5 w-3.5" aria-hidden="true" />OS 파라미터</Link>
      <button type="button" className={LINK_BTN} disabled={!d || !canOperate} title={withHint('기준 OS·커널·런타임 · 담당자')}
        aria-label={ariaWithHint('노드 OS 기준 편집')} onClick={() => setEditing(true)}>
        <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />{d && !d.settings.registered ? '서비스 등록' : '기준 편집'}
      </button>
    </span>
  );

  if (q.isError) {
    return <MacCard title="노드 OS" actions={actions}><EmptyState compact title="노드 OS 를 읽지 못했습니다" description={formatApiError(q.error)} /></MacCard>;
  }
  if (!d) return <MacCard title="노드 OS" actions={actions}><div className="h-24 animate-pulse rounded-md bg-secondary" /></MacCard>;

  const b = d.baseline;
  const baseText = [shortOs(b.osImage), b.kernel && `커널 ${shortKernel(b.kernel)}`, b.runtime && `containerd ${shortRuntime(b.runtime)}`].filter(Boolean).join(' · ');
  const srcHint = (['osImage', 'kernel', 'runtime'] as const).map((k) => `${{ osImage: 'OS', kernel: '커널', runtime: '런타임' }[k]} — ${b.source[k]}`).join('\n');
  const offNodes = d.nodes.filter((n) => n.level !== 'ok');
  const badServices = d.services.filter((s) => s.level !== 'ok');

  return (
    <MacCard title="노드 OS" bodyPadding="p-0" actions={actions}
      titleExtra={(
        <span className="flex min-w-0 items-center gap-1.5">
          <LevelIcon level={d.level} />
          <span className="truncate text-xs text-muted-foreground" title={d.settings.description ?? undefined}>
            {[baseText || '기준 없음', d.settings.owner && `담당 ${d.settings.owner}`].filter(Boolean).join(' · ')}
          </span>
          <InfoHint label="기준" text={`노드 값과 비교하는 기준\n${srcHint}`} />
        </span>
      )}>
      {d.level !== 'ok' && d.reasons.length > 0 && (
        <div className="flex items-center gap-2 border-b border-border px-3 py-1.5 text-sm"><LevelIcon level={d.level} />{d.reasons.join(' · ')}</div>
      )}
      {d.nodes.length === 0 ? <EmptyState compact title={d.error ?? '노드 없음'} /> : (
        <>
          {offNodes.length > 0 && !allNodes && <NodeTable d={d} nodes={offNodes} />}
          {allNodes && <NodeTable d={d} nodes={d.nodes} />}
          <button type="button" onClick={() => setAllNodes((v) => !v)} aria-expanded={allNodes}
            className="flex w-full items-center gap-1.5 border-b border-border px-3 py-1.5 text-left text-xs text-muted-foreground hover:bg-secondary/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {allNodes ? <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" /> : <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />}
            전체 노드 <span className="tabular-nums">{d.nodes.length}</span>
            {d.inspector && <span className="ml-auto">인스펙터 #{d.inspector.seq} · {fmtTs(d.inspector.finishedAt)}</span>}
          </button>
        </>
      )}
      {badServices.length > 0 && (
        <table className="w-full border-collapse text-sm">
          <tbody>
            {badServices.map((s) => (
              <tr key={s.key} className="hover:bg-secondary/40">
                <td className={`${TD} w-8`}><LevelIcon level={s.level} /></td>
                <td className={`${TD} whitespace-nowrap`}>
                  <Link to={serviceHref(clusterId, s.key)} className="text-foreground hover:text-primary hover:underline">{SERVICE_NAME[s.key] ?? s.key}</Link>
                </td>
                <td className={`${TD} text-muted-foreground`}>{s.reasons.join(' · ')}</td>
                <td className={`${TD} w-12 text-right`}><ConfigBadge n={s.driftNodes} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {d.changes.length > 0 && (
        <table className="w-full border-collapse text-sm">
          <caption className="border-b border-border px-3 py-1.5 text-left text-xs text-muted-foreground">최근 OS 파라미터 변경</caption>
          <tbody>
            {d.changes.slice(0, 5).map((c, i) => (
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
      {editing && <OsSettingsDialog d={d} onClose={() => setEditing(false)} />}
    </MacCard>
  );
}
