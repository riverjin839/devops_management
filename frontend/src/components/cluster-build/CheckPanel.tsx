// 점검 결과 — 막는 항목(조치 필요)을 먼저, 그 아래 왼쪽 항목 · 오른쪽 노드별 결과. 결과의 원본은 K8S 인스펙터 실행이다.
import { useState } from 'react';
import { ScanSearch } from 'lucide-react';
import { Link } from 'react-router-dom';
import { EmptyState, useToast } from '@/components/common';
import { MacCard } from '@/components/ui/MacCard';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';
import { BTN } from '@/components/manager/shared';
import { useBuildAction } from '@/hooks/useClusterBuild';
import { clusterHref } from '@/lib/clusterHref';
import { cn, formatApiError, formatDateTime, formatNumber } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import type { BuildCheck, BuildCheckItem, BuildRun } from '@/types';
import { StepDot } from './BuildStepper';
import { Field, FormDialog, INPUT } from './Field';
import { ITEM_TEXT, blockers, itemBad } from './buildMeta';

const tone = (status: string, waived?: unknown) => (waived || status === 'pass' || status === 'na' || status === 'pending' ? '' : status === 'warn' ? 'text-status-warning' : 'text-status-critical');

function WaiveDialog({ run, item, onClose }: { run: BuildRun; item: BuildCheckItem; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const act = useBuildAction(run.clusterId!, run.id);
  const toast = useToast();
  return (
    <FormDialog title={`예외 — ${item.title}`} ok="예외로 통과" busy={act.isPending} disabled={reason.trim().length < 2} onClose={onClose}
      onSubmit={() => act.mutate({ action: 'waive', body: { key: item.key, reason: reason.trim() } }, { onSuccess: onClose, onError: (e) => toast.error('예외 처리 실패', formatApiError(e)) })}>
      <p className="text-sm text-status-critical">{item.value}</p>
      <Field label="사유" hint="이력에 남습니다"><input className={INPUT} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </FormDialog>
  );
}

export function CheckPanel({ run, check, title, canWaive }: { run: BuildRun; check: BuildCheck; title: string; canWaive: boolean }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [waive, setWaive] = useState<BuildCheckItem | null>(null);
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const { items } = check;
  const stop = blockers(items);
  const doing = check.running ? items.findIndex((i) => i.status === 'pending') : -1;
  const sel = items.find((i) => i.key === picked) ?? stop[0] ?? (doing >= 0 ? items[doing] : items.find(itemBad) ?? items[0]);
  return (
    <>
      {stop.length > 0 && !check.running && (
        <MacCard title="조치 필요" titleExtra={<span className="text-xs tabular-nums text-muted-foreground">{formatNumber(stop.length)}개</span>} bodyPadding="p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead><tr><th scope="col" className={SHEET_TH}>점검</th><th scope="col" className={SHEET_TH}>대상</th><th scope="col" className={SHEET_TH}>사유</th><th scope="col" className={SHEET_TH}>조치</th><th scope="col" className={cn(SHEET_TH, 'w-20')}><span className="sr-only">동작</span></th></tr></thead>
              <tbody>
                {stop.map((i) => {
                  const bad = i.nodes.filter((n) => n.status === 'fail' || n.status === 'error');
                  return (
                    <tr key={i.key}>
                      <td className={SHEET_TD}>{i.title}</td>
                      <td className={cn(SHEET_TD, 'max-w-48 truncate')} title={bad.map((n) => n.name).join(', ')}>{bad.length ? `${bad[0].name}${bad.length > 1 ? ` 외 ${formatNumber(bad.length - 1)}` : ''}` : '클러스터'}</td>
                      <td className={cn(SHEET_TD, 'text-status-critical')}>{bad[0]?.value || i.value}{i.want && bad.length > 0 && ` · 기준 ${i.want}`}</td>
                      <td className={cn(SHEET_TD, 'max-w-72')}>{i.key === 'build.maintenance' ? <Link className="text-primary hover:underline" to={clusterHref(run.clusterId!, 'nodes')}>{i.fix}</Link> : i.fix || '—'}</td>
                      <td className={cn(SHEET_TD, 'text-right')}>
                        {canWaive && <button type="button" className={cn(BTN, 'h-7')} disabled={!isAdmin} title={isAdmin ? '사유를 남기고 통과' : '관리자만 예외로 넘길 수 있습니다'} onClick={() => setWaive(i)}>예외</button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </MacCard>
      )}
      <MacCard title={title} titleExtra={<span className="text-xs tabular-nums text-muted-foreground">{check.running ? '점검 중' : formatDateTime(`${check.at}Z`)}</span>} bodyPadding="p-0"
        actions={run.clusterId && <Link className={BTN} to={clusterHref(run.clusterId, 'inspector')}><ScanSearch className="h-4 w-4" aria-hidden />인스펙터</Link>}>
        {items.length === 0 ? <EmptyState compact title={check.running ? '점검 준비 중' : '결과 없음'} /> : (
          <div className="grid lg:grid-cols-[18rem_minmax(0,1fr)]">
            <ol aria-label="점검 항목" className="max-h-[32rem] overflow-y-auto border-b border-border p-2 lg:border-b-0 lg:border-r">
              {items.map((i, n) => {
                const bad = itemBad(i);
                const mark = bad ? 'fail' : i.status === 'pending' ? (n === doing ? 'now' : 'wait') : 'done';
                return (
                  <li key={i.key}>
                    <button type="button" aria-pressed={sel?.key === i.key} onClick={() => setPicked(i.key)}
                      className={cn('flex w-full items-center gap-2.5 rounded-xl px-2 py-1 text-left text-sm hover:bg-row-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', sel?.key === i.key && 'bg-row-hover font-semibold')}>
                      <StepDot small mark={mark} no={n + 1} />
                      <span className={cn('min-w-0 flex-1 truncate', mark === 'wait' && 'text-muted-foreground')}>{i.title}</span>
                      {i.status !== 'pass' && i.status !== 'pending' && <span className={cn('flex-none text-xs', tone(i.status, i.waived) || 'text-muted-foreground')}>{i.waived ? '예외' : ITEM_TEXT[i.status] ?? i.status}</span>}
                    </button>
                  </li>
                );
              })}
            </ol>
            {sel && (
              <div className="min-w-0">
                <p className={cn('px-4 py-3 text-sm', tone(sel.status, sel.waived))}>{sel.value || ITEM_TEXT[sel.status]}
                  {sel.waived && <span className="block text-xs text-muted-foreground">{sel.waived.by} · {sel.waived.reason}</span>}</p>
                {sel.nodes.length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead><tr><th scope="col" className={SHEET_TH}>대상</th><th scope="col" className={SHEET_TH}>결과</th></tr></thead>
                      <tbody>{[...sel.nodes].sort((a, b) => Number(b.status === 'fail') - Number(a.status === 'fail')).map((n) => (
                        <tr key={n.name}><td className={SHEET_TD}>{n.name}</td><td className={cn(SHEET_TD, tone(n.status))}>{n.value || ITEM_TEXT[n.status] || n.status}</td></tr>
                      ))}</tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </MacCard>
      {waive && <WaiveDialog run={run} item={waive} onClose={() => setWaive(null)} />}
    </>
  );
}
