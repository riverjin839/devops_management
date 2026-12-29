// TCPDUMP 설정 마법사 — 호출 → 탐색 → 대상 → 추가. 탐색은 테스트 호출을 보내며 K8S 노드에서 짧게 캡처해 대상을 추천한다.
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Play } from 'lucide-react';
import { ErrorState, StepRail, StepSlide, useToast, type StepRailItem } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { streamLogged, useRunLog } from '@/hooks/useRunLog';
import { useCanOperate } from '@/hooks/useCanOperate';
import { cn, formatApiError, formatNumber } from '@/lib/utils';
import { bulkExecApi, tcpdumpApi } from '@/services/api';
import type {
  TcpdumpCandidate, TcpdumpPlanCommand, TcpdumpPoint, TcpdumpPreset, TcpdumpProbeRequest, TcpdumpProbeResult,
} from '@/types';
import { CommandsSheet } from './CommandsSheet';
import { StepCall } from './StepCall';
import { StepExtra } from './StepExtra';
import { StepTargets } from './StepTargets';
import { authOf, EMPTY_SETUP, LABEL, manualCandidates, minDuration, nextSport, nodeIp, pointOf, targetError, type SshLogin, type TcpdumpSetup } from './setup';

const STEPS = ['호출', '탐색', '대상', '추가'];
const PROBE_STEPS: StepRailItem[] = [
  { id: 'nodes', label: '노드 확인', status: 'pending' },
  { id: 'capture', label: '노드 캡처', status: 'pending' },
  { id: 'call', label: '테스트 호출', status: 'pending' },
  { id: 'analyze', label: '추천', status: 'pending' },
];

interface Props {
  clusterId: string;
  open: boolean;
  initial: TcpdumpSetup;
  login: SshLogin;
  onClose: () => void;
  onRun: (setup: TcpdumpSetup) => void;
}

/** 닫아도 마운트된 채 입력과 단계를 지킨다. 실행하면 화면이 내리고 다음에는 `initial`(지난 설정)에서 시작한다. */
export function SetupWizard({ clusterId, open, initial, login, onClose, onRun }: Props) {
  const toast = useToast();
  const qc = useQueryClient();
  const runLog = useRunLog();
  const { canOperate, withHint, ariaWithHint } = useCanOperate(clusterId);
  const [step, setStep] = useState(0);
  const [setup, setSetup] = useState(initial);
  const [candidates, setCandidates] = useState<TcpdumpCandidate[]>([]);
  const [probeSteps, setProbeSteps] = useState(PROBE_STEPS);
  const [probe, setProbe] = useState<TcpdumpProbeResult | null>(null);
  const [plan, setPlan] = useState<TcpdumpPlanCommand[] | null>(null);
  const [presetId, setPresetId] = useState('');
  const [presetName, setPresetName] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);
  // 닫아 둔 사이 「다시 실행」이 쓴 출발 포트로 되돌아가지 않게 한다(TIME_WAIT)
  const usedSport = initial.spec.test.sport;
  useEffect(() => {
    setSetup((s) => ({ ...s, spec: { ...s.spec, test: { ...s.spec.test, sport: Math.max(s.spec.test.sport, usedSport) } } }));
  }, [usedSport]);

  const { spec, senderHost } = setup;
  const { test, options, points } = spec;
  const patch = (p: Partial<TcpdumpSetup>) => setSetup((s) => ({ ...s, ...p }));
  const setPoints = (next: TcpdumpPoint[]) => {
    setPlan(null);
    setSetup((s) => ({ ...s, spec: { ...s.spec, points: next } }));
  };

  const nodesQ = useQuery({
    queryKey: ['tcpdump', 'nodes', clusterId],
    queryFn: async () => (await bulkExecApi.nodeList(clusterId)).data.nodes,
    staleTime: 60_000,
  });
  const nodes = nodesQ.data ?? [];

  // ── 프리셋 ──
  const presetsQ = useQuery({
    queryKey: ['tcpdump', 'presets', clusterId],
    queryFn: async () => (await tcpdumpApi.presets(clusterId)).data.presets,
  });
  const presets = presetsQ.data ?? [];
  const savePresets = useMutation({
    mutationFn: async (list: TcpdumpPreset[]) => (await tcpdumpApi.savePresets(clusterId, list)).data.presets,
    onSuccess: (list) => qc.setQueryData(['tcpdump', 'presets', clusterId], list),
    onError: (e) => toast.error('프리셋 저장 실패', formatApiError(e)),
  });
  const loadPreset = (id: string) => {
    const p = presets.find((x) => x.id === id);
    setPresetId(id);
    setPresetName(p?.name ?? '');
    patch(p
      // 방금 쓴 출발 포트로 되돌아가지 않게 한다(TIME_WAIT)
      ? { spec: { ...p.spec, test: { ...p.spec.test, sport: Math.max(p.spec.test.sport, test.sport) } }, senderHost: p.spec.points.find((x) => x.name === p.spec.test.sender)?.host ?? '' }
      : { spec: EMPTY_SETUP.spec, senderHost: '' });
  };
  const savePreset = () => {
    const name = presetName.trim();
    const same = presets.find((p) => p.name === name);
    const id = same?.id ?? Math.random().toString(36).slice(2, 10);
    const next = same ? presets.map((p) => (p.id === id ? { id, name, spec } : p)) : [...presets, { id, name, spec }];
    savePresets.mutate(next, { onSuccess: () => { setPresetId(id); toast.success('프리셋 저장', name); } });
  };
  const deletePreset = () => savePresets.mutate(presets.filter((p) => p.id !== presetId), {
    onSuccess: () => { setPresetId(''); setPresetName(''); },
  });

  // ── 탐색 ──
  const missing = !senderHost ? '위치를 고르세요'
    : !test.target.trim() ? '명령을 입력하세요'
    : targetError(test) ? '명령을 확인하세요'
    : !(setup.authMode === 'password' ? login.password : setup.privateKey.trim()) ? 'SSH 자격증명을 입력하세요'
    : options.duration < minDuration(test) ? `캡처 시간은 최소 ${minDuration(test)}초` : '';

  const runProbe = async () => {
    const ac = new AbortController();
    abortRef.current = ac;
    setStep(1);
    setProbe(null);
    setProbeSteps(PROBE_STEPS);
    const body: TcpdumpProbeRequest = { clusterId, test, senderHost, options, maxNodes: setup.maxNodes, ...authOf(setup, login) };
    const res = await streamLogged<TcpdumpProbeResult>(runLog, {
      title: '대상 탐색', url: tcpdumpApi.probeStreamUrl, body, signal: ac.signal,
      onEvent: (e) => {
        if (e.type !== 'step') return;
        setProbeSteps((cur) => cur.map((s) => (s.id === e.name
          ? { ...s, label: String(e.label), status: e.status as StepRailItem['status'] } : s)));
      },
    });
    if (abortRef.current !== ac) return;
    abortRef.current = null;
    if (!res.ok) {
      // 어디까지 보냈는지 모르니 횟수만큼 넘긴다
      setSetup((s) => ({ ...s, spec: { ...s.spec, test: { ...s.spec.test, sport: nextSport(s.spec.test, s.spec.test.count) } } }));
      setProbeSteps((cur) => cur.map((s) => (s.status === 'running' ? { ...s, status: 'failed' } : s)));
      if (!res.aborted) toast.error('대상 탐색 실패', res.error instanceof Error ? res.error.message : formatApiError(res.error));
      return;
    }
    const found = res.data.candidates;
    // 주소를 직접 적은 위치가 K8S 노드였으면 서버가 노드 이름으로 바꿔 돌려준다.
    const src = found.find((c) => c.role === 'src');
    setProbe(res.data);
    setCandidates(found);
    setPlan(null);
    setSetup((s) => ({
      ...s,
      senderHost: src?.host ?? s.senderHost,
      spec: {
        ...s.spec,
        points: found.filter((c) => c.recommended || c.role === 'src').map(pointOf),
        test: { ...s.spec.test, sender: src?.name ?? s.spec.test.sender, sport: nextSport(s.spec.test, res.data.callsUsed) },
      },
    }));
    setStep(2);
  };
  const probing = runLog.running;

  const pickManually = () => {
    abortRef.current?.abort();
    const list = manualCandidates(nodes, test.sender, senderHost);
    setCandidates(list);
    if (!points.some((p) => p.name === test.sender && p.host === senderHost)) setPoints([pointOf(list[0])]);
    setStep(2);
  };

  const toggle = (c: TcpdumpCandidate) => setPoints(
    points.some((p) => p.name === c.name) ? points.filter((p) => p.name !== c.name) : [...points, pointOf(c)]);

  const showPlan = useMutation({
    mutationFn: async () => (await tcpdumpApi.multiPlan({ ...spec, clusterId, ...authOf(setup, login) })).data.commands,
    onSuccess: setPlan,
    onError: (e) => toast.error('명령 미리보기 실패', formatApiError(e)),
  });

  const connected = probe?.calls.filter((c) => c.outcome === 'ok').length ?? 0;

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) { abortRef.current?.abort(); onClose(); } }}>
      <DialogContent className="flex max-w-3xl flex-col overflow-hidden p-0">
        <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border py-3 pl-5 pr-14">
          <DialogTitle>캡처 설정</DialogTitle>
          <ol className="flex items-center gap-3" aria-label="설정 단계">
            {STEPS.map((label, i) => (
              <li key={label} aria-current={i === step ? 'step' : undefined}
                className={cn('flex items-center gap-1.5 text-sm', i === step ? 'font-semibold text-foreground' : 'text-muted-foreground')}>
                <span className={cn('flex h-5 w-5 items-center justify-center rounded-full text-xs tabular-nums',
                  i === step ? 'bg-primary text-primary-foreground' : i < step ? 'bg-primary/15 text-primary' : 'bg-secondary')}>{i + 1}</span>
                {label}
              </li>
            ))}
          </ol>
        </header>

        <div className="min-h-[320px] flex-1 overflow-y-auto px-5 py-4">
          <StepSlide step={step}>
            {step === 0 && (
              <div className="space-y-4">
                {presets.length > 0 && (
                  <div className="space-y-1">
                    <label htmlFor="tcpdump-preset" className={LABEL}>프리셋</label>
                    <div className="flex gap-2">
                      <Select id="tcpdump-preset" value={presetId} onChange={(e) => loadPreset(e.target.value)} className="h-8 min-w-0 flex-1 text-sm">
                        <option value="">새로 설정</option>
                        {presets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </Select>
                      {presetId && (
                        <Button type="button" variant="outline" disabled={!canOperate || savePresets.isPending} title={withHint('고른 프리셋 삭제')}
                          aria-label={ariaWithHint('프리셋 삭제')} onClick={deletePreset}>삭제</Button>
                      )}
                    </div>
                  </div>
                )}
                {nodesQ.isError && (
                  <ErrorState compact error={nodesQ.error} title="노드 목록을 불러오지 못했습니다" onRetry={() => { void nodesQ.refetch(); }} />
                )}
                <StepCall setup={setup} login={login} nodes={nodes} nodesLoading={nodesQ.isLoading} onChange={patch} />
              </div>
            )}
            {step === 1 && (
              <div className="mx-auto max-w-sm pt-6">
                <StepRail steps={probeSteps} label="탐색 단계" />
              </div>
            )}
            {step === 2 && (
              <div className="space-y-2">
                {probe && (
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {probe.service && <>서비스 <span className="text-foreground">{probe.service}</span> · </>}
                    테스트 호출 <span className={connected < probe.calls.length ? 'text-status-critical' : 'text-foreground'}
                      title={probe.calls.map((c) => c.message).join('\n')}>{connected}/{formatNumber(probe.calls.length)} 연결</span>
                    {' '}· 노드 <span className={probe.probed < probe.total ? 'text-status-warning' : 'text-foreground'}
                      title={probe.probed < probe.total ? '상한 또는 NotReady 로 일부 노드는 탐색하지 않았다' : undefined}>{probe.probed}/{probe.total}</span> 탐색
                  </p>
                )}
                <StepTargets candidates={candidates} points={points} sender={test.sender} onToggle={toggle} />
              </div>
            )}
            {step === 3 && (
              <div className="space-y-3">
                <StepExtra clusterId={clusterId} nodes={nodes.filter((n) => nodeIp(n))} points={points} sender={test.sender} onChange={setPoints} />
                <div className="flex items-center gap-2">
                  <Input aria-label="프리셋 이름" placeholder="프리셋 이름" value={presetName} className="h-8 w-52 text-sm"
                    onChange={(e) => setPresetName(e.target.value)} />
                  <Button type="button" variant="outline" disabled={!canOperate || !presetName.trim() || savePresets.isPending}
                    title={withHint('이 설정을 프리셋으로 저장 — 자격증명은 저장하지 않는다')} aria-label={ariaWithHint('프리셋 저장')}
                    onClick={savePreset} loading={savePresets.isPending}>저장</Button>
                  <Button type="button" variant="outline" className="ml-auto" aria-expanded={!!plan} disabled={!canOperate || showPlan.isPending}
                    title={withHint('노드에 접속하지 않고 나갈 명령만 본다')} aria-label={ariaWithHint('명령 보기')}
                    onClick={() => (plan ? setPlan(null) : showPlan.mutate())} loading={showPlan.isPending}>명령</Button>
                </div>
                {plan && <div className="max-h-48 overflow-auto"><CommandsSheet commands={plan} /></div>}
              </div>
            )}
          </StepSlide>
        </div>

        <footer className="flex items-center gap-2 border-t border-border px-5 py-3">
          {step > 0 && !probing && (
            <Button type="button" variant="outline" onClick={() => setStep(step === 2 ? 0 : step - 1)}>이전</Button>
          )}
          <div className="ml-auto flex items-center gap-2">
            {step === 0 && missing && <span className="text-xs text-muted-foreground" aria-live="polite">{missing}</span>}
            {step === 0 && (
              <>
                <Button type="button" variant="outline" disabled={!!missing} title={missing || '탐색하지 않고 대상을 직접 고른다'} onClick={pickManually}>직접 고르기</Button>
                <Button type="button" disabled={!canOperate || !!missing} title={withHint(missing || '테스트 호출을 보내며 대상 노드를 찾는다')}
                  aria-label={ariaWithHint('테스트')} onClick={() => { void runProbe(); }}>테스트</Button>
              </>
            )}
            {step === 1 && (probing ? (
              <Button type="button" variant="outline" onClick={() => abortRef.current?.abort()}>
                <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> 중지
              </Button>
            ) : (
              <>
                <Button type="button" variant="outline" onClick={pickManually}>직접 고르기</Button>
                <Button type="button" onClick={() => { void runProbe(); }}>다시</Button>
              </>
            ))}
            {step === 2 && <Button type="button" onClick={() => setStep(3)}>다음</Button>}
            {step === 3 && (
              <Button type="button" disabled={!canOperate} title={withHint('대상마다 창을 열어 캡처하고 테스트 호출을 보낸다')}
                aria-label={ariaWithHint('실행')} onClick={() => onRun(setup)}>
                <Play aria-hidden /> 실행 ({points.length})
              </Button>
            )}
          </div>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
