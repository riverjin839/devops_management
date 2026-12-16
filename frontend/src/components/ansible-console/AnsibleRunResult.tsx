import { useMemo, useState } from 'react';
import { Loader2, RotateCcw, Square } from 'lucide-react';
import { EmptyState, ErrorState, ExecOutputTabs, SegTabs } from '@/components/common';
import { MacCard } from '@/components/ui/MacCard';
import { LevelIcon } from '@/components/manager/badges';
import { BTN, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { cn, formatDateTime } from '@/lib/utils';
import type { ManagerLevel, PlaybookRunHistoryEntry } from '@/types';

/** 플레이북 실행 이력과 모듈 실행 기록이 함께 쓰는 모양. */
export type AnsibleRunView = Pick<PlaybookRunHistoryEntry,
  'id' | 'status' | 'triggeredByUsername' | 'message' | 'stats' | 'rawOutput' | 'durationMs' | 'startedAt'> & { trigger?: string };

interface HostStat { ok?: number; changed?: number; failures?: number; unreachable?: number; skipped?: number }
interface TaskIssue { task?: string; host?: string; msg?: string }
interface HostOutput { host: string; rc?: number | null; stdout?: string; stderr?: string }

const RUN_LEVEL: Record<string, ManagerLevel> = { healthy: 'ok', warning: 'warning', critical: 'critical' };
const RUN_LABEL: Record<string, string> = { healthy: '정상', warning: '변경·경고', critical: '실패', cancelled: '취소됨', running: '실행 중' };
const TRIGGER_LABEL: Record<string, string> = { manual: '수동', check_matrix: '점검 매트릭스', schedule: '예약' };

function hostLevel(s: HostStat, ignoreChanged = false): ManagerLevel {
  if (s.failures || s.unreachable) return 'critical';
  return s.changed && !ignoreChanged ? 'warning' : 'ok';
}
const RANK: Record<ManagerLevel, number> = { critical: 0, unknown: 1, warning: 2, ok: 3 };

function fmtDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}초` : `${Math.floor(s / 60)}분 ${s % 60}초`;
}

/** 실패·접속 불가 호스트 — 「실패만 다시」의 limit. */
function problemHosts(run: AnsibleRunView | null): string[] {
  const hosts = (run?.stats?.hosts ?? {}) as Record<string, HostStat>;
  return Object.entries(hosts).filter(([, s]) => hostLevel(s) === 'critical').map(([h]) => h);
}

type View = 'hosts' | 'raw' | 'history';
const VIEWS = [['hosts', '호스트'], ['raw', '원문'], ['history', '이력']] as const;

const NUM = cn(SHEET_TD, 'text-right tabular-nums');

export function AnsibleRunResult({
  title, run, runs, runsError, onRetryRuns, running, currentTask, onCancel, onPickRun, onRetryFailed, retryDisabled, retryHint,
  ignoreChanged = false, historyCommand,
}: {
  title: string;
  run: AnsibleRunView | null;
  runs: AnsibleRunView[];
  runsError: unknown;
  onRetryRuns: () => void;
  running: boolean;
  currentTask: string;
  onCancel: () => void;
  onPickRun: (id: string) => void;
  onRetryFailed: (hosts: string[]) => void;
  retryDisabled: boolean;
  retryHint: string;
  /** command·shell 처럼 늘 changed 인 모듈 — changed 를 정상으로 본다. */
  ignoreChanged?: boolean;
  /** 주면 이력 시트에 「명령」 열을 그린다(모듈 실행). */
  historyCommand?: (r: AnsibleRunView) => string;
}) {
  const [view, setView] = useState<View>('hosts');
  const [showOk, setShowOk] = useState(false);
  const [hostFilter, setHostFilter] = useState<string | null>(null);
  const [outputHost, setOutputHost] = useState<string | null>(null);

  const stats = run?.stats ?? {};
  const rows = useMemo(() => Object.entries((stats.hosts ?? {}) as Record<string, HostStat>)
    .map(([host, s]) => ({ host, s, level: hostLevel(s, ignoreChanged) }))
    .sort((a, b) => RANK[a.level] - RANK[b.level] || a.host.localeCompare(b.host)), [stats.hosts, ignoreChanged]);
  const outputs = stats.outputs as HostOutput[] | undefined;
  const issues = useMemo(() => [
    ...(((stats.failedTasks ?? []) as TaskIssue[]).map((t) => ({ ...t, kind: 'failed' }))),
    ...(((stats.unreachableTasks ?? []) as TaskIssue[]).map((t) => ({ ...t, kind: 'unreachable' }))),
  ].filter((t) => !hostFilter || t.host === hostFilter), [stats.failedTasks, stats.unreachableTasks, hostFilter]);
  const okRows = rows.filter((r) => r.level === 'ok');
  const shown = showOk ? rows : rows.filter((r) => r.level !== 'ok');
  const failed = problemHosts(run);
  const shownOutput = outputs?.find((o) => o.host === (outputHost ?? shown[0]?.host ?? rows[0]?.host));
  const runLevel = run && ignoreChanged && run.status === 'warning' && !stats.totals?.unreachable ? 'healthy' : run?.status;

  const header = running ? (
    <span className="inline-flex min-w-0 items-center gap-2 text-sm">
      <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" aria-hidden="true" />
      <span className="truncate text-muted-foreground">{currentTask || '시작 중'}</span>
    </span>
  ) : run ? (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-2 text-sm">
      <LevelIcon level={RUN_LEVEL[runLevel ?? ''] ?? 'unknown'} />
      <span className="font-medium">{RUN_LABEL[runLevel ?? ''] ?? runLevel}</span>
      <span className="text-muted-foreground tabular-nums">
        {formatDateTime(run.startedAt)} · {fmtDuration(run.durationMs)}
        {run.triggeredByUsername ? ` · ${run.triggeredByUsername}` : ''}
      </span>
    </span>
  ) : undefined;

  const actions = running ? (
    <button type="button" onClick={onCancel} className={BTN}><Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />중지</button>
  ) : failed.length > 0 ? (
    <button type="button" onClick={() => onRetryFailed(failed)} disabled={retryDisabled} title={retryHint} aria-label={retryHint}
      className={BTN}><RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />실패만 다시</button>
  ) : undefined;

  return (
    <MacCard
      title={title}
      titleExtra={header}
      actions={actions}
      rootClassName="min-w-0 flex flex-col flex-1 min-h-0"
      bodyPadding="p-0"
      className="flex flex-1 min-h-0 flex-col"
    >
      <div className="border-b border-border px-3 py-2">
        <SegTabs mode="tabs" label="결과 보기" value={view} onChange={setView} options={VIEWS} idPrefix="ansible-result" />
      </div>
      <div id={`ansible-result-panel-${view}`} role="tabpanel" aria-labelledby={`ansible-result-tab-${view}`} className="flex-1 min-h-0 overflow-auto">
        {view === 'history' ? (
          runsError ? (
            <div className="p-3"><ErrorState compact error={runsError} title="실행 이력을 불러오지 못했습니다" onRetry={onRetryRuns} /></div>
          ) : runs.length === 0 ? (
            <EmptyState compact title="실행 이력 없음" />
          ) : (
            <table className="w-full border-collapse text-sm">
              <thead className="sticky top-0">
                <tr>
                  <th className={SHEET_TH} aria-label="상태" />
                  <th className={SHEET_TH}>시각</th>
                  <th className={SHEET_TH}>실행자</th>
                  {historyCommand && <th className={SHEET_TH}>명령</th>}
                  <th className={cn(SHEET_TH, 'text-right')}>소요</th>
                  <th className={SHEET_TH}>결과</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id} className={cn('hover:bg-secondary/40', r.id === run?.id && 'bg-secondary/60')}>
                    <td className={SHEET_TD}><LevelIcon level={RUN_LEVEL[r.status] ?? 'unknown'} /></td>
                    <td className={cn(SHEET_TD, 'whitespace-nowrap tabular-nums')}>
                      <button type="button" className="text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={() => { onPickRun(r.id); setView('hosts'); setHostFilter(null); setOutputHost(null); }}>
                        {formatDateTime(r.startedAt)}
                      </button>
                    </td>
                    <td className={SHEET_TD}>{r.triggeredByUsername ?? TRIGGER_LABEL[r.trigger ?? ''] ?? r.trigger}</td>
                    {historyCommand && <td className={cn(SHEET_TD, 'max-w-[320px] truncate font-mono text-xs')} title={historyCommand(r)}>{historyCommand(r)}</td>}
                    <td className={NUM}>{fmtDuration(r.durationMs)}</td>
                    <td className={cn(SHEET_TD, 'max-w-[480px] truncate text-muted-foreground')} title={r.message ?? ''}>{r.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        ) : !run ? (
          <EmptyState compact icon={running ? Loader2 : undefined} title={running ? '실행 중' : '실행 결과 없음'} />
        ) : view === 'raw' ? (
          <div className="p-3"><ExecOutputTabs stdout={run.rawOutput ?? ''} stderr="" maxHeight="max-h-none" /></div>
        ) : rows.length === 0 ? (
          <div className="p-3 text-sm text-status-critical">{run.message}</div>
        ) : (
          <>
            <table className="w-full border-collapse text-sm">
              <thead className="sticky top-0">
                <tr>
                  <th className={SHEET_TH} aria-label="상태" />
                  <th className={SHEET_TH}>호스트</th>
                  <th className={cn(SHEET_TH, 'text-right')}>ok</th>
                  <th className={cn(SHEET_TH, 'text-right')}>changed</th>
                  <th className={cn(SHEET_TH, 'text-right')}>failed</th>
                  <th className={cn(SHEET_TH, 'text-right')}>unreachable</th>
                  <th className={cn(SHEET_TH, 'text-right')}>skipped</th>
                </tr>
              </thead>
              <tbody>
                {shown.map(({ host, s, level }) => (
                  <tr key={host} className={cn('hover:bg-secondary/40', hostFilter === host && 'bg-secondary/60')}>
                    <td className={SHEET_TD}><LevelIcon level={level} /></td>
                    <td className={cn(SHEET_TD, 'font-mono')}>
                      {outputs ? (
                        <button type="button" aria-pressed={shownOutput?.host === host}
                          onClick={() => setOutputHost(host)}
                          className="text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{host}</button>
                      ) : level === 'critical' ? (
                        <button type="button" aria-pressed={hostFilter === host}
                          onClick={() => setHostFilter(hostFilter === host ? null : host)}
                          className="text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{host}</button>
                      ) : host}
                    </td>
                    <td className={NUM}>{s.ok ?? 0}</td>
                    <td className={cn(NUM, s.changed && 'text-status-warning')}>{s.changed ?? 0}</td>
                    <td className={cn(NUM, s.failures && 'font-semibold text-status-critical')}>{s.failures ?? 0}</td>
                    <td className={cn(NUM, s.unreachable && 'font-semibold text-status-critical')}>{s.unreachable ?? 0}</td>
                    <td className={NUM}>{s.skipped ?? 0}</td>
                  </tr>
                ))}
                {!showOk && okRows.length > 0 && (
                  <tr>
                    <td colSpan={7} className="border-b border-border px-1.5">
                      <button type="button" onClick={() => setShowOk(true)} aria-expanded={false}
                        className="flex w-full items-center gap-2 py-1.5 pl-1.5 text-left text-sm hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        <LevelIcon level="ok" /><span className="text-xs text-muted-foreground">정상 {okRows.length}개</span>
                      </button>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            {shownOutput && (
              <div className="border-t border-border p-3">
                <div className="mb-2 flex items-center gap-2 text-sm">
                  <span className="font-mono font-medium">{shownOutput.host}</span>
                  {shownOutput.rc != null && <span className="text-xs text-muted-foreground tabular-nums">rc {shownOutput.rc}</span>}
                </div>
                <ExecOutputTabs stdout={shownOutput.stdout ?? ''} stderr={shownOutput.stderr ?? ''} maxHeight="max-h-[480px]" />
              </div>
            )}
            {!outputs && issues.length > 0 && (
              <table className="mt-3 w-full border-collapse text-sm">
                <thead>
                  <tr>
                    <th className={SHEET_TH}>호스트</th>
                    <th className={SHEET_TH}>태스크</th>
                    <th className={SHEET_TH}>결과</th>
                    <th className={SHEET_TH}>메시지</th>
                  </tr>
                </thead>
                <tbody>
                  {issues.map((t, i) => (
                    <tr key={`${t.host}-${t.task}-${i}`} className="align-top">
                      <td className={cn(SHEET_TD, 'whitespace-nowrap font-mono')}>{t.host}</td>
                      <td className={SHEET_TD}>{t.task}</td>
                      <td className={cn(SHEET_TD, 'whitespace-nowrap text-status-critical')}>{t.kind}</td>
                      <td className={cn(SHEET_TD, 'whitespace-pre-wrap break-all font-mono text-xs')}>{t.msg}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </div>
    </MacCard>
  );
}
