// 노드 추가 전 마법사(D9) — 노드 지정 → 접속 정보 → 검사 → 노드 그룹. 같은 단계 레일·로그 중심 배치(§12.6.1).
// 게이트(D10): 실패가 있으면 계속할 수 없고, 경고·수집 실패만 있으면 「N건 확인」(확인자 기록) 뒤 계속한다.
// 노드를 바꾸지 않는 조회형 — SSH 계정은 `useSshAccess` 가 자동 입력한다.
import { BusyLabel } from '@/components/ui/button';
import { SHEET_TH } from '@/components/ui/sheet';
import { useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, CheckCircle2, Play, Search, Square } from 'lucide-react';
import { EmptyState, InfoHint, RunProgress, StepRail, SwitchToggle, useToast } from '@/components/common';
import type { StepRailItem } from '@/components/common';
import { MacCard } from '@/components/ui/MacCard';
import { useRunCancel } from '@/hooks/useRunCancel';
import { streamLogged, useRunLog } from '@/hooks/useRunLog';
import {
  useAckNodeInspectRun, useInvalidateNodeInspector, useNodeInspectGate, usePrejoinComplete, usePrejoinGroups,
} from '@/hooks/useNodeInspector';
import { nodeInspectorApi } from '@/services/api';
import { formatApiError, cn, formatNumber } from '@/lib/utils';
import type { NodeInspectCheck, NodeInspectGate, NodeInspectRun, PrejoinHostRow } from '@/types';
import { CDP_GROUP } from './checkForm';
import { SshAccessFields } from './SshAccessFields';
import { ValidationsTable } from './ValidationsTable';
import { sshReady, sshRequest } from './sshAccess';
import { useSshAccess } from './useSshAccess';
import { fieldClass } from '@/components/ui/input';

type Step = 'hosts' | 'access' | 'checks' | 'group';
const STEPS: ReadonlyArray<readonly [Step, string]> = [
  ['hosts', '노드 지정'], ['access', '접속 정보'], ['checks', '검사'], ['group', '노드 그룹'],
];
const INPUT = cn(fieldClass, 'w-full h-8 px-3 text-sm');
const BTN = 'inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50';
const PRIMARY = `${BTN} bg-primary text-primary-foreground hover:bg-primary/90`;
const SECONDARY = `${BTN} border border-border text-foreground hover:bg-secondary`;

function errText(e: unknown) {
  return e instanceof Error && !('response' in e) ? e.message : formatApiError(e);
}

export function PrejoinWizard({ clusterId, clusterName, checks, canOperate, withHint, ariaWithHint }: {
  clusterId: string;
  clusterName: string;
  checks: NodeInspectCheck[];
  canOperate: boolean;
  withHint: (s: string) => string;
  ariaWithHint: (s: string) => string;
}) {
  const toast = useToast();
  const runLog = useRunLog();
  const abortRef = useRef<AbortController | null>(null);
  const running = runLog.running;
  const [runId, setRunId] = useState<string | null>(null);
  const { stop, stopping } = useRunCancel(running ? runId : null, (id) => nodeInspectorApi.cancelRun(clusterId, id));
  const invalidate = useInvalidateNodeInspector();

  const [step, setStep] = useState<Step>('hosts');
  // 1단계
  const [hostsText, setHostsText] = useState('');
  const [port, setPort] = useState(22);
  const [rows, setRows] = useState<PrejoinHostRow[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  // 2단계 — 노드 추가 전 검사는 SSH 로만 읽으므로 처음부터 켜 둔다
  const { ssh, setSsh } = useSshAccess(true);
  // 3단계
  const [withCdp, setWithCdp] = useState(false);
  const [run, setRun] = useState<NodeInspectRun | null>(null);
  const [problemsOnly, setProblemsOnly] = useState(false);
  // 4단계
  const [groupIds, setGroupIds] = useState<string[] | null>(null);
  const [done, setDone] = useState<NodeInspectRun | null>(null);

  const gateQ = useNodeInspectGate(clusterId, 'prejoin', run?.id ?? null, !!run && run.status === 'done');
  const gate: NodeInspectGate | null = run ? (gateQ.data ?? null) : null;
  const ack = useAckNodeInspectRun(clusterId);
  const complete = usePrejoinComplete(clusterId);

  const hosts = useMemo(() => (rows ?? []).filter((r) => picked.includes(r.host)), [rows, picked]);
  const hostNames = hosts.map((h) => h.host);
  const groupsQ = usePrejoinGroups(clusterId, hostNames, step === 'group');
  const chosenGroups = groupIds ?? (groupsQ.data ?? []).filter((g) => g.hosts.length > 0).map((g) => g.id);

  const prejoinChecks = checks.filter((c) => c.enabled && c.modes.includes('prejoin') && (withCdp || c.group !== CDP_GROUP));
  const sshChecks = prejoinChecks.filter((c) => c.sources.includes('ssh')).length;

  const reached: Record<Step, boolean> = {
    hosts: true,
    access: hosts.length > 0,
    checks: hosts.length > 0 && sshReady(ssh) && ssh.enabled,
    group: !!gate?.ready,
  };
  const order = STEPS.map(([k]) => k);
  const idx = order.indexOf(step);
  const rail: StepRailItem[] = STEPS.map(([id, label], i) => {
    const sub = id === 'hosts' && rows ? `${formatNumber(hosts.length)}대 선택 · 확인 ${formatNumber(rows.length)}대`
      : id === 'access' && i < idx ? `${ssh.username.trim()}:${ssh.port}${ssh.useSudo ? ' · sudo' : ''}`
        : id === 'checks' && run ? (run.status === 'done'
          ? `실패 ${formatNumber(run.summary.fail ?? 0)} · 경고 ${formatNumber(run.summary.warn ?? 0)} · 수집 실패 ${formatNumber(run.summary.error ?? 0)}` : '실행 실패')
          : id === 'group' && done ? '완료' : undefined;
    const failed = id === 'checks' && run && (run.status !== 'done' || (run.summary.fail ?? 0) > 0);
    const status = (id === step && running) ? 'running' : failed ? 'failed'
      : (i < idx || (id === 'group' && done)) ? 'done' : 'pending';
    return { id, label, status, sub };
  });

  // ── 1단계: 확인 ──
  const resolve = async () => {
    const ac = new AbortController();
    abortRef.current = ac;
    const res = await streamLogged<{ rows: PrejoinHostRow[]; existingCount: number; port: number }>(runLog, {
      title: `${clusterName} 노드 추가 전 — 호스트 확인`,
      url: nodeInspectorApi.prejoinResolveStreamUrl(clusterId),
      body: { hosts: hostsText, port },
      signal: ac.signal
    });
    abortRef.current = null;
    if (res.ok) {
      setRows(res.data.rows);
      setPicked(res.data.rows.filter((r) => r.ok).map((r) => r.host));
      setRun(null); setDone(null); setGroupIds(null);
    } else if (!res.aborted) {
      toast.error('호스트를 확인하지 못했습니다', errText(res.error));
    }
  };

  // ── 3단계: 검사 ──
  const inspect = async () => {
    const ac = new AbortController();
    abortRef.current = ac;
    setRun(null); setDone(null); setRunId(null);
    const res = await streamLogged<{ run: NodeInspectRun; gate: NodeInspectGate }>(runLog, {
      title: `${clusterName} 노드 추가 전 검사`,
      url: nodeInspectorApi.prejoinStreamUrl(clusterId),
      body: { hosts: hosts.map((h) => ({ name: h.host, address: h.address })), ssh: sshRequest(ssh),
        groups: withCdp ? [...new Set(prejoinChecks.map((c) => c.group))] : null },
      signal: ac.signal,
      onEvent: (evt) => { if (evt.type === 'run') setRunId(String(evt.id)); },
    });
    abortRef.current = null;
    void invalidate();
    if (res.ok && res.data.run.status !== 'cancelled') setRun(res.data.run);
    else if (!res.ok && !res.aborted) toast.error('노드 추가 전 검사 실패', errText(res.error));
  };

  const doAck = async () => {
    if (!run) return;
    try {
      const r = await ack.mutateAsync({ runId: run.id, note: '노드 추가 전 마법사' });
      setRun(r);
      void gateQ.refetch();
    } catch (e) {
      toast.error('확인하지 못했습니다', formatApiError(e));
    }
  };

  const finish = async () => {
    if (!run) return;
    try {
      const r = await complete.mutateAsync({ runId: run.id, groupIds: chosenGroups });
      setDone(r.run);
      toast.success('노드 추가 전 검사 완료', `#${r.run.seq} · ${r.run.prejoin?.decision?.by ?? ''}`);
    } catch (e) {
      toast.error('완료하지 못했습니다', formatApiError(e));
    }
  };

  // ── 게이트 바(D10) ──
  const gateBar = () => {
    if (!run || step === 'hosts' || step === 'access') return null;
    if (run.status !== 'done') {
      return <p role="alert" className="text-sm text-status-critical">검사 실패 — {run.error}</p>;
    }
    if (!gate) return null;
    if (gate.state === 'blocked') {
      return <p role="alert" className="text-sm text-status-critical">{gate.reason}</p>;
    }
    if (gate.attention > 0 && (gate.state === 'needs_ack' || gate.state === 'ready')) {
      const acked = gate.ready;
      return (
        <label className="flex items-start gap-2 text-sm text-foreground">
          <input type="checkbox" checked={acked || ack.isPending} disabled={acked || !canOperate || ack.isPending}
            onChange={() => { void doAck(); }} className="mt-0.5 accent-primary" />
          <span>
            경고·수집 실패 {gate.attention}건 확인{' '}
            <span className="text-xs text-muted-foreground">{acked ? `— ${gate.ack?.by ?? ''}` : '(확인자 기록)'}</span>
          </span>
        </label>
      );
    }
    return (
      <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <CheckCircle2 className="h-4 w-4" aria-hidden /> {gate.reason}
      </p>
    );
  };

  const next = () => setStep(order[Math.min(idx + 1, order.length - 1)]);
  const prev = () => setStep(order[Math.max(idx - 1, 0)]);

  const actionBar = () => {
    if (running) {
      return (
        <div className="w-full space-y-2">
          <RunProgress />
          <button type="button" onClick={() => (step === 'hosts' ? abortRef.current?.abort() : void stop())}
            disabled={step !== 'hosts' && (stopping || !runId)} className={`${SECONDARY} w-full`}>
            <Square className="h-4 w-4 fill-current" aria-hidden /> {stopping ? '중지 중' : '중지'}
          </button>
        </div>
      );
    }
    const back = idx > 0 && !done ? (
      <button type="button" onClick={prev} className={SECONDARY}><ArrowLeft className="h-4 w-4" aria-hidden /> 이전</button>
    ) : null;
    if (step === 'hosts') {
      return (
        <div className="flex gap-2">
          <button type="button" onClick={() => { void resolve(); }} disabled={!canOperate || !hostsText.trim()}
            title={withHint('이름 해석·포트 응답·이미 노드인지 확인(노드에 로그인하지 않음)')} aria-label={ariaWithHint('확인')}
            className={`${rows ? SECONDARY : PRIMARY} flex-1`}>
            <Search className="h-4 w-4" aria-hidden /> 확인
          </button>
          {rows && (
            <button type="button" onClick={next} disabled={hosts.length === 0} className={`${PRIMARY} flex-1`}
              title={hosts.length === 0 ? '검사할 호스트를 하나 이상 고르세요' : '다음'}>
              다음 <ArrowRight className="h-4 w-4" aria-hidden />
            </button>
          )}
        </div>
      );
    }
    if (step === 'access') {
      return (
        <div className="flex gap-2">
          {back}
          <button type="button" onClick={next} disabled={!reached.checks} className={`${PRIMARY} flex-1`}
            title={reached.checks ? '다음' : 'SSH 계정과 비밀번호 또는 개인 키를 넣으세요'}>
            다음 <ArrowRight className="h-4 w-4" aria-hidden />
          </button>
        </div>
      );
    }
    if (step === 'checks') {
      return (
        <div className="flex gap-2">
          {back}
          <button type="button" onClick={() => { void inspect(); }} disabled={!canOperate || !reached.checks}
            title={withHint('새 호스트에 SSH 로 한 번씩 접속해 조회 명령 묶음으로 검사(저장하는 것은 결과뿐)')}
            aria-label={ariaWithHint(run ? '다시 검사' : '검사 실행')}
            className={`${run ? SECONDARY : PRIMARY} flex-1`}>
            <Play className="h-4 w-4" aria-hidden /> {run ? '다시 검사' : '검사 실행'}
          </button>
          {run && (
            <button type="button" onClick={next} disabled={!gate?.ready} className={`${PRIMARY} flex-1`}
              title={gate?.ready ? '다음' : (gate?.reason ?? '검사를 마치세요')}>
              계속 <ArrowRight className="h-4 w-4" aria-hidden />
            </button>
          )}
        </div>
      );
    }
    return (
      <div className="flex gap-2">
        {back}
        <button type="button" onClick={() => { void finish(); }} disabled={!canOperate || !!done || complete.isPending || !gate?.ready}
          title={withHint(done ? '완료함' : '결정과 확인자를 실행 기록에 남긴다')} aria-label={ariaWithHint('완료')}
          className={`${PRIMARY} flex-1`} aria-busy={complete.isPending}>
          <BusyLabel busy={complete.isPending}><Check className="h-4 w-4" aria-hidden /> {done ? '완료함' : '완료'}</BusyLabel>
        </button>
      </div>
    );
  };

  // ── 왼쪽: 단계별 입력 ──
  const controls = () => {
    if (step === 'hosts') {
      return (
        <div className="space-y-3">
          <div>
            <label htmlFor="pj-hosts" className="mb-1 flex items-center gap-1 text-sm text-muted-foreground">
              호스트 <InfoHint text="FQDN 또는 IP. 줄·쉼표로 여러 개, 숫자 범위는 [01-10] (예: wk-[09-12].dc1.example.com, 10.20.4.[31-34]). 최대 200대." />
            </label>
            <textarea id="pj-hosts" value={hostsText} onChange={(e) => setHostsText(e.target.value)} rows={6}
              spellCheck={false} placeholder="wk-[09-12].dc1.example.com" className={cn(INPUT, 'h-auto py-2', 'font-mono text-xs resize-y')}
              onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && canOperate && !running) void resolve(); }} />
          </div>
          <div className="w-28">
            <label htmlFor="pj-port" className="mb-1 block text-sm text-muted-foreground">SSH 포트</label>
            <input id="pj-port" type="number" min={1} max={65535} value={port}
              onChange={(e) => setPort(Number(e.target.value) || 22)} className={`${INPUT} font-mono`} />
          </div>
        </div>
      );
    }
    if (step === 'access') {
      return (
        <div className="space-y-3">
          <p className="text-sm text-foreground">새 호스트 {formatNumber(hosts.length)}대</p>
          <SshAccessFields value={ssh} onChange={(v) => setSsh({ ...v, enabled: true })} sshCheckCount={sshChecks} />
        </div>
      );
    }
    if (step === 'checks') {
      return (
        <div className="space-y-2 text-sm">
          <p className="text-foreground">새 호스트 {formatNumber(hosts.length)}대 · 검사 {prejoinChecks.length}개</p>
          <SwitchToggle checked={withCdp} label="CDP 검사" disabled={running} hint="검사 중"
            onChange={(v) => { setWithCdp(v); setRun(null); setDone(null); }}
            title="Cloudera Data Services 1.5.4 호스트 요구사항도 본다. docker 경로와 앱 도메인은 검사 관리에서 바꾼다." />
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            K8S·에이전트 검사는 해당 없음
            <InfoHint text="아직 클러스터 노드가 아니라 K8S 노드 정보·에이전트 보고가 없다. SSH 검사(이름 해석·시간·스왑·THP·디스크·필수 명령·이전 클러스터 잔여물)만 판정하고, 이름 해석은 기존 노드 이름도 풀어 본다." />
          </p>
        </div>
      );
    }
    return (
      <div className="space-y-2 text-sm">
        <p className="text-foreground">새 호스트 {formatNumber(hosts.length)}대 · 검사 #{run?.seq}</p>
        {done?.prejoin?.decision && (
          <p className="text-xs text-muted-foreground">{done.prejoin.decision.by} 완료 · {new Date(done.prejoin.decision.at).toLocaleString()}</p>
        )}
      </div>
    );
  };

  // ── 오른쪽 아래: 단계별 결과 ──
  const resultCard = () => {
    if (step === 'hosts' || step === 'access') {
      if (!rows) return <EmptyState compact icon={Search} title="호스트를 넣고 확인하세요" />;
      return (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th scope="col" className={cn(SHEET_TH, 'w-9')}><span className="sr-only">선택</span></th>
                <th scope="col" className={cn(SHEET_TH, 'px-2')}>호스트</th>
                <th scope="col" className={cn(SHEET_TH, 'px-2')}>주소</th>
                <th scope="col" className={cn(SHEET_TH, 'px-2')}>{port} 응답</th>
                <th scope="col" className={cn(SHEET_TH, 'px-2')}>상태</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const on = picked.includes(r.host);
                const usable = r.resolved && !r.existing;
                return (
                  <tr key={r.host} className="border-b border-border/50 align-top">
                    <td className="px-3 py-2">
                      <input type="checkbox" checked={on} disabled={!usable || step !== 'hosts'} aria-label={`${r.host} 선택`}
                        onChange={() => setPicked((p) => (on ? p.filter((x) => x !== r.host) : [...p, r.host]))}
                        className="accent-primary" />
                    </td>
                    <td className="px-2 py-2 font-mono text-xs">{r.host}</td>
                    <td className="px-2 py-2 font-mono text-xs text-muted-foreground">{r.address ?? '없음'}</td>
                    <td className="px-2 py-2 text-xs tabular-nums text-muted-foreground">{r.portOpen ? `${formatNumber(r.latencyMs ?? 0)}ms` : '없음'}</td>
                    <td className={`px-2 py-2 text-xs ${r.ok ? 'text-muted-foreground' : 'text-status-warning'}`}>
                      {r.existing ? '이미 클러스터 노드' : r.ok ? '사용 가능' : (r.error ?? '확인 실패')}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      );
    }
    if (step === 'checks') {
      if (!run) return <EmptyState compact icon={Play} title="검사를 실행하세요" />;
      if (run.status !== 'done') return <EmptyState compact icon={Play} title="검사 실패" description={run.error ?? undefined} />;
      return (
        <div>
          <div className="flex items-center justify-end px-3 py-2">
            <label className="flex items-center gap-2 text-xs text-foreground font-semibold">
              <input type="checkbox" checked={problemsOnly} onChange={(e) => setProblemsOnly(e.target.checked)} className="accent-primary" />
              문제만 보기
            </label>
          </div>
          <ValidationsTable findings={run.findings ?? []} problemsOnly={problemsOnly} />
        </div>
      );
    }
    if (groupsQ.isLoading) return <EmptyState compact icon={Search} title="노드 그룹을 불러오는 중" />;
    const groups = groupsQ.data ?? [];
    if (groups.length === 0) {
      return <EmptyState compact icon={CheckCircle2} title="노드 그룹 없음 — 모든 서비스 기본 설정을 따릅니다" />;
    }
    return (
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th scope="col" className={cn(SHEET_TH, 'w-9')}><span className="sr-only">선택</span></th>
              <th scope="col" className={cn(SHEET_TH, 'px-2')}>서비스</th>
              <th scope="col" className={cn(SHEET_TH, 'px-2')}>그룹</th>
              <th scope="col" className={cn(SHEET_TH, 'px-2')}>패턴</th>
              <th scope="col" className={cn(SHEET_TH, 'px-2')}>드는 새 호스트</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => {
              const on = chosenGroups.includes(g.id);
              return (
                <tr key={g.id} className="border-b border-border/50 align-top">
                  <td className="px-3 py-2">
                    <input type="checkbox" checked={on} disabled={!!done} aria-label={`${g.service} ${g.name} 선택`}
                      onChange={() => setGroupIds(on ? chosenGroups.filter((x) => x !== g.id) : [...chosenGroups, g.id])}
                      className="accent-primary" />
                  </td>
                  <td className="px-2 py-2 text-xs text-muted-foreground">{g.service}</td>
                  <td className="px-2 py-2 text-xs text-foreground">{g.name}</td>
                  <td className="px-2 py-2 font-mono text-xs text-muted-foreground">{g.nodePattern}</td>
                  <td className="px-2 py-2 font-mono text-xs text-foreground">{g.hosts.length ? g.hosts.join(', ') : '없음'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };

  const resultTitle = step === 'checks' ? '검사 결과' : step === 'group' ? '노드 그룹' : '호스트 확인';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[320px_minmax(0,1fr)] gap-3 lg:h-[calc(100vh-var(--topbar-h)-10rem)] lg:min-h-[560px]">
      <MacCard title="노드 추가 전" rootClassName="min-w-0 flex flex-col lg:min-h-0" bodyPadding="p-0" className="flex flex-col flex-1 min-h-0">
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-4">
          <StepRail steps={rail} label="마법사 단계" selected={step}
            onSelect={(id) => { if (!running && !done && reached[id as Step]) setStep(id as Step); }} />
          <div className="border-t border-border pt-3">{controls()}</div>
        </div>
        <div className="border-t border-border p-3 space-y-2">
          {gateBar()}
          {actionBar()}
        </div>
      </MacCard>
      <div className="min-w-0 min-h-0 flex flex-col gap-3">

        <MacCard title={resultTitle} rootClassName="min-w-0 flex-[3] flex flex-col min-h-[320px] lg:min-h-0"
          bodyPadding="p-0" className="flex-1 min-h-0 overflow-y-auto">
          {resultCard()}
        </MacCard>
      </div>
    </div>
  );
}
