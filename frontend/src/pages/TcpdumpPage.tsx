// TCPDUMP — 마법사(호출 → 탐색 → 대상 → 추가)로 지점을 정하고, 지점마다 창을 띄워 동시에 캡처하면서 테스트 호출을 보낸다.
// 오류는 토스트로만(D-261). 비밀번호는 세션에 보관된 계정을 자동으로 채운다(D-304). 개인키는 이 화면의 메모리에만 있다.
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Radar, RotateCw } from 'lucide-react';
import { useK8sHub } from '@/lib/k8sHub';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useClusters } from '@/hooks/useCluster';
import { useRunLog } from '@/hooks/useRunLog';
import { useSshLogin } from '@/hooks/useSshLogin';
import { useTcpdumpSession } from '@/hooks/useTcpdumpSession';
import { useTerminalEnvSync } from '@/hooks/useTerminalEnvSync';
import { EmptyState, PageHeader, PageShell, SegTabs, SelectClusterEmptyState, useToast } from '@/components/common';
import { Button } from '@/components/ui/button';
import { CaptureConsole, SetupWizard, TcpdumpPanel } from '@/components/tcpdump';
import { authOf, EMPTY_SETUP, nextSport, type TcpdumpSetup } from '@/components/tcpdump/setup';

// 도해 그림(약 60KB gzip)은 「흐름」을 눌렀을 때만 받는다.
const FlowDialog = lazy(() => import('@/components/tcpdump/flow/FlowDialog'));

const MODES = [['multi', '여러 지점'], ['single', '노드 한 곳']] as const;

export function TcpdumpPage() {
  const hub = useK8sHub();
  const clusterId = hub?.clusterId ?? '';
  const toast = useToast();
  const { canOperate, withHint, ariaWithHint } = useCanOperate(clusterId);
  const { data: clusterData } = useClusters();
  const clusters = useMemo(() => clusterData ?? [], [clusterData]);
  useTerminalEnvSync(clusters, clusterId || null);
  const singleLog = useRunLog();

  const [mode, setMode] = useState<'multi' | 'single'>('multi');
  const [setup, setSetup] = useState<TcpdumpSetup>(EMPTY_SETUP);
  const [wizard, setWizard] = useState(false);
  const [flow, setFlow] = useState(false);
  /** 지금 창에 떠 있는 실행 — 바뀌면 묶음·보기·새 창 상태를 새로 시작한다. */
  const [active, setActive] = useState<{ id: number; setup: TcpdumpSetup } | null>(null);
  const session = useTcpdumpSession((message) => toast.error('TCPDUMP 실행 실패', message));
  const { close, start } = session;
  const login = useSshLogin({ open: wizard });

  useEffect(() => { setSetup(EMPTY_SETUP); setActive(null); setWizard(false); close(); }, [clusterId, close]);

  const run = (s: TcpdumpSetup) => {
    setWizard(false);
    setMode('multi');
    setActive({ id: Date.now(), setup: s });
    start({ ...s.spec, clusterId, ...authOf(s, login) });
    const { test } = s.spec;
    setSetup({ ...s, spec: { ...s.spec, test: { ...test, sport: nextSport(test, test.count) } } });
  };

  if (!clusterId) return <SelectClusterEmptyState />;

  const setupButtons = (
    <>
      <Button type="button" variant="outline" title="설정부터 판정까지 움직이는 그림으로 본다" onClick={() => setFlow(true)}>흐름</Button>
      <Button type="button" disabled={!canOperate} title={withHint('테스트 호출부터 캡처 대상까지 차례로 정한다')} aria-label={ariaWithHint('캡처 설정')}
        onClick={() => setWizard(true)}>캡처 설정</Button>
    </>
  );

  return (
    <PageShell density="console">
      <PageHeader title="TCPDUMP" actions={(
        <>
          <SegTabs label="캡처 방식" value={mode} onChange={setMode} options={MODES} />
          {mode === 'multi' && active && (
            <>
              <Button type="button" variant="outline" disabled={!canOperate} title={withHint('같은 설정으로 다시 캡처한다 — 지금 창은 닫힌다')}
                aria-label={ariaWithHint('다시 실행')} onClick={() => run(setup)}><RotateCw aria-hidden /> 다시 실행</Button>
              {setupButtons}
            </>
          )}
        </>
      )} />
      {mode === 'single' && <TcpdumpPanel clusterId={clusterId} runLog={singleLog} />}
      {mode === 'multi' && (active ? (
        <CaptureConsole key={active.id} session={session} points={active.setup.spec.points}
          senderName={active.setup.spec.test.sender} canOperate={canOperate} />
      ) : (
        <EmptyState icon={Radar} title="아직 캡처가 없습니다." description="보낼 테스트 호출을 정하면 캡처할 노드를 찾아 추천합니다.">
          <div className="mt-4 flex items-center gap-2">{setupButtons}</div>
        </EmptyState>
      ))}
      {wizard && <SetupWizard clusterId={clusterId} initial={setup} login={login} onClose={() => setWizard(false)} onRun={run} />}
      {flow && <Suspense fallback={null}><FlowDialog onClose={() => setFlow(false)} /></Suspense>}
    </PageShell>
  );
}
