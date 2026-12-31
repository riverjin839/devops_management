// 신규 구축의 여섯 번째 단계 — 부하 테스트를 권하고, 시작하면 같은 자리에 진행과 결과를 보인다. 저절로 시작하지 않는다.
import { useState } from 'react';
import { ErrorState, LoadingState } from '@/components/common';
import { BusyLabel } from '@/components/ui/button';
import { MacCard } from '@/components/ui/MacCard';
import { INPUT } from '@/components/cluster-build/Field';
import { BTN, BTN_PRIMARY } from '@/components/manager/shared';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useBenchOverview } from '@/hooks/useLoadTest';
import { cn } from '@/lib/utils';
import type { BenchOverview } from '@/types';
import { LevelPicker } from './LevelPicker';
import { SuiteFields } from './SuiteForm';
import { SuiteResult } from './SuiteResult';
import { ADMIN_HINT, suiteAfter } from './benchMeta';
import { useSuiteForm } from './useSuiteForm';

function Guide({ clusterId, overview: o, onLater }: { clusterId: string; overview: BenchOverview; onLater: () => void }) {
  const form = useSuiteForm(clusterId, () => undefined);
  const { canOperate, withHint } = useCanOperate(clusterId);
  const [typed, setTyped] = useState('');
  const canRun = canOperate && o.canRun;
  const why = o.liveRunId ? '다른 테스트가 실행 중입니다' : canOperate && !o.canRun ? ADMIN_HINT : withHint('고른 테스트를 하나씩 차례로 돌립니다');
  // 운영으로 보는 클러스터만 이름을 확인받는다
  const confirmed = !o.adminOnly || typed === o.name;
  return (
    <MacCard title="부하 테스트" actions={(
      <>
        <button type="button" className={BTN} title="클러스터 목록에 「안 함」으로 남습니다" onClick={onLater}>나중에</button>
        <button type="button" className={BTN_PRIMARY} disabled={!canRun || !!o.liveRunId || !form.ready || !confirmed || form.busy} aria-busy={form.busy} title={why} onClick={() => form.start(o.name)}><BusyLabel busy={form.busy}>부하 테스트 시작</BusyLabel></button>
      </>
    )}>
      <div className="flex flex-col gap-4">
        {!o.operationLevel && <LevelPicker clusterId={clusterId} />}
        {o.operationLevel && canOperate && !o.canRun && <p className="text-sm text-status-warning">{ADMIN_HINT}</p>}
        <SuiteFields form={form} />
        {o.adminOnly && canRun && (
          <label className="flex flex-wrap items-center gap-2 text-sm"><span className="font-semibold" title="운영으로 보는 클러스터라 이름을 한 번 더 확인합니다">클러스터 이름</span>
            <input className={cn(INPUT, 'max-w-xs')} value={typed} placeholder={o.name} autoComplete="off" spellCheck={false} onChange={(e) => setTyped(e.target.value)} /></label>
        )}
      </div>
    </MacCard>
  );
}

export function AfterBuild({ clusterId, builtAt, onLater }: { clusterId: string; builtAt: string | null; onLater: () => void }) {
  const q = useBenchOverview(clusterId);
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <LoadingState />;
  const suite = suiteAfter(q.data, builtAt);
  return suite ? <SuiteResult key={suite.id} clusterId={clusterId} suiteId={suite.id} canRun={q.data.canRun} /> : <Guide clusterId={clusterId} overview={q.data} onLater={onLater} />;
}
