// AI 진단 이슈 한 건 — 제목·근거·원인·조치 가이드(확인/변경)·인용·상태 버튼.
// 변경 단계에는 실행 버튼이 없다. 명령 복사와 콘솔 이동만 준다(분석 전용).
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronRight, Copy, ExternalLink, ThumbsDown, ThumbsUp } from 'lucide-react';
import { cn, formatRelativeTime, formatNumber } from '@/lib/utils';
import { CitationList, InfoHint } from '@/components/common';
import type { LlmOpsFinding, LlmOpsFindingState } from '@/types';
import { SEV_LABEL, STATE_LABEL } from './labels';

const SOURCE_LABEL: Record<string, string> = { matrix: '점검 매트릭스', deep: '심층 점검', alert: '알람', node: '노드 인스펙터', inspector: 'K8S 인스펙터' };

export function SeverityBadge({ severity }: { severity: string }) {
  return (
    <span className={cn('inline-flex h-5 shrink-0 items-center rounded-xl px-1.5 text-xs font-semibold',
      severity === 'critical' ? 'bg-status-critical/15 text-status-critical'
        : severity === 'warning' ? 'bg-status-warning/15 text-status-warning' : 'bg-secondary text-muted-foreground')}>
      {SEV_LABEL[severity] ?? severity}
    </span>
  );
}

interface Props {
  finding: LlmOpsFinding;
  defaultOpen?: boolean;
  canOperate: boolean;
  withHint: (s: string) => string;
  busy?: boolean;
  onState: (state: LlmOpsFindingState) => void;
  onFeedback: (fb: 'up' | 'down' | 'none') => void;
  showCluster?: boolean;
}

export function FindingCard({ finding: f, defaultOpen = false, canOperate, withHint, busy, onState, onFeedback, showCluster }: Props) {
  const [open, setOpen] = useState(defaultOpen);
  const copy = (cmd: string) => { void navigator.clipboard?.writeText(cmd); };
  const stateBtn = (s: LlmOpsFindingState, label: string) => (
    <button type="button" disabled={!canOperate || busy || f.state === s} onClick={() => onState(s)}
      title={withHint(label)} aria-pressed={f.state === s}
      className={cn('rounded-xl border px-2 py-1 text-xs disabled:opacity-50',
        f.state === s ? 'border-primary bg-primary/10 text-primary' : 'border-border text-foreground hover:bg-secondary')}>
      {label}
    </button>
  );

  return (
    <div className="border-b border-border last:border-b-0">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
        className="flex w-full items-start gap-2 px-3 py-2.5 text-left hover:bg-row-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {open ? <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          : <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}
        <SeverityBadge severity={f.severity} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-foreground" title={f.summary ?? f.title}>
            {showCluster && f.clusterName ? <span className="text-muted-foreground">{f.clusterName} · </span> : null}{f.title}
          </span>
          <span className="block text-xs text-muted-foreground tabular-nums">
            {STATE_LABEL[f.state]} · 발생 {formatNumber(f.occurrences)}회 · {f.lastSeen ? formatRelativeTime(f.lastSeen) : ''}
            {f.degraded ? ' · 규칙 기반' : f.confidence != null ? ` · 신뢰도 ${Math.round(f.confidence * 100)}%` : ''}
          </span>
        </span>
      </button>
      {open && (
        <div className="space-y-3 px-3 pb-3 pl-9 text-sm">
          {f.summary && <p className="text-foreground">{f.summary}</p>}
          {f.rootCause && (
            <div>
              <p className="text-xs text-muted-foreground">원인</p>
              <p className="text-foreground">{f.rootCause}</p>
            </div>
          )}
          {f.guideSteps.length > 0 && (
            <div>
              <p className="mb-1 flex items-center gap-1 text-xs text-muted-foreground">
                조치 가이드
                <InfoHint text="확인은 읽기 전용 명령, 변경은 클러스터를 바꾸는 명령이다. 이 화면은 실행하지 않는다 — 명령을 복사하거나 콘솔로 이동해 직접 실행한다. 확인/변경은 서버가 명령으로 다시 판정한 값이다." />
              </p>
              <ol className="space-y-2">
                {f.guideSteps.map((s, i) => (
                  <li key={i} className="space-y-1">
                    <div className="flex items-start gap-2">
                      <span className="w-4 shrink-0 text-xs tabular-nums text-muted-foreground">{i + 1}.</span>
                      <span className={cn('inline-flex h-5 shrink-0 items-center rounded-xl px-1.5 text-xs',
                        s.kind === 'change' ? 'bg-status-warning/15 text-status-warning' : 'bg-secondary text-muted-foreground')}>
                        {s.kind === 'change' ? '변경' : '확인'}
                      </span>
                      <span className="text-foreground">{s.text}</span>
                    </div>
                    {s.command && (
                      <div className="ml-6 flex items-start gap-1">
                        <pre className="min-w-0 flex-1 overflow-x-auto rounded-xl bg-muted px-2 py-1 font-mono text-xs text-foreground">{s.command}</pre>
                        <button type="button" onClick={() => copy(s.command)} title="명령 복사" aria-label="명령 복사"
                          className="rounded-xl p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          <Copy className="h-3.5 w-3.5" aria-hidden />
                        </button>
                        {s.console && (
                          <Link to={s.console} title="콘솔에서 열기" aria-label="콘솔에서 열기"
                            className="rounded-xl p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                          </Link>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            </div>
          )}
          {f.evidence.length > 0 && (
            <details>
              <summary className="cursor-pointer text-xs text-muted-foreground">근거 {formatNumber(f.evidence.length)}건</summary>
              <ul className="mt-1 space-y-0.5">
                {f.evidence.map((e, i) => (
                  <li key={i} className="text-xs text-muted-foreground" title={e.message}>
                    [{SOURCE_LABEL[e.source] ?? e.source}] <span className="text-foreground">{e.title}</span>{e.message ? ` — ${e.message}` : ''}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <CitationList citations={f.citations} />
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {stateBtn('acked', '확인함')}
            {stateBtn('resolved', '해결됨')}
            {stateBtn('dismissed', '무시')}
            {f.state !== 'open' && stateBtn('open', '다시 열기')}
            <span className="ml-auto flex items-center gap-1">
              <button type="button" disabled={!canOperate || busy} onClick={() => onFeedback(f.feedback === 'up' ? 'none' : 'up')}
                title={withHint('도움이 됨')} aria-label="도움이 됨" aria-pressed={f.feedback === 'up'}
                className={cn('rounded-xl p-1.5 hover:bg-secondary disabled:opacity-50', f.feedback === 'up' ? 'text-primary' : 'text-muted-foreground')}>
                <ThumbsUp className="h-3.5 w-3.5" aria-hidden />
              </button>
              <button type="button" disabled={!canOperate || busy} onClick={() => onFeedback(f.feedback === 'down' ? 'none' : 'down')}
                title={withHint('도움이 안 됨')} aria-label="도움이 안 됨" aria-pressed={f.feedback === 'down'}
                className={cn('rounded-xl p-1.5 hover:bg-secondary disabled:opacity-50', f.feedback === 'down' ? 'text-primary' : 'text-muted-foreground')}>
                <ThumbsDown className="h-3.5 w-3.5" aria-hidden />
              </button>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
