import { useCallback, useMemo, useRef, useState } from 'react';
import type { Components } from 'react-markdown';
import { AlertTriangle, Check, ThumbsDown, ThumbsUp } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useToast } from '@/components/common';
import { ChatMarkdown } from '@/components/common/ChatMarkdown';
import { agentApi } from '@/services/api';
import type { AssistantFeedbackRating, AssistantStep } from '@/types';
import { cn } from '@/lib/utils';
import { BTN, BTN_PRIMARY, FEEDBACK_REASONS, errorText } from './shared';
import { linkCitations, stepGaps } from './citations';

/** 답 위 「확인 못 함」 줄 — 서버가 준 조사 과정에서 그린다(모델이 빠뜨려도 표시). 실패가 없으면 그리지 않는다. */
export function GapNotice({ steps }: { steps: AssistantStep[] | undefined }) {
  const gaps = stepGaps(steps);
  if (!gaps.length) return null;
  return (
    <div className="flex items-start gap-2 rounded-xl border border-status-warning/30 bg-status-warning/10 px-3 py-2 text-xs" role="note">
      <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0 text-status-warning" />
      <div className="space-y-0.5">
        {gaps.map((g) => (
          <div key={g.i}>
            <span className="font-medium text-status-warning">확인 못 함</span>
            <span className="ml-2 font-mono text-foreground">{g.tool}</span>
            {g.target && <span className="ml-1 text-muted-foreground">{g.target}</span>}
            <span className="ml-1 text-foreground">— {g.summary}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** 답 본문(마크다운) — 근거 번호는 걸음 요약 툴팁 + 누르면 조사 과정의 그 행으로. */
export function AnswerMarkdown({ content, streaming, steps, onCite }: {
  content: string; streaming?: boolean; steps?: AssistantStep[]; onCite?: (i: number) => void;
}) {
  const citeRef = useRef(onCite);
  citeRef.current = onCite;
  const components = useMemo<Components>(() => {
    const byIndex = new Map((steps ?? []).map((s) => [s.i, s]));
    return {
      a: ({ href, children, node: _node, ...rest }) => {
        const m = /^#cite-(\d+)$/.exec(href ?? '');
        const step = m ? byIndex.get(Number(m[1])) : undefined;
        if (!m || !step) return <a href={href} {...rest}>{children}</a>;
        const tip = `${step.i} · ${step.tool}${step.target ? ` ${step.target}` : ''} — ${step.summary}`;
        return (
          <Tooltip>
            <TooltipTrigger
              type="button"
              onClick={() => citeRef.current?.(step.i)}
              aria-label={`근거 ${tip}`}
              className="relative -top-1 mx-px inline-flex h-4 min-w-4 items-center justify-center rounded border border-border px-1 align-baseline text-xs leading-none text-primary no-underline hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {step.i}
            </TooltipTrigger>
            <TooltipContent className="max-w-[420px]">{tip}</TooltipContent>
          </Tooltip>
        );
      },
    };
  }, [steps]);
  const transform = useCallback((text: string) => linkCitations(text, steps), [steps]);
  return <ChatMarkdown content={content} streaming={streaming} transform={transform} components={components} />;
}

const FB_BTN = 'flex h-7 w-7 items-center justify-center rounded-xl text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';

export interface FeedbackState {
  feedback?: AssistantFeedbackRating | null;
  feedbackReason?: string | null;
  feedbackNote?: string | null;
}

/** 답 평가 — 좋아요는 바로 저장, 아쉬워요는 사유(필수)·메모. 같은 버튼을 다시 누르면 취소. */
export function FeedbackButtons({ messageId, value, onChange }: {
  messageId: string; value: FeedbackState; onChange: (v: FeedbackState) => void;
}) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<string | null>(value.feedbackReason ?? null);
  const [note, setNote] = useState(value.feedbackNote ?? '');
  const [saving, setSaving] = useState(false);

  const save = async (rating: AssistantFeedbackRating | null, r?: string | null, n?: string) => {
    setSaving(true);
    try {
      const { data } = await agentApi.setFeedback(messageId, { rating, reason: r ?? null, note: n ?? null });
      onChange({ feedback: data.feedback, feedbackReason: data.feedbackReason, feedbackNote: data.feedbackNote });
      setOpen(false);
      toast.success(rating ? '평가됨' : '평가 취소됨');
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  const down = value.feedback === 'down';
  const up = value.feedback === 'up';
  return (
    <>
      <button type="button" onClick={() => save(up ? null : 'up')} disabled={saving} title="좋아요" aria-label="좋아요"
        aria-pressed={up} className={cn(FB_BTN, up && 'bg-secondary text-foreground')}>
        <ThumbsUp className="h-3.5 w-3.5" />
      </button>
      <Popover open={open} onOpenChange={(o) => { setOpen(o); if (o) { setReason(value.feedbackReason ?? null); setNote(value.feedbackNote ?? ''); } }}>
        <PopoverTrigger type="button" disabled={saving} title="아쉬워요" aria-label="아쉬워요" aria-pressed={down}
          className={cn(FB_BTN, down && 'bg-secondary text-foreground')}>
          <ThumbsDown className="h-3.5 w-3.5" />
        </PopoverTrigger>
        <PopoverContent align="start" className="w-96 space-y-2 p-3">
          <div className="text-sm font-medium">사유</div>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="사유">
            {FEEDBACK_REASONS.map((r) => (
              <button key={r.key} type="button" role="radio" aria-checked={reason === r.key} onClick={() => setReason(r.key)}
                className={cn('h-7 rounded-xl border px-2 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  reason === r.key ? 'border-primary text-primary' : 'border-border text-foreground hover:bg-secondary')}>
                {r.label}
              </button>
            ))}
          </div>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={3} placeholder="메모 (선택)"
            aria-label="메모"
            className="w-full resize-none rounded-xl border border-border bg-background px-2 py-1.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
          <div className="flex items-center justify-end gap-1.5">
            {down && <button type="button" className={BTN} disabled={saving} onClick={() => save(null)}>평가 취소</button>}
            <button type="button" className={BTN_PRIMARY} disabled={saving || !reason} onClick={() => save('down', reason, note)}>보내기</button>
          </div>
        </PopoverContent>
      </Popover>
      {value.feedback && (
        <span className="ml-1 inline-flex items-center gap-1 text-xs text-muted-foreground"><Check className="h-3 w-3" />평가됨</span>
      )}
    </>
  );
}
