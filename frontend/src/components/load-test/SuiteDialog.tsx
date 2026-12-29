// 한 번에 시험 — 할 수 있는 시험을 모두 골라 두고, 못 하는 시험은 사유를 보인다. 대상은 PEP 가 고른다.
import { useState } from 'react';
import { ErrorState, LoadingState, SegTabs, useToast } from '@/components/common';
import { Field, FormDialog, INPUT } from '@/components/cluster-build/Field';
import { duration } from '@/components/cluster-build/buildMeta';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';
import { useBenchOptions, useStartSuite, useSuitePreview } from '@/hooks/useLoadTest';
import { cn, formatApiError } from '@/lib/utils';
import type { BenchKind, BenchLevel, BenchSuite } from '@/types';
import { LEVELS, LEVEL_NAME } from './benchMeta';

export function SuiteDialog({ clusterId, name, onStarted, onClose }: { clusterId: string; name: string; onStarted: (s: BenchSuite) => void; onClose: () => void }) {
  const options = useBenchOptions(clusterId);
  const [level, setLevel] = useState<BenchLevel>('light');
  const [picked, setPicked] = useState<string | null>(null);
  const sc = picked ?? options.data?.storageClasses[0]?.name;
  const plan = useSuitePreview(clusterId, { level, ...(sc ? { storageClass: sc } : {}) });
  const [off, setOff] = useState<ReadonlySet<BenchKind>>(new Set());
  const [confirm, setConfirm] = useState('');
  const start = useStartSuite(clusterId);
  const toast = useToast();
  const chosen = (plan.data ?? []).filter((i) => !i.error && !off.has(i.kind));
  const toggle = (k: BenchKind) => setOff((s) => { const n = new Set(s); if (!n.delete(k)) n.add(k); return n; });
  const failed = options.isError ? options : plan.isError ? plan : null;
  return (
    <FormDialog wide title="한 번에 시험" ok="시작" busy={start.isPending} disabled={chosen.length === 0 || plan.isPlaceholderData || confirm !== name} onClose={onClose}
      onSubmit={() => start.mutate({ level, ...(sc ? { storageClass: sc } : {}), kinds: chosen.map((i) => i.kind), confirm }, { onSuccess: onStarted, onError: (e) => toast.error('시험 시작 실패', formatApiError(e)) })}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="text-sm"><span className="mb-1 block font-semibold">강도</span><SegTabs label="강도" value={level} onChange={setLevel} options={LEVELS.map((l) => [l, LEVEL_NAME[l]] as const)} /></div>
        <Field label="StorageClass"><select className={INPUT} value={sc ?? ''} onChange={(e) => setPicked(e.target.value)}>
          {!sc && <option value="">없음</option>}{options.data?.storageClasses.map((s) => <option key={s.name} value={s.name}>{s.name}{s.default ? ' · 기본' : ''}</option>)}</select></Field>
      </div>
      {failed ? <ErrorState error={failed.error} onRetry={() => void failed.refetch()} /> : !plan.data ? <LoadingState /> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead><tr><th scope="col" className={SHEET_TH}>시험</th><th scope="col" className={SHEET_TH}>대상</th><th scope="col" className={cn(SHEET_TH, 'text-right')}>예상</th></tr></thead>
            <tbody>{plan.data.map((i) => (
              <tr key={i.kind} title={i.impact || undefined}>
                <td className={SHEET_TD}><label className={cn('flex min-h-7 items-center gap-2', i.error ? 'text-muted-foreground' : 'cursor-pointer font-semibold')}>
                  <input type="checkbox" checked={!i.error && !off.has(i.kind)} disabled={!!i.error} onChange={() => toggle(i.kind)} />{i.title}</label></td>
                <td className={cn(SHEET_TD, i.error && 'text-status-warning')}>{i.error ?? i.target}</td>
                <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{i.error ? '—' : duration(i.seconds)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <dl className="detail-section"><dt>예상</dt><dd>약 {duration(chosen.reduce((n, i) => n + i.seconds, 0))}</dd><dt>영향</dt><dd>하나씩 차례로 부하 · 끝나면 지움</dd></dl>
      <Field label="클러스터 이름" hint="실수로 다른 클러스터에 부하를 주지 않게 이름을 그대로 입력합니다"><input className={INPUT} value={confirm} placeholder={name} autoComplete="off" spellCheck={false} onChange={(e) => setConfirm(e.target.value)} /></Field>
    </FormDialog>
  );
}
