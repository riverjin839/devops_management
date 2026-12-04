import { X, Terminal, AlertTriangle, XCircle, CheckCircle, History } from 'lucide-react';
import type { Playbook } from '@/types';
import { DoubleScrollX, LogViewer, useModalA11y } from '@/components/common';
import { StatusBadge, statusToVariant } from '@/components/common';
import { parseUTC } from '@/lib/utils';
import { usePlaybookRuns } from '@/hooks/usePlaybook';

interface PlaybookLogDialogProps {
  playbook: Playbook | null;
  onClose: () => void;
}

interface HostStat {
  ok?: number;
  changed?: number;
  failures?: number;
  unreachable?: number;
  skipped?: number;
}

interface FailedTask {
  task?: string;
  host?: string;
  msg?: string;
  stderr?: string;
  rc?: number;
}

/** Playbook 실행 결과 상세 로그 — last_result 의 모든 필드 (요약, 호스트별 통계, 실패 task, raw stdout) 표시.
 *  ESC / 배경 클릭 / X 로 닫음. raw output 은 공용 LogViewer(테마·필터·복사·줄바꿈)로 표시. */
export function PlaybookLogDialog({ playbook, onClose }: PlaybookLogDialogProps) {
  // ESC 닫기 · 포커스 트랩 · 초점 복원 (공용 훅) — playbook 이 있으면 열림
  const dialogRef = useModalA11y(!!playbook, onClose);
  // D-066 — 이전 실행 이력(append-only). 다이얼로그가 열려 있을 때만 조회.
  const { data: runHistory } = usePlaybookRuns(playbook?.id, !!playbook);

  if (!playbook) return null;

  const result = playbook.lastResult ?? {};
  const stats = (result.stats ?? {}) as Record<string, unknown>;
  const totals = (stats.totals ?? {}) as HostStat;
  const hosts = (stats.hosts ?? {}) as Record<string, HostStat>;
  // api 인터셉터가 응답 키를 깊게 camelCase 로 바꾼다(JSONB 안쪽까지) — snake_case 만 읽으면
  // 원문 출력·실패 태스크가 늘 "없음"으로 보였다. 둘 다 받는다(runLogLines 와 같은 방식).
  const failedTasks = ((stats.failedTasks ?? stats.failed_tasks) as FailedTask[] | undefined) ?? [];
  const unreachableTasks = ((stats.unreachableTasks ?? stats.unreachable_tasks) as FailedTask[] | undefined) ?? [];
  const returncode = stats.returncode as number | undefined;
  const message = result.message as string | undefined;
  const rawOutput = (result.rawOutput ?? result.raw_output) as string | undefined;
  const durationMs = (result.durationMs ?? result.duration_ms) as number | undefined;

  const isSuccess = (returncode === 0) || (totals.failures === 0 && totals.unreachable === 0);

  return (
    <>
      <div
        className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={`${playbook.name} 실행 로그`}
        className="fixed inset-4 sm:inset-10 z-50 bg-card border border-border rounded-md shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-border flex-shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <Terminal className="w-5 h-5 text-primary flex-shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold truncate">{playbook.name}</h2>
              <p className="text-xs text-muted-foreground truncate">
                실행 결과 상세
                {playbook.lastRunAt && ` · ${parseUTC(playbook.lastRunAt).toLocaleString('ko-KR')}`}
                {durationMs != null && ` · ${(durationMs / 1000).toFixed(2)}s`}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-md hover:bg-secondary text-muted-foreground hover:text-foreground"
            title="닫기"
            aria-label="닫기"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Summary */}
          <section>
            <SectionTitle icon={isSuccess ? CheckCircle : XCircle} title="실행 요약" tone={isSuccess ? 'success' : 'error'} />
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
              <SummaryCell label="종료 코드" value={returncode ?? '—'} accent={returncode === 0 || returncode == null ? 'neutral' : 'error'} />
              <SummaryCell label="정상"        value={totals.ok ?? 0}          accent="neutral" />
              <SummaryCell label="변경"        value={totals.changed ?? 0}     accent="warning" />
              <SummaryCell label="실패"        value={totals.failures ?? 0}    accent={(totals.failures ?? 0) > 0 ? 'error' : 'neutral'} />
              <SummaryCell label="접속 불가" value={totals.unreachable ?? 0} accent={(totals.unreachable ?? 0) > 0 ? 'error' : 'neutral'} />
              <SummaryCell label="건너뜀"      value={totals.skipped ?? 0}     accent="neutral" />
            </div>
            {message && (
              <p className="mt-3 text-sm text-muted-foreground bg-secondary/50 border border-border rounded-lg px-3 py-2">
                {message}
              </p>
            )}
          </section>

          {/* Per-host */}
          {Object.keys(hosts).length > 0 && (
            <section>
              <SectionTitle title="호스트별 결과" />
              <DoubleScrollX className="rounded-lg border border-border">
                <table className="w-full text-sm">
                  <thead className="bg-secondary/50">
                    <tr>
                      <th className="px-3 py-1.5 text-left font-medium">호스트</th>
                      <th className="px-3 py-1.5 text-right font-medium">정상</th>
                      <th className="px-3 py-1.5 text-right font-medium">변경</th>
                      <th className="px-3 py-1.5 text-right font-medium">실패</th>
                      <th className="px-3 py-1.5 text-right font-medium">접속 불가</th>
                      <th className="px-3 py-1.5 text-right font-medium">건너뜀</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono">
                    {Object.entries(hosts).map(([host, h]) => (
                      <tr key={host} className="border-t border-border">
                        <td className="px-3 py-1.5 truncate">{host}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{h.ok ?? 0}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{h.changed ?? 0}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{h.failures ?? 0}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{h.unreachable ?? 0}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{h.skipped ?? 0}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </DoubleScrollX>
            </section>
          )}

          {/* Failed tasks */}
          {failedTasks.length > 0 && (
            <section>
              <SectionTitle icon={XCircle} title={`실패한 태스크 (${failedTasks.length})`} tone="error" />
              <div className="space-y-2">
                {failedTasks.map((t, i) => (
                  <FailedTaskCard key={i} task={t} variant="failed" />
                ))}
              </div>
            </section>
          )}

          {/* Unreachable */}
          {unreachableTasks.length > 0 && (
            <section>
              <SectionTitle icon={AlertTriangle} title={`접속 불가 (${unreachableTasks.length})`} tone="warning" />
              <div className="space-y-2">
                {unreachableTasks.map((t, i) => (
                  <FailedTaskCard key={i} task={t} variant="unreachable" />
                ))}
              </div>
            </section>
          )}

          {/* 이전 실행 이력 (D-066) — 위 요약은 최신 1건 스냅샷이라, 지난 실행이 언제
              어떤 결과였는지는 이 이력에서만 확인할 수 있다. */}
          {runHistory && runHistory.length > 1 && (
            <section>
              <SectionTitle icon={History} title={`이전 실행 이력 (${runHistory.length}건)`} />
              <DoubleScrollX className="rounded-lg border border-border">
                <table className="w-full text-sm">
                  <thead className="bg-secondary/50">
                    <tr>
                      <th className="px-3 py-1.5 text-left font-medium">시각</th>
                      <th className="px-3 py-1.5 text-left font-medium">상태</th>
                      <th className="px-3 py-1.5 text-left font-medium">트리거</th>
                      <th className="px-3 py-1.5 text-left font-medium">실행자</th>
                      <th className="px-3 py-1.5 text-right font-medium">소요시간</th>
                      <th className="px-3 py-1.5 text-left font-medium">메시지</th>
                    </tr>
                  </thead>
                  <tbody>
                    {runHistory.map((r) => (
                      <tr key={r.id} className="border-t border-border">
                        <td className="px-3 py-1.5 whitespace-nowrap text-muted-foreground">
                          {parseUTC(r.startedAt).toLocaleString('ko-KR')}
                        </td>
                        <td className="px-3 py-1.5">
                          {/* 이력에 running(진행 중)·cancelled(취소) 도 있다 — 고정 캐스팅하면 없는 variant 로 깨진다. */}
                          {r.status === 'running' ? (
                            <StatusBadge variant="loading" label="실행 중" size="sm" />
                          ) : r.status === 'cancelled' ? (
                            <StatusBadge variant="neutral" label="취소됨" size="sm" />
                          ) : (
                            <StatusBadge variant={statusToVariant(r.status)} size="sm" />
                          )}
                        </td>
                        <td className="px-3 py-1.5 text-muted-foreground">
                          {r.trigger === 'check_matrix' ? '점검 매트릭스' : r.trigger === 'manual' ? '수동' : r.trigger}
                        </td>
                        <td className="px-3 py-1.5 text-muted-foreground">{r.triggeredByUsername || '—'}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">
                          {(r.durationMs / 1000).toFixed(2)}s
                        </td>
                        <td className="px-3 py-1.5 text-muted-foreground truncate max-w-xs">{r.message || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </DoubleScrollX>
            </section>
          )}

          {/* Raw output */}
          <section>
            <SectionTitle title="원본 출력 (stdout / stderr · 최대 5000자)" />
            {rawOutput ? (
              <LogViewer text={rawOutput} maxHeight="max-h-[40vh]" />
            ) : (
              <p className="text-sm text-muted-foreground italic px-3 py-2 bg-secondary/30 rounded">원본 출력 없음 — 실행 기록이 없거나 너무 짧아 저장되지 않았습니다.</p>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

function SectionTitle({
  title, icon: Icon, tone = 'neutral', inline = false,
}: {
  title: string;
  icon?: React.ComponentType<{ className?: string }>;
  tone?: 'neutral' | 'success' | 'warning' | 'error';
  inline?: boolean;
}) {
  const toneClass =
    tone === 'success' ? 'text-status-healthy'
    : tone === 'warning' ? 'text-status-warning'
    : tone === 'error' ? 'text-status-critical'
    : 'text-foreground';
  return (
    <div className={`flex items-center gap-1.5 ${inline ? '' : 'mb-2'}`}>
      {Icon && <Icon className={`w-4 h-4 ${toneClass}`} />}
      <h3 className={`text-sm font-semibold ${toneClass}`}>{title}</h3>
    </div>
  );
}

function SummaryCell({
  label, value, accent,
}: {
  label: string;
  value: number | string;
  accent: 'success' | 'warning' | 'error' | 'neutral';
}) {
  const cls =
    accent === 'success' ? 'text-status-healthy'
    : accent === 'warning' ? 'text-status-warning'
    : accent === 'error' ? 'text-status-critical'
    : 'text-foreground';
  return (
    <div className="bg-secondary/50 border border-border rounded-lg px-3 py-2">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`text-lg font-semibold tabular-nums ${cls}`}>{value}</p>
    </div>
  );
}

function FailedTaskCard({ task, variant }: { task: FailedTask; variant: 'failed' | 'unreachable' }) {
  const borderClass = variant === 'failed' ? 'border-status-critical/30 bg-status-critical/5' : 'border-status-warning/30 bg-status-warning/5';
  return (
    <div className={`border rounded-lg p-3 ${borderClass}`}>
      <div className="flex items-baseline gap-2 mb-1">
        <span className="text-sm font-semibold">{task.task ?? '(이름 없는 태스크)'}</span>
        {task.host && (
          <span className="text-xs font-mono text-muted-foreground">@ {task.host}</span>
        )}
        {task.rc != null && (
          <span className="text-xs px-1.5 py-0.5 rounded bg-secondary text-muted-foreground">rc={task.rc}</span>
        )}
      </div>
      {task.msg && (
        <pre className="text-xs font-mono whitespace-pre-wrap break-words text-foreground/80">{task.msg}</pre>
      )}
      {task.stderr && (
        <pre className="text-xs font-mono whitespace-pre-wrap break-words text-muted-foreground mt-1 pt-1 border-t border-border/50">stderr: {task.stderr}</pre>
      )}
    </div>
  );
}
