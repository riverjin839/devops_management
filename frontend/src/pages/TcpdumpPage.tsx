// TCPDUMP — 마법사(호출 → 탐색 → 대상 → 추가)로 지점을 정하고, 지점마다 창을 띄워 동시에 캡처하면서 테스트 호출을 보낸다.
// 오류는 토스트로만(D-261). 비밀번호는 세션에 보관된 계정을 자동으로 채운다(D-304). 개인키는 이 화면의 메모리에만 있다.
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Radar, RotateCw } from 'lucide-react';
import { useK8sHub } from '@/lib/k8sHub';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useClusters } from '@/hooks/useCluster';
import { useDropTrace, useDropTraceSettings } from '@/hooks/useDropTrace';
import { useRunLog } from '@/hooks/useRunLog';
import { useSshLogin } from '@/hooks/useSshLogin';
import { useTcpdumpSession } from '@/hooks/useTcpdumpSession';
import { useTerminalEnvSync } from '@/hooks/useTerminalEnvSync';
import { EmptyState, PageHeader, PageShell, SegTabs, SelectClusterEmptyState, useToast } from '@/components/common';
import { Button } from '@/components/ui/button';
import { CaptureConsole, SetupWizard, TcpdumpPanel, TraceConfirm, TraceConsole, TraceSettingsDialog } from '@/components/tcpdump';
import { MAX_TRACE_CALLS } from '@/components/tcpdump/trace/TraceConfirm';
import { authOf, EMPTY_SETUP, nextSport, targetLabel, type TcpdumpSetup } from '@/components/tcpdump/setup';

// 도해 그림(약 60KB gzip)은 「흐름」을 눌렀을 때만 받는다.
const FlowDialog = lazy(() => import('@/components/tcpdump/flow/FlowDialog'));

const MODES = [['multi', '여러 지점'], ['single', '노드 한 곳'], ['trace', '드롭 추적']] as const;

export function TcpdumpPage() {
  const hub = useK8sHub();
  const clusterId = hub?.clusterId ?? '';
  const toast = useToast();
  const { canOperate, withHint, ariaWithHint } = useCanOperate(clusterId);
  const { data: clusterData } = useClusters();
  const clusters = useMemo(() => clusterData ?? [], [clusterData]);
  useTerminalEnvSync(clusters, clusterId || null);
  const singleLog = useRunLog();

  const [mode, setMode] = useState<(typeof MODES)[number][0]>('multi');
  const [setup, setSetup] = useState<TcpdumpSetup>(EMPTY_SETUP);
  /** `hidden` = 닫았지만 입력을 지키려고 마운트해 둔 상태 */
  const [wizard, setWizard] = useState<'none' | 'open' | 'hidden'>('none');
  const [flow, setFlow] = useState(false);
  /** 지금 창에 떠 있는 실행 — 바뀌면 묶음·보기·새 창 상태를 새로 시작한다. */
  const [active, setActive] = useState<{ id: number; setup: TcpdumpSetup } | null>(null);
  const session = useTcpdumpSession((message) => toast.error('TCPDUMP 실행 실패', message));
  const { close, start } = session;
  const login = useSshLogin({ open: wizard === 'open' });
  const trace = useDropTrace(clusterId);
  /** 캡처에서 이어받은 추적 대상 — 「다시 실행」이 다시 쓴다. */
  const [traceOf, setTraceOf] = useState<{ setup: TcpdumpSetup; sports: number[] } | null>(null);
  const [asking, setAsking] = useState(false);
  const [traceSettings, setTraceSettings] = useState(false);
  const { data: settings } = useDropTraceSettings(clusterId, asking);

  useEffect(() => {
    setSetup(EMPTY_SETUP); setActive(null); setWizard('none'); setTraceOf(null); setAsking(false); close();
  }, [clusterId, close]);

  const run = (s: TcpdumpSetup) => {
    setMode('multi');
    setActive({ id: Date.now(), setup: s });
    start({ ...s.spec, clusterId, ...authOf(s, login) });
    const { test } = s.spec;
    setSetup({ ...s, spec: { ...s.spec, test: { ...test, sport: nextSport(test, test.count) } } });
  };

  const traceNodes = [...new Map((traceOf?.setup.spec.points ?? [])
    .filter((p) => p.role === 'hop' && p.host !== traceOf?.setup.senderHost).map((p) => [p.host, p])).values()];
  const runTrace = () => {
    if (!traceOf) return;
    const { setup: s, sports } = traceOf;
    setAsking(false);
    setMode('trace');
    void trace.start({
      clusterId, test: s.spec.test, senderHost: s.senderHost, sports,
      nodes: traceNodes.map(({ name, host, iface }) => ({ name, host, iface })), ...authOf(s, login),
    }, targetLabel(s.spec.test));
  };

  if (!clusterId) return <SelectClusterEmptyState />;

  const setupButtons = (
    <>
      <Button type="button" variant="outline" title="설정부터 판정까지 움직이는 그림으로 본다" onClick={() => setFlow(true)}>흐름</Button>
      <Button type="button" disabled={!canOperate} title={withHint('테스트 호출부터 캡처 대상까지 차례로 정한다')} aria-label={ariaWithHint('캡처 설정')}
        onClick={() => setWizard('open')}>캡처 설정</Button>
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
          {mode === 'trace' && (
            <>
              <Button type="button" variant="outline" onClick={() => setTraceSettings(true)}>설정</Button>
              {traceOf && (
                <Button type="button" variant="outline" disabled={!canOperate || !!trace.live} title={withHint('실패한 호출을 다시 보내 한 번 더 추적한다')}
                  aria-label={ariaWithHint('다시 실행')} onClick={() => setAsking(true)}><RotateCw aria-hidden /> 다시 실행</Button>
              )}
            </>
          )}
        </>
      )} />
      {mode === 'single' && <TcpdumpPanel clusterId={clusterId} runLog={singleLog} />}
      {mode === 'multi' && (active ? (
        <CaptureConsole key={active.id} session={session} points={active.setup.spec.points}
          senderName={active.setup.spec.test.sender} canOperate={canOperate}
          onTrace={active.setup.spec.options.proto === 'udp' || trace.live ? undefined : (lost) => {
            setTraceOf({ setup: active.setup, sports: lost.slice(0, MAX_TRACE_CALLS) });
            setAsking(true);
          }} />
      ) : (
        <EmptyState icon={Radar} title="아직 캡처가 없습니다." description="보낼 테스트 호출을 정하면 캡처할 노드를 찾아 추천합니다.">
          <div className="mt-4 flex items-center gap-2">{setupButtons}</div>
        </EmptyState>
      ))}
      {mode === 'trace' && <TraceConsole key={clusterId} clusterId={clusterId} trace={trace} canOperate={canOperate} onSetup={() => setWizard('open')} />}
      {traceOf && (
        <TraceConfirm open={asking} source={traceOf.setup.senderHost} target={targetLabel(traceOf.setup.spec.test)} calls={traceOf.sports.length}
          nodeNames={traceNodes.map((n) => n.name)} settings={settings} onConfirm={runTrace} onCancel={() => setAsking(false)} />
      )}
      {traceSettings && <TraceSettingsDialog clusterId={clusterId} onClose={() => setTraceSettings(false)} />}
      {wizard !== 'none' && (
        <SetupWizard clusterId={clusterId} open={wizard === 'open'} initial={setup} login={login}
          onClose={() => setWizard('hidden')} onRun={(s) => { setWizard('none'); run(s); }} />
      )}
      {flow && <Suspense fallback={null}><FlowDialog onClose={() => setFlow(false)} /></Suspense>}
    </PageShell>
  );
}
