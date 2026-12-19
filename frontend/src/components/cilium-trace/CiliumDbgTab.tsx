import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronRight, Database, Download, Play, Save, Terminal, X } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { ConfirmDialog, LogViewer, EmptyState, useToast } from '@/components/common';
import { runLogged } from '@/hooks/useRunLog';
import { formatApiError } from '@/lib/utils';
import { MacCard } from '@/components/ui/MacCard';
import { useCanOperate } from '@/hooks/useCanOperate';
import { classifyCiliumCommand, ciliumRulesFromLabels, CILIUM_READONLY_LABELS } from '@/lib/ciliumCommand';
import { useCommands, useCreateCommand } from '@/hooks/useCommands';
import { agentLabel, type BpfKind, type BpfInspectResponse, BPF_KINDS, ciliumApi, type CiliumExecResponse } from './api';
import type { LogProps, AgentsState } from './types';
import { CONSOLE_GRID, INPUT, LABEL, RUN_BTN, SUB_BTN } from './constants';
import { toastForbidden } from './helpers';
import { ControlCard, RightColumn, ResultPlaceholder, RunAlert, StopButton, AgentSection } from './ConsoleParts';

// ── Tab 1·2: BPF 맵 조회 / 직접 명령 (cilium-dbg) ─────────────────────────────

export function CiliumDbgTab({ mode, clusterId, agentsState, runLog }: LogProps & {
  mode: 'bpf' | 'exec';
  clusterId: string;
  agentsState: AgentsState;
}) {
  const agents = agentsState.agents;
  const readyAgents = agents.filter((a) => a.ready);
  const toast = useToast();
  const fid = useId();
  const f = (k: string) => `${fid}-${k}`;
  const [kind, setKind] = useState<BpfKind>('endpoint');
  const [podName, setPodName] = useState<string>('');
  const [endpointId, setEndpointId] = useState<string>('');
  // 결과는 모드별로 보관한다 — 직접 명령 탭을 보고 와도 BPF 조회 결과가 남는다(§12.6.1-3).
  const [data, setData] = useState<BpfInspectResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 직접 명령은 operate 권한(서버 require_operator) — viewer 에게 입력은 보이고 실행만 비활성(§12.9, D-172).
  // 읽기 전용 allowlist 밖 명령은 서버가 admin 만 허용한다(D-171 ④) — 화면도 같은 판정으로 안내·확인한다.
  const { canOperate, role, withHint, ariaWithHint } = useCanOperate(clusterId);
  const isAdmin = role === 'admin';

  // ad-hoc 직접 명령 + 프리셋
  const [adhoc, setAdhoc] = useState('');
  const [adhocRes, setAdhocRes] = useState<CiliumExecResponse | null>(null);
  const [adhocErr, setAdhocErr] = useState<string | null>(null);
  const [adhocRan, setAdhocRan] = useState<{ cmd: string; pod: string } | null>(null);
  const [adhocBusy, setAdhocBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  // 판정 규칙은 서버 allowlist 응답을 우선 쓰고, 실패·로딩 중에는 같은 내용의 로컬 목록으로 폴백한다.
  const allowlistQ = useQuery({
    queryKey: ['cilium', 'exec-allowlist', clusterId],
    queryFn: () => ciliumApi.execAllowlist(clusterId),
    enabled: !!clusterId,
    staleTime: 10 * 60_000,
  });
  const allowLabels = allowlistQ.data?.commands?.length ? allowlistQ.data.commands : CILIUM_READONLY_LABELS;
  const rules = useMemo(() => ciliumRulesFromLabels(allowlistQ.data?.commands), [allowlistQ.data]);
  const verdict = useMemo(() => classifyCiliumCommand(adhoc, rules), [adhoc, rules]);
  const { data: presetsResp } = useCommands({ category: 'cilium' });
  const createCmd = useCreateCommand();
  const presets = presetsResp?.data ?? [];

  // 실행 중지 — 요청별 AbortController(조회·직접 명령·내보내기).
  const bpfAbort = useRef<AbortController | null>(null);
  const execAbort = useRef<AbortController | null>(null);
  useEffect(() => () => { bpfAbort.current?.abort(); execAbort.current?.abort(); }, []);

  const agentDesc = (name: string) => {
    const a = agents.find((x) => x.podName === name);
    return a ? agentLabel(a) : (name || '기본 에이전트');
  };

  const runAdhoc = useCallback(async () => {
    const v = classifyCiliumCommand(adhoc, rules);
    if (!clusterId || !v.args) return;
    const ac = new AbortController();
    execAbort.current = ac;
    setAdhocBusy(true); setAdhocErr(null);
    const r = await runLogged(runLog, {
      title: 'cilium-dbg 직접 명령',
      fn: () => ciliumApi.execCommand(clusterId, { commandArgs: v.args, podName: podName || undefined }, ac.signal)
    });
    if (r.ok) {
      setAdhocRan({ cmd: v.args, pod: podName });
      setAdhocRes(r.data);
      if (r.data.error) setAdhocErr(r.data.error);
    } else if (!r.aborted) {
      setAdhocErr(formatApiError(r.error));
      toastForbidden(toast, 'cilium-dbg 직접 명령', r.error);
    }
    execAbort.current = null;
    setAdhocBusy(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runLog 함수들은 안정적, agentDesc 는 agents 로 결정
  }, [clusterId, adhoc, podName, agents, rules]);

  // 실행 버튼·Enter 공통 진입 — 조회 명령은 확인 없이 바로, 목록 밖 명령만 danger 확인창(§12.6.1-1).
  const adhocBlockedReason = !canOperate
    ? withHint('')
    : !verdict.args
      ? '실행할 명령을 입력하세요'
      : !verdict.readOnly && !isAdmin
        ? `읽기 전용 목록 밖 명령은 admin 만 실행할 수 있습니다 (${verdict.reason ?? verdict.subcommand})`
        : undefined;
  const requestRun = () => {
    if (adhocBusy || adhocBlockedReason) return;
    if (verdict.readOnly) void runAdhoc();
    else setConfirmOpen(true);
  };

  const savePreset = useCallback(async () => {
    const cmd = adhoc.trim();
    if (!cmd) return;
    const desc = window.prompt('프리셋 설명(라벨)을 입력하세요', cmd);
    if (desc == null) return;
    const full = cmd.startsWith('cilium-dbg') ? cmd : `cilium-dbg ${cmd}`;
    const r = await runLogged(runLog, {
      title: '프리셋 저장',
      fn: () => createCmd.mutateAsync({
        category: 'cilium',
        command: full,
        description: desc || cmd,
        importance: 'medium',
        tags: 'cilium,bpf',
      })
    });
    if (!r.ok && !r.aborted) toastForbidden(toast, '프리셋 저장', r.error);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runLog 함수들은 안정적
  }, [adhoc, createCmd]);

  useEffect(() => {
    if (!podName && readyAgents.length > 0) setPodName(readyAgents[0].podName);
  }, [readyAgents, podName]);

  const canQuery = !loading && !(kind === 'policy' && !endpointId);
  const run = useCallback(async () => {
    if (!clusterId) return;
    const ac = new AbortController();
    bpfAbort.current = ac;
    setLoading(true);setError(null);
    const spec = BPF_KINDS.find((k) => k.id === kind);
    const r = await runLogged(runLog, {
      title: `BPF 맵 조회 · ${spec?.label ?? kind}`,
      fn: () => ciliumApi.bpfInspect(clusterId, {
        kind,
        podName: podName || undefined,
        endpointId: kind === 'policy' ? (endpointId || undefined) : undefined,
      }, ac.signal)
    });
    if (r.ok) {
      setData(r.data);
      if (r.data.error) setError(r.data.error);
    } else if (!r.aborted) {
      setError(formatApiError(r.error));
      toastForbidden(toast, 'BPF 맵 조회', r.error);
    }
    bpfAbort.current = null;
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runLog 함수들은 안정적, agentDesc 는 agents 로 결정
  }, [clusterId, kind, podName, endpointId, agents]);
  const requestQuery = () => { if (canQuery) void run(); };

  const saveBlob = (blob: Blob, name: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  };

  const [downloading, setDownloading] = useState(false);
  const downloadRaw = useCallback(async () => {
    if (!data || !clusterId) return;
    // 텍스트 결과는 이미 받은 원본을 그대로 저장한다.
    if (!data.rawOmitted) {
      if (data.raw) saveBlob(new Blob([data.raw], { type: 'text/plain' }), `cilium-bpf-${data.kind}-${Date.now()}.txt`);
      return;
    }
    const ac = new AbortController();
    bpfAbort.current = ac;
    setDownloading(true);
    const r = await runLogged(runLog, {
      title: `BPF 원본 내보내기 · ${data.kind}`,
      fn: () => ciliumApi.bpfDownload(clusterId, {
        kind: data.kind as BpfKind,
        podName: data.podName || undefined,
        endpointId: data.kind === 'policy' ? (endpointId || undefined) : undefined,
        format: 'json',
      }, ac.signal)
    });
    if (r.ok) saveBlob(r.data, `cilium-bpf-${data.kind}-${Date.now()}.json`);
    else if (!r.aborted) {
      setError(formatApiError(r.error));
      toastForbidden(toast, 'BPF 원본 내보내기', r.error);
    }
    bpfAbort.current = null;
    setDownloading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runLog 함수들은 안정적, agentDesc 는 agents 로 결정
  }, [data, clusterId, endpointId, agents]);

  const runTitle = adhocBlockedReason ?? (verdict.readOnly ? '조회 명령 실행' : '실행 전 확인창이 열립니다');
  const runAria = !canOperate
    ? ariaWithHint('직접 명령 실행')
    : adhocBlockedReason ? `직접 명령 실행 — ${adhocBlockedReason}` : '직접 명령 실행';

  const isExec = mode === 'exec';
  const busy = isExec ? adhocBusy : (loading || downloading);
  const kindSpec = BPF_KINDS.find((k) => k.id === kind);

  const runBar = (
    <>
      <RunAlert message={isExec ? adhocErr : error} />
      {busy ? (
        <StopButton onClick={() => (isExec ? execAbort : bpfAbort).current?.abort()} />
      ) : isExec ? (
        <button
          type="button"
          onClick={requestRun}
          disabled={!!adhocBlockedReason}
          title={runTitle}
          aria-label={runAria}
          className={`${RUN_BTN} ${
            verdict.args && !verdict.readOnly
              ? 'bg-destructive text-destructive-foreground hover:bg-destructive/90'
              : 'bg-primary hover:bg-primary/90 text-primary-foreground'
          }`}
        >
          <Play className="w-4 h-4" aria-hidden />직접 명령 실행
        </button>
      ) : (
        <button
          type="button"
          onClick={requestQuery}
          disabled={!canQuery}
          title={kind === 'policy' && !endpointId ? 'endpoint ID 를 입력하세요' : '조회 명령 — 확인 없이 바로 실행됩니다'}
          className={`${RUN_BTN} bg-primary hover:bg-primary/90 text-primary-foreground`}
        >
          <Play className="w-4 h-4" aria-hidden />BPF 맵 조회
        </button>
      )}
      <p className="text-center text-xs text-muted-foreground">
        {isExec ? (
          <><kbd className="px-1 rounded border border-border bg-secondary">Enter</kbd> 로도 실행</>
        ) : (
          <>조회 전용 — 확인 없이 바로 실행됩니다</>
        )}
      </p>
    </>
  );

  return (
    <div className={CONSOLE_GRID}>
      <ControlCard runBar={runBar}>
        <AgentSection podName={podName} setPodName={setPodName} agentsState={agentsState} />

        {!isExec ? (
          <div className="px-4 py-3 space-y-3">
            <div>
              <label htmlFor={f('kind')} className={LABEL}>조회할 BPF 맵</label>
              <select
                id={f('kind')}
                value={kind}
                onChange={(e) => setKind(e.target.value as BpfKind)}
                aria-describedby={f('kindDesc')}
                className={INPUT}
              >
                {BPF_KINDS.map((k) => (
                  <option key={k.id} value={k.id}>{k.label}</option>
                ))}
              </select>
              <p id={f('kindDesc')} className="mt-1 text-xs text-muted-foreground font-mono">{kindSpec?.desc}</p>
            </div>
            {kind === 'policy' && (
              <div>
                <label htmlFor={f('epId')} className={LABEL}>endpoint ID</label>
                <input
                  id={f('epId')}
                  value={endpointId}
                  onChange={(e) => setEndpointId(e.target.value)}
                  onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); requestQuery(); } }}
                  placeholder="예: 1234"
                  className={`${INPUT} font-mono`}
                />
                <p className="mt-1 text-xs text-muted-foreground">정책을 조회할 endpoint 의 ID — Endpoints 맵에서 확인할 수 있습니다.</p>
              </div>
            )}
          </div>
        ) : (
          <div className="px-4 py-3 space-y-3">
            {presets.length > 0 && (
              <div>
                <label htmlFor={f('preset')} className={LABEL}>저장된 프리셋</label>
                <select
                  id={f('preset')}
                  value=""
                  onChange={(e) => { if (e.target.value) setAdhoc(e.target.value); }}
                  disabled={!canOperate}
                  title={withHint('저장된 프리셋을 입력란에 채웁니다')}
                  className={INPUT}
                >
                  <option value="">프리셋 선택…</option>
                  {presets.map((p) => {
                    const args = (p.command || '').replace(/^cilium-dbg\s+/, '');
                    const risky = !classifyCiliumCommand(args, rules).readOnly;
                    return (
                      <option key={p.id} value={args}>
                        {p.description || p.command}{risky ? ' (변경 명령)' : ''}
                      </option>
                    );
                  })}
                </select>
              </div>
            )}
            <div>
              <label htmlFor={f('adhoc')} className={`${LABEL} flex items-center gap-1`}>
                <Terminal className="w-3 h-3" aria-hidden />
                cilium-dbg 하위 명령
              </label>
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-mono text-muted-foreground" aria-hidden>cilium-dbg</span>
                <input
                  id={f('adhoc')}
                  value={adhoc}
                  onChange={(e) => setAdhoc(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                    e.preventDefault();
                    requestRun();
                  }}
                  disabled={!canOperate}
                  placeholder="예: status --verbose"
                  aria-describedby={`${f('verdict')} ${f('adhocHelp')}`}
                  title={withHint('cilium-dbg 뒤에 붙일 하위 명령')}
                  className={`${INPUT} flex-1 min-w-0 font-mono`}
                />
              </div>
              <p
                id={f('verdict')}
                aria-live="polite"
                className={`mt-1.5 text-xs flex items-start gap-1.5 ${!verdict.args || verdict.readOnly ? 'text-muted-foreground' : 'text-status-critical'}`}
              >
                {verdict.args && (
                  <>
                    <span className="shrink-0 rounded border border-current px-2 font-semibold">
                      {verdict.readOnly ? '조회 명령' : '변경 명령'}
                    </span>
                    <span>
                      {verdict.readOnly
                        ? '확인 없이 바로 실행됩니다.'
                        : `${verdict.reason ?? '읽기 전용 목록 밖 명령'} — ${isAdmin
                          ? '실행 전에 확인합니다.'
                          : 'admin 만 실행할 수 있습니다. 조회 명령으로 바꾸거나 admin 에게 요청하세요.'}`}
                    </span>
                  </>
                )}
              </p>
              <button
                type="button"
                onClick={savePreset}
                disabled={!adhoc.trim() || !canOperate}
                className={`${SUB_BTN} mt-2 w-full`}
                title={withHint('현재 명령을 프리셋으로 저장(주요 명령어 · category=cilium)')}
                aria-label={ariaWithHint('프리셋 저장')}
              >
                <Save className="w-3.5 h-3.5" aria-hidden /> 프리셋 저장
              </button>
            </div>
            <p id={f('adhocHelp')} className="text-xs text-muted-foreground">
              선택한 에이전트 파드에서 <code>cilium-dbg &lt;입력&gt;</code> 을 실행합니다(operator 이상). 읽기 전용 허용 목록의 조회 명령은 바로 실행되고,
              그 밖의 명령은 admin 만 확인창을 거쳐 실행할 수 있습니다. 임의 바이너리는 실행할 수 없고, 실행은 감사 로그에 기록됩니다.
            </p>
            <details className="group text-xs text-muted-foreground">
              <summary className="cursor-pointer select-none list-none flex items-center gap-1.5 hover:text-foreground">
                <ChevronRight className="w-3.5 h-3.5 group-open:rotate-90 transition-transform" aria-hidden />
                읽기 전용 허용 목록 ({allowLabels.length}개)
              </summary>
              <p className="mt-1 font-mono leading-relaxed break-words">{allowLabels.join(' · ')}</p>
            </details>
          </div>
        )}
      </ControlCard>

      <RightColumn>
        {!isExec ? (
          !data ? (
            <ResultPlaceholder
              icon={Database}
              title={loading ? 'cilium-dbg 실행 중…' : '조회한 BPF 맵이 없습니다.'}
              description="대상 BPF 맵을 고르고 'BPF 맵 조회'를 누르면 결과가 여기에 표시됩니다."
            />
          ) : (
            <MacCard
              title="조회 결과"
              titleExtra={<span className="text-sm font-mono text-muted-foreground truncate">{data.kind} · {data.podName}</span>}
              actions={(data.raw || data.rawOmitted) ? (
                <button
                  type="button"
                  onClick={downloadRaw}
                  disabled={busy}
                  className="h-8 px-3 text-sm font-medium bg-secondary hover:bg-secondary/80 border border-border rounded-xl transition-colors flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden /> 내보내기
                </button>
              ) : undefined}
              rootClassName="min-w-0 flex flex-col flex-1 min-h-0"
              bodyPadding="p-0"
              className="flex-1 min-h-0 overflow-auto"
            >
              {data.isJson && Array.isArray(data.parsed) ? (
                <BpfJsonTable rows={data.parsed} />
              ) : (data.raw || data.parsed) ? (
                <div className="p-3">
                  {/* 객체 형태 JSON 은 서버가 원본을 빼고 보내므로 파싱본을 펼쳐 보여 준다. */}
                  <LogViewer text={data.raw || JSON.stringify(data.parsed, null, 2)} maxHeight="max-h-none" />
                </div>
              ) : (
                <EmptyState compact title="출력이 없습니다." description="선택한 맵이 아무것도 돌려주지 않았습니다." />
              )}
            </MacCard>
          )
        ) : !adhocRes || !adhocRan ? (
          <ResultPlaceholder
            icon={Terminal}
            title={adhocBusy ? 'cilium-dbg 실행 중…' : '아직 실행 결과가 없습니다.'}
            description="cilium-dbg 하위 명령을 실행하면 출력이 여기에 표시됩니다."
          />
        ) : (
          <MacCard
            title="실행 결과"
            titleExtra={
              <span className="flex items-center gap-3 flex-wrap min-w-0 text-sm text-muted-foreground">
                <code className="font-mono truncate" title={`cilium-dbg ${adhocRan.cmd}`}>cilium-dbg {adhocRan.cmd}</code>
                {adhocRan.pod && <span className="font-mono truncate">{adhocRan.pod}</span>}
                {adhocRes.exitCode != null && <span className="font-mono">exit {adhocRes.exitCode}</span>}
                <span className="tabular-nums">{adhocRes.durationMs}ms</span>
              </span>
            }
            actions={
              <button
                type="button"
                onClick={() => { setAdhocRan(null); setAdhocRes(null); setAdhocErr(null); }}
                disabled={adhocBusy}
                aria-label="직접 명령 결과 닫기"
                title="직접 명령 결과 닫기"
                className="p-1 rounded-xl hover:bg-secondary disabled:opacity-50"
              >
                <X className="w-3.5 h-3.5" aria-hidden />
              </button>
            }
            rootClassName="min-w-0 flex flex-col flex-1 min-h-0"
            bodyPadding="p-3"
            className="flex-1 min-h-0 overflow-auto"
          >
            <LogViewer text={adhocRes.raw || '(출력 없음)'} maxHeight="max-h-none" />
          </MacCard>
        )}
      </RightColumn>

      <ConfirmDialog
        open={confirmOpen}
        danger
        title="쓰기·삭제 가능 cilium-dbg 명령 실행"
        description="읽기 전용 목록 밖 명령입니다. CNI 상태를 바꾸거나 되돌릴 수 없을 수 있습니다."
        confirmLabel="실행"
        busy={adhocBusy}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => { setConfirmOpen(false); void runAdhoc(); }}
      >
        <dl className="space-y-1 text-sm">
          <div className="flex gap-2"><dt className="text-muted-foreground w-20 flex-shrink-0">대상 파드</dt><dd className="font-mono break-all">{agentDesc(podName)}</dd></div>
          <div className="flex gap-2"><dt className="text-muted-foreground w-20 flex-shrink-0">명령</dt><dd className="font-mono break-all">cilium-dbg {verdict.args}</dd></div>
          <div className="flex gap-2"><dt className="text-muted-foreground w-20 flex-shrink-0">사유</dt><dd className="text-status-critical">{verdict.reason ?? '읽기 전용 목록 밖 명령'}</dd></div>
        </dl>
      </ConfirmDialog>
    </div>
  );
}

function BpfJsonTable({ rows }: { rows: Record<string, unknown>[] }) {
  const cols = useMemo(() => {
    const set = new Set<string>();
    for (const r of rows.slice(0, 50)) Object.keys(r).forEach((k) => set.add(k));
    return Array.from(set);
  }, [rows]);
  if (rows.length === 0) {
    return <EmptyState compact title="결과가 비어 있습니다." description="선택한 맵에 항목이 없습니다. 다른 맵이나 에이전트를 골라 다시 조회하세요." />;
  }
  // 스크롤은 결과 카드 본문 한 겹 — 표 자체에는 max-h 를 걸지 않는다(§12.6.1). 머리행은 카드 본문 기준 sticky.
  return (
    <table className="text-sm w-full border-collapse">
      <thead className="sticky top-0 bg-card">
        <tr>
          {cols.map((c) => (
            <th key={c} className="text-left px-3 py-2 border-b border-border font-medium text-xs text-muted-foreground whitespace-nowrap">
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className={i % 2 === 0 ? 'bg-background' : 'bg-secondary/15'}>
            {cols.map((c) => (
              <td key={c} className="px-3 py-1.5 border-b border-border/40 align-top max-w-[320px]">
                <span className="block truncate font-mono text-xs" title={String(r[c] ?? '')}>
                  {formatCell(r[c])}
                </span>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function formatCell(v: unknown): string {
  if (v == null) return '';
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return String(v);
  try { return JSON.stringify(v); } catch { return String(v); }
}
