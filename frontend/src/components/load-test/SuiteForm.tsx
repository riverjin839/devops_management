// 한 번에 테스트의 고르기 — 할 수 있는 테스트를 모두 골라 두고, 못 하는 테스트는 사유를 보인다. 대상은 PEP 가 고른다.
// 창(`SuiteDialog`)과 신규 구축의 마지막 단계(`AfterBuild`)가 함께 쓴다.
import { ErrorState, LoadingState, SegTabs } from '@/components/common';
import { INPUT } from '@/components/cluster-build/Field';
import { duration } from '@/components/cluster-build/buildMeta';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { LEVELS, LEVEL_NAME, shortVersion } from './benchMeta';
import type { useSuiteForm } from './useSuiteForm';

export function SuiteFields({ form: f }: { form: ReturnType<typeof useSuiteForm> }) {
  const failed = f.options.isError ? f.options : f.plan.isError ? f.plan : null;
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <span className="inline-flex items-center gap-2"><span className="font-semibold">강도</span><SegTabs label="강도" value={f.level} onChange={f.setLevel} options={LEVELS.map((l) => [l, LEVEL_NAME[l]] as const)} /></span>
        <label className="inline-flex items-center gap-2"><span className="font-semibold">StorageClass</span>
          <select className={cn(INPUT, 'w-auto min-w-40')} value={f.sc ?? ''} onChange={(e) => f.setPicked(e.target.value)}>
            {!f.sc && <option value="">없음</option>}{f.options.data?.storageClasses.map((s) => <option key={s.name} value={s.name}>{s.name}{s.default ? ' · 기본' : ''}</option>)}</select></label>
        {f.plan.data && <span className="ml-auto tabular-nums text-muted-foreground" title="이 버전에 맞는 도구와 합격 기준으로 테스트합니다">K8S {shortVersion(f.plan.data.k8sVersion)} · 약 {duration(f.chosen.reduce((n, i) => n + i.seconds, 0))} · 하나씩 차례로 부하 · 끝나면 지움</span>}
      </div>
      {failed ? <ErrorState error={failed.error} onRetry={() => void failed.refetch()} /> : !f.plan.data ? <LoadingState /> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead><tr>{['테스트', '확인하는 것', '대상'].map((h) => <th key={h} scope="col" className={SHEET_TH}>{h}</th>)}<th scope="col" className={cn(SHEET_TH, 'text-right')}>예상</th></tr></thead>
            <tbody>{f.plan.data.items.map((i) => (
              <tr key={i.kind} title={i.impact || undefined}>
                <td className={SHEET_TD}><label className={cn('flex min-h-7 items-center gap-2', i.error ? 'text-muted-foreground' : 'cursor-pointer font-semibold')}>
                  <input type="checkbox" checked={!i.error && !f.off.has(i.kind)} disabled={!!i.error} onChange={() => f.toggle(i.kind)} />{i.title}</label></td>
                <td className={SHEET_TD}>{i.what}</td>
                <td className={cn(SHEET_TD, i.error && 'text-status-warning')}>{i.error ?? i.target}</td>
                <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{i.error ? '—' : duration(i.seconds)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </>
  );
}
