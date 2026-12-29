// AI 분석 — 결과를 LLM 이 읽은 해석. 판정은 바꾸지 않고, 근거로 든 값은 PEP 가 결과에서 가져온 것이다.
import { Sparkles } from 'lucide-react';
import { useToast } from '@/components/common';
import { BusyLabel } from '@/components/ui/button';
import { MacCard } from '@/components/ui/MacCard';
import { BTN } from '@/components/manager/shared';
import { useAnalyzeBench } from '@/hooks/useLoadTest';
import { useCanOperate } from '@/hooks/useCanOperate';
import { cn, formatApiError, formatDateTime } from '@/lib/utils';
import type { BenchAnalysis, BenchSubject } from '@/types';
import { limitText, valueText } from './benchMeta';

export function AnalyzeButton({ clusterId, subject, subjectId, analysis }: { clusterId: string; subject: BenchSubject; subjectId: string; analysis: BenchAnalysis | null }) {
  const run = useAnalyzeBench(clusterId);
  const toast = useToast();
  const { canOperate, withHint } = useCanOperate(clusterId);
  const busy = run.isPending || analysis?.status === 'pending';
  return (
    <button type="button" className={BTN} disabled={!canOperate || busy} aria-busy={busy} title={withHint('결과와 기준을 설정된 LLM 에 보내 해석을 받습니다. 판정은 바뀌지 않습니다')}
      onClick={() => run.mutate({ subject, subjectId }, { onError: (e) => toast.error('AI 분석 실패', formatApiError(e)) })}>
      <BusyLabel busy={busy}><Sparkles className="h-4 w-4" aria-hidden />{analysis?.status === 'ok' ? '다시 분석' : 'AI 분석'}</BusyLabel>
    </button>
  );
}

export function AnalysisCard({ analysis: a }: { analysis: BenchAnalysis | null }) {
  if (!a) return null;
  if (a.status === 'pending') return <MacCard title="AI 분석"><p className="text-sm" aria-live="polite">분석 중</p></MacCard>;
  if (a.status === 'error') return <MacCard title="AI 분석"><p role="alert" className="text-sm text-status-critical">{a.error}</p></MacCard>;
  return (
    <MacCard title="AI 분석" titleExtra={<span className="truncate text-xs text-muted-foreground" title="LLM 의 해석입니다. 합격 판정에는 쓰지 않습니다">{[a.model, a.finishedAt && formatDateTime(a.finishedAt)].filter(Boolean).join(' · ')}</span>}>
      <div className="flex max-w-4xl flex-col gap-4 text-sm">
        <p>{a.summary}</p>
        {a.findings.length > 0 && (
          <section><h3 className="mb-1 font-semibold">살펴볼 점</h3>
            <ul className="flex flex-col gap-3">{a.findings.map((f) => (
              <li key={f.title}>
                <p className="font-semibold">{f.title}</p>
                <p>{f.detail}</p>
                {f.evidence.length === 0 ? <p className="text-xs text-muted-foreground" title="결과표에서 근거로 든 값이 없습니다">추정</p> : (
                  <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums">{f.evidence.map((e) => (
                    <li key={`${e.test}-${e.metric}-${e.target}`} title={`${e.test} · ${e.target}`}>
                      <span className="text-muted-foreground">{e.label}</span> <span className={cn('font-semibold', e.verdict === 'fail' && 'text-status-critical')}>{valueText(e.value, e.unit)}</span>
                      {e.limit !== null && <span className="text-muted-foreground"> (기준 {limitText(e)})</span>}
                    </li>
                  ))}</ul>
                )}
              </li>
            ))}</ul>
          </section>
        )}
        {a.actions.length > 0 && <section><h3 className="mb-1 font-semibold">다음에 할 일</h3><ol className="list-decimal pl-5">{a.actions.map((t) => <li key={t}>{t}</li>)}</ol></section>}
      </div>
    </MacCard>
  );
}
