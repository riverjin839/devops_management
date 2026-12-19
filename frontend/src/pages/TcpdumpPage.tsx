// TCPDUMP — 출발지·경유지·백엔드 파드를 동시에 캡처하면서 테스트 호출을 보내 패킷이 어느 구간에서 사라지는지 본다.
// 실행 → 결과 화면(DESIGN_SYSTEM §12.6.1): 좌 제어(320px, 하단 실행 바) / 우 단계 칩·호출 × 지점 시트·명령.
// 오류는 토스트로만(D-261). 자격증명은 요청에만 쓰고 저장하지 않는다 — 프리셋에도 들어가지 않는다.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Play, Square } from 'lucide-react';
import { useK8sHub } from '@/lib/k8sHub';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useRunLog, streamLogged } from '@/hooks/useRunLog';
import {
  EmptyState, InfoHint, PageHeader, PageShell, SegTabs, SelectClusterEmptyState, StepRail, useToast,
  type StepRailItem,
} from '@/components/common';
import { MacCard } from '@/components/ui/MacCard';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { tcpdumpApi } from '@/services/api';
import { formatApiError } from '@/lib/utils';
import type {
  TcpdumpMultiRequest, TcpdumpMultiResult, TcpdumpMultiSpec, TcpdumpPlanCommand, TcpdumpPreset, TcpdumpTestSpec,
} from '@/types';
import { CallsSheet, PointsSheet } from '@/components/tcpdump';
import { TcpdumpPanel } from '@/components/tcpdump/TcpdumpPanel';

const EMPTY_SPEC: TcpdumpMultiSpec = {
  points: [],
  test: { method: 'nc', sender: '', target: '', count: 5, gap: 1, sport: 40000 },
  options: { proto: 'tcp', extraFilter: '', duration: 40, packets: 2000, snaplen: 128 },
};

const STEPS: { id: string; label: string }[] = [
  { id: 'capture_start', label: '캡처 시작' },
  { id: 'ready', label: '수신 대기' },
  { id: 'calls', label: '테스트 호출' },
  { id: 'capture_stop', label: '캡처 중지' },
  { id: 'analyze', label: '판정' },
];

const MODES = [['multi', '여러 지점'], ['single', '노드 한 곳']] as const;

const METHODS = [['nc', 'nc'], ['curl', 'curl'], ['custom', '직접']] as const;
const TARGET_HINT: Record<TcpdumpTestSpec['method'], string> = {
  nc: '주소 포트 — 예: 10.0.0.10 443',
  curl: 'http(s)://주소[:포트][/경로]',
  custom: '보내는 곳에서 실행할 명령 — {sport} 는 호출마다 고정한 출발 포트로 바뀐다',
};

const LABEL = 'text-xs font-semibold text-foreground';
const SECTION = 'block text-xs font-semibold text-foreground';

/** 호출마다 최대 5초 + 간격 — 캡처가 호출보다 먼저 끝나지 않게(서버 검사와 같은 식). */
const minDuration = (t: TcpdumpTestSpec) => Math.ceil(t.count * (5 + t.gap) + 2);

function targetFor(method: TcpdumpTestSpec['method'], ip: string, port: number): string {
  return method === 'curl' ? `http://${ip}:${port}/` : `${ip} ${port}`;
}

function newId(): string {
  return Math.random().toString(36).slice(2, 10);
}

export function TcpdumpPage() {
  const hub = useK8sHub();
  const clusterId = hub?.clusterId ?? '';
  const fid = useId();
  const f = (k: string) => `${fid}-${k}`;
  const toast = useToast();
  const qc = useQueryClient();
  const { canOperate, withHint, ariaWithHint } = useCanOperate(clusterId);
  const runLog = useRunLog();
  const abortRef = useRef<AbortController | null>(null);

  const [mode, setMode] = useState<'multi' | 'single'>('multi');
  const [spec, setSpec] = useState<TcpdumpMultiSpec>(EMPTY_SPEC);
  const [presetId, setPresetId] = useState('');
  const [presetName, setPresetName] = useState('');
  const [username, setUsername] = useState('root');
  const [sshPort, setSshPort] = useState(22);
  const [authMode, setAuthMode] = useState<'password' | 'key'>('password');
  const [password, setPassword] = useState('');
  const [privateKey, setPrivateKey] = useState('');
  const [steps, setSteps] = useState<StepRailItem[] | null>(null);
  const [result, setResult] = useState<TcpdumpMultiResult | null>(null);
  const [plan, setPlan] = useState<TcpdumpPlanCommand[] | null>(null);

  useEffect(() => {
    setSpec(EMPTY_SPEC); setPresetId(''); setPresetName(''); setSteps(null); setResult(null); setPlan(null);
  }, [clusterId]);

  const presetsQ = useQuery({
    queryKey: ['tcpdump', 'presets', clusterId],
    queryFn: async () => (await tcpdumpApi.presets(clusterId)).data.presets,
    enabled: !!clusterId,
  });
  const presets = useMemo(() => presetsQ.data ?? [], [presetsQ.data]);
  const savePresets = useMutation({
    mutationFn: async (list: TcpdumpPreset[]) => (await tcpdumpApi.savePresets(clusterId, list)).data.presets,
    onSuccess: (list) => qc.setQueryData(['tcpdump', 'presets', clusterId], list),
    onError: (e) => toast.error('프리셋 저장 실패', formatApiError(e)),
  });

  const loadPreset = (id: string) => {
    setPresetId(id);
    const p = presets.find((x) => x.id === id);
    setPresetName(p?.name ?? '');
    if (p) { setSpec(p.spec); setResult(null); setPlan(null); setSteps(null); }
  };
  const savePreset = (asNew: boolean) => {
    const name = presetName.trim();
    if (!name) { toast.error('프리셋 저장 실패', '프리셋 이름을 입력하세요.'); return; }
    const id = asNew || !presetId ? newId() : presetId;
    const next = asNew || !presetId
      ? [...presets, { id, name, spec }]
      : presets.map((p) => (p.id === presetId ? { id, name, spec } : p));
    savePresets.mutate(next, { onSuccess: () => { setPresetId(id); toast.success('프리셋 저장', name); } });
  };
  const deletePreset = () => {
    savePresets.mutate(presets.filter((p) => p.id !== presetId), {
      onSuccess: () => { setPresetId(''); setPresetName(''); },
    });
  };

  const setTest = (patch: Partial<TcpdumpTestSpec>) => setSpec((s) => ({ ...s, test: { ...s.test, ...patch } }));
  const setOpt = (patch: Partial<TcpdumpMultiSpec['options']>) =>
    setSpec((s) => ({ ...s, options: { ...s.options, ...patch } }));

  const { points, test, options } = spec;
  const sender = points.some((p) => p.name === test.sender) ? test.sender : '';
  const destChoices = points.filter((p) => p.role !== 'src' && p.ip && p.port);
  const dest = destChoices.find((p) => test.target === targetFor(test.method, p.ip, p.port ?? 0));
  const minDur = minDuration(test);
  const hasCred = authMode === 'password' ? !!password : !!privateKey.trim();

  const missing = !points.length ? '지점을 추가하세요'
    : !sender ? '보내는 곳을 고르세요'
    : !test.target.trim() ? '받는 곳을 입력하세요'
    : options.duration < minDur ? `캡처 시간은 최소 ${minDur}초`
    : !hasCred ? 'SSH 자격증명을 입력하세요' : '';

  const request = (): TcpdumpMultiRequest => ({
    ...spec, test: { ...test, sender }, clusterId, port: sshPort, username,
    ...(authMode === 'password' ? { password } : { privateKey }),
  });

  const showPlan = useMutation({
    mutationFn: async () => (await tcpdumpApi.multiPlan(request())).data,
    onSuccess: (d) => setPlan(d.commands),
    onError: (e) => toast.error('명령 미리보기 실패', formatApiError(e)),
  });

  const run = async () => {
    const ac = new AbortController();
    abortRef.current = ac;
    setResult(null);
    setSteps(STEPS.map((s) => ({ ...s, status: 'pending' })));
    const res = await streamLogged<TcpdumpMultiResult>(runLog, {
      title: 'TCPDUMP',
      url: tcpdumpApi.multiStreamUrl,
      body: request(),
      signal: ac.signal,
      onEvent: (evt) => {
        if (evt.type !== 'step') return;
        const id = String(evt.name);
        setSteps((cur) => cur?.map((s) => (s.id === id
          ? { ...s, label: String(evt.label ?? s.label), status: evt.status as StepRailItem['status'] }
          : s)) ?? cur);
      },
    });
    abortRef.current = null;
    if (res.ok) {
      setResult(res.data);
      setPlan(null);
      // 같은 출발 포트는 TIME_WAIT(약 60초) 동안 다시 못 쓴다 — 다음 실행은 다음 구간에서 시작한다.
      setTest({ sport: test.sport + test.count > 65000 ? 40000 : test.sport + test.count });
    } else if (!res.aborted) {
      setSteps((cur) => cur?.map((s) => (s.status === 'running' ? { ...s, status: 'failed' } : s)) ?? cur);
      toast.error('TCPDUMP 실행 실패', res.error instanceof Error ? res.error.message : formatApiError(res.error));
    }
  };

  const commands: TcpdumpPlanCommand[] | null = result
    ? [...result.points.map((p) => ({ point: p.name, host: p.host, kind: 'capture' as const, command: p.command, note: '' })),
      { point: sender, host: points.find((p) => p.name === sender)?.host ?? '', kind: 'test', command: result.testCommand, note: '' }]
    : plan;
  const problems = result?.calls.filter((c) => c.verdict.level !== 'ok').length ?? 0;
  const busy = runLog.running;

  if (!clusterId) return <SelectClusterEmptyState />;

  return (
    <PageShell density="console">
      <PageHeader title="TCPDUMP"
        actions={<SegTabs label="캡처 방식" value={mode} onChange={setMode} options={MODES} />} />
      {mode === 'single' ? <TcpdumpPanel clusterId={clusterId} runLog={runLog} /> : (
      <div className="grid grid-cols-1 gap-3 lg:h-[calc(100vh-var(--topbar-h)-10rem)] lg:min-h-[480px] lg:grid-cols-[320px_minmax(0,1fr)]">
        <MacCard title="설정" rootClassName="flex min-h-0 flex-col" className="flex min-h-0 flex-1 flex-col" bodyPadding="p-0">
            <fieldset disabled={busy} className="min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto p-3">
              <div className="space-y-1.5">
                <label htmlFor={f('preset')} className={LABEL}>프리셋</label>
                <Select id={f('preset')} value={presetId} onChange={(e) => loadPreset(e.target.value)} className="h-8 w-full text-sm">
                  <option value="">{presetsQ.isLoading ? '불러오는 중…' : presets.length ? '프리셋 고르기' : '저장된 프리셋 없음'}</option>
                  {presets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </Select>
                <div className="flex gap-1.5">
                  <Input aria-label="프리셋 이름" placeholder="이름" value={presetName}
                    onChange={(e) => setPresetName(e.target.value)} className="h-8 min-w-0 flex-1 text-sm" />
                  <Button type="button" size="sm" variant="outline" disabled={!canOperate || savePresets.isPending}
                    title={withHint(presetId ? '고른 프리셋에 덮어쓴다(이름 바꾸기 포함)' : '새 프리셋으로 저장')}
                    aria-label={ariaWithHint('프리셋 저장')} onClick={() => savePreset(false)}>저장</Button>
                  {presetId && (
                    <>
                      <Button type="button" size="sm" variant="outline" disabled={!canOperate || savePresets.isPending}
                        title={withHint('새 프리셋으로 저장')} aria-label={ariaWithHint('새 프리셋으로 저장')}
                        onClick={() => savePreset(true)}>새로</Button>
                      <Button type="button" size="sm" variant="outline" disabled={!canOperate || savePresets.isPending}
                        title={withHint('프리셋 삭제')} aria-label={ariaWithHint('프리셋 삭제')} onClick={deletePreset}>삭제</Button>
                    </>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className={SECTION}>지점<InfoHint text="지점마다 동시에 tcpdump 를 뜬다 — 주소·포트는 이 지점에서 볼 목적지(VIP·파드 포트)" /></span>
                <PointsSheet clusterId={clusterId} points={points} disabled={busy}
                  onChange={(next) => setSpec((s) => ({ ...s, points: next }))} />
              </div>

              <div className="space-y-1.5">
                <span className={SECTION}>테스트 호출<InfoHint text="보내는 곳에서 호출을 보낸다 — 호출마다 출발 포트를 하나씩 고정해 지점별 패킷을 묶는다" /></span>
                <SegTabs label="호출 방식" value={test.method} options={METHODS}
                  onChange={(m) => setTest({ method: m, target: dest ? targetFor(m, dest.ip, dest.port ?? 0) : test.target })} />
                <div className="grid grid-cols-[64px_minmax(0,1fr)] items-center gap-1.5">
                  <label htmlFor={f('sender')} className={LABEL}>보내는 곳</label>
                  <Select id={f('sender')} value={sender} onChange={(e) => setTest({ sender: e.target.value })} className="h-8 text-sm">
                    <option value="">고르기</option>
                    {points.filter((p) => p.role !== 'pod').map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
                  </Select>
                  {test.method !== 'custom' && (
                    <>
                      <label htmlFor={f('dest')} className={LABEL}>받는 곳</label>
                      <Select id={f('dest')} value={dest?.name ?? ''}
                        onChange={(e) => {
                          const p = destChoices.find((x) => x.name === e.target.value);
                          if (p) setTest({ target: targetFor(test.method, p.ip, p.port ?? 0) });
                        }} className="h-8 text-sm">
                        <option value="">직접 입력</option>
                        {destChoices.map((p) => <option key={p.name} value={p.name}>{p.name} ({p.ip}:{p.port})</option>)}
                      </Select>
                    </>
                  )}
                </div>
                {test.method === 'custom' ? (
                  <Textarea aria-label="직접 입력 명령" value={test.target} rows={2} spellCheck={false}
                    placeholder="curl --local-port {sport} http://…" title={TARGET_HINT.custom}
                    onChange={(e) => setTest({ target: e.target.value })} className="font-mono text-xs w-full min-w-0" />
                ) : (
                  <Input aria-label="받는 곳 주소" value={test.target} title={TARGET_HINT[test.method]}
                    placeholder={TARGET_HINT[test.method]} onChange={(e) => setTest({ target: e.target.value })}
                    className="h-8 font-mono text-xs w-full min-w-0" />
                )}
                <div className="grid grid-cols-3 gap-1.5">
                  <div className="min-w-0 space-y-1"><label htmlFor={f('count')} className={`${LABEL} block`}>횟수</label>
                    <Input id={f('count')} type="number" min={1} max={50} value={test.count}
                      onChange={(e) => setTest({ count: Math.max(1, Number(e.target.value) || 1) })} className="h-8 text-sm w-full min-w-0" />
                  </div>
                  <div className="min-w-0 space-y-1"><label htmlFor={f('gap')} className={`${LABEL} block`}>간격(초)</label>
                    <Input id={f('gap')} type="number" min={0} max={30} step={0.5} value={test.gap}
                      onChange={(e) => setTest({ gap: Math.max(0, Number(e.target.value) || 0) })} className="h-8 text-sm w-full min-w-0" />
                  </div>
                  <div className="min-w-0 space-y-1"><label htmlFor={f('sport')} className={`${LABEL} block`}>출발 포트<InfoHint text="이 포트부터 횟수만큼 하나씩 쓴다 — 실행 뒤에는 다음 구간으로 넘어간다(TIME_WAIT)" /></label>
                    <Input id={f('sport')} type="number" min={1024} max={65000} value={test.sport}
                      onChange={(e) => setTest({ sport: Number(e.target.value) || 40000 })} className="h-8 text-sm w-full min-w-0" />
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <span className={SECTION}>캡처</span>
                <div className="grid grid-cols-[64px_minmax(0,1fr)] items-center gap-1.5">
                  <label htmlFor={f('proto')} className={LABEL}>프로토콜</label>
                  <Select id={f('proto')} value={options.proto}
                    onChange={(e) => setOpt({ proto: e.target.value as TcpdumpMultiSpec['options']['proto'] })} className="h-8 text-sm">
                    <option value="tcp">TCP</option>
                    <option value="udp">UDP</option>
                    <option value="any">전체</option>
                  </Select>
                  <label htmlFor={f('filter')} className={LABEL}>필터 추가<InfoHint text="지점 포트 필터 뒤에 and 로 붙는다 — 예: host 10.0.0.5 · not port 22 · net 10.244.0.0/16" /></label>
                  <Input id={f('filter')} value={options.extraFilter} placeholder="host 10.0.0.5"
                    onChange={(e) => setOpt({ extraFilter: e.target.value })} className="h-8 font-mono text-xs w-full min-w-0" />
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <div className="min-w-0 space-y-1"><label htmlFor={f('dur')} className={`${LABEL} block`}>시간(초)<InfoHint text={`호출 ${test.count}회에 최소 ${minDur}초 — 호출이 끝나면 2초 뒤 바로 멈춘다`} /></label>
                    <Input id={f('dur')} type="number" min={1} max={300} value={options.duration}
                      onChange={(e) => setOpt({ duration: Number(e.target.value) || 1 })}
                      className={`h-8 text-sm ${options.duration < minDur ? 'text-status-critical' : ''}`} />
                  </div>
                  <div className="min-w-0 space-y-1"><label htmlFor={f('pkts')} className={`${LABEL} block`}>패킷 수</label>
                    <Input id={f('pkts')} type="number" min={1} max={20000} value={options.packets}
                      onChange={(e) => setOpt({ packets: Number(e.target.value) || 1 })} className="h-8 text-sm w-full min-w-0" />
                  </div>
                  <div className="min-w-0 space-y-1"><label htmlFor={f('snap')} className={`${LABEL} block`}>저장 길이</label>
                    <Input id={f('snap')} type="number" min={64} max={65535} value={options.snaplen}
                      onChange={(e) => setOpt({ snaplen: Number(e.target.value) || 128 })} className="h-8 text-sm w-full min-w-0" />
                  </div>
                </div>
              </div>

              <details className="space-y-1.5">
                <summary className={`${LABEL} cursor-pointer`}>
                  접속 <span className="font-normal text-muted-foreground">{username}@노드:{sshPort} · {authMode === 'password' ? '비밀번호' : '개인키'}</span>
                </summary>
                <div className="mt-1.5 grid grid-cols-[minmax(0,1fr)_64px] gap-1.5">
                  <div className="min-w-0 space-y-1"><label htmlFor={f('user')} className={`${LABEL} block`}>사용자</label>
                    <Input id={f('user')} value={username} onChange={(e) => setUsername(e.target.value)} className="h-8 font-mono text-sm w-full min-w-0" />
                  </div>
                  <div className="min-w-0 space-y-1"><label htmlFor={f('sshport')} className={`${LABEL} block`}>포트</label>
                    <Input id={f('sshport')} type="number" min={1} max={65535} value={sshPort}
                      onChange={(e) => setSshPort(Number(e.target.value) || 22)} className="h-8 text-sm w-full min-w-0" />
                  </div>
                </div>
                <SegTabs label="SSH 인증 방식" value={authMode} onChange={setAuthMode}
                  options={[['password', '비밀번호'], ['key', '개인키']]} />
                {authMode === 'password' ? (
                  <Input type="password" aria-label="SSH 비밀번호" autoComplete="off" value={password}
                    onChange={(e) => setPassword(e.target.value)} className="h-8 font-mono text-sm w-full min-w-0" />
                ) : (
                  <Textarea aria-label="SSH 개인키 (PEM)" rows={3} spellCheck={false} value={privateKey}
                    placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
                    onChange={(e) => setPrivateKey(e.target.value)} className="font-mono text-xs w-full min-w-0" />
                )}
              </details>
            </fieldset>

            <div className="flex gap-1.5 border-t border-border p-3">
              {busy ? (
                <Button type="button" className="w-full" variant="outline" onClick={() => abortRef.current?.abort()}>
                  <Square aria-hidden /> 중지
                </Button>
              ) : (
                <>
                  <Button type="button" variant="outline" disabled={!canOperate || !!missing || showPlan.isPending}
                    title={withHint(missing || '노드에 접속하지 않고 나갈 명령만 본다')} aria-label={ariaWithHint('명령 보기')}
                    onClick={() => showPlan.mutate()}>명령</Button>
                  <Button type="button" className="flex-1" disabled={!canOperate || !!missing}
                    title={withHint(missing || '지점 캡처 → 테스트 호출 → 판정')} aria-label={ariaWithHint('실행')}
                    onClick={() => { void run(); }}>
                    <Play aria-hidden /> 실행
                  </Button>
                </>
              )}
            </div>
        </MacCard>

        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto">
          {steps && (
            <MacCard title="실행 단계" bodyPadding="p-3">
              <StepRail steps={steps} orientation="horizontal" />
            </MacCard>
          )}
          <MacCard title="호출 × 지점" bodyPadding="p-0"
            titleExtra={result ? (
              <span className="text-xs text-muted-foreground tabular-nums">
                {problems ? <span className="text-status-critical">문제 {problems}</span> : '전부 정상'} · 호출 {result.calls.length}
              </span>
            ) : undefined}>
            {result ? <CallsSheet result={result} /> : (
              <EmptyState compact title="아직 결과가 없습니다." description="지점과 테스트 호출을 정하고 실행하세요." />
            )}
          </MacCard>
          {commands && (
            <MacCard title="명령" bodyPadding="p-0"
              titleExtra={result ? <span className="font-mono text-xs text-muted-foreground">{result.filter}</span> : undefined}>
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th className="border-b border-border px-2 py-1.5 text-left text-xs font-semibold text-foreground">지점</th>
                    <th className="border-b border-border px-2 py-1.5 text-left text-xs font-semibold text-foreground">명령</th>
                  </tr>
                </thead>
                <tbody>
                  {commands.map((c) => (
                    <tr key={`${c.kind}-${c.point}`}>
                      <td className="whitespace-nowrap border-b border-border px-2 py-1.5 align-top text-xs" title={c.host}>
                        {c.point}{c.kind === 'test' ? ' (호출)' : ''}
                      </td>
                      <td className="border-b border-border px-2 py-1.5 font-mono text-xs break-all" title={c.note || undefined}>{c.command}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </MacCard>
          )}
        </div>
      </div>
      )}
    </PageShell>
  );
}
