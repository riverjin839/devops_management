import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronRight, X } from 'lucide-react';
import { EmptyState, InfoHint, LoadingState } from '@/components/common';
import { MacCard } from '@/components/ui/MacCard';
import { useAssistantSkillFeedback } from '@/hooks/useAssistant';
import type { AssistantSkill } from '@/types';
import { cn, formatNumber } from '@/lib/utils';
import { AnswerMarkdown, GapNotice } from './AnswerQuality';
import { InvestigationSteps } from './InvestigationSteps';
import { ASSISTANT_BASE, FEEDBACK_REASON_LABEL, SHEET_TD, SHEET_TH, errorText } from './shared';

const LIST_HINT = '이 기능의 답에 달린 아쉬워요 — 관리자와 기능 작성자만 봅니다. 실패 걸음이 있으면 데이터 수집 문제, 없으면 지침·모델 문제부터 봅니다.';

function fmt(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 기능 센터 — 고른 기능의 아쉬워요 답 시트. 행을 펼치면 답·조사 과정(남의 대화는 열 수 없어 여기서 본다). */
export function SkillFeedbackList({ skill, days, onClose }: { skill: AssistantSkill; days: number; onClose: () => void }) {
  const { data, isLoading, error } = useAssistantSkillFeedback(skill.id, days);
  const [open, setOpen] = useState<string | null>(null);
  const rows = data?.data ?? [];

  return (
    <MacCard
      bodyPadding="p-0"
      title={`${skill.label} — 아쉬워요 ${formatNumber(skill.feedback?.down ?? rows.length)}`}
      titleExtra={<InfoHint text={LIST_HINT} label="아쉬워요 목록" />}
      actions={(
        <button type="button" onClick={onClose} title="닫기" aria-label="아쉬워요 목록 닫기"
          className="inline-flex h-7 w-7 items-center justify-center rounded-xl text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    >
      {isLoading ? (
        <LoadingState compact />
      ) : error ? (
        <p className="px-3 py-3 text-sm text-status-critical">{errorText(error)}</p>
      ) : rows.length === 0 ? (
        <EmptyState compact title="아쉬워요 없음" description={`최근 ${days}일`} />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                <th className={cn(SHEET_TH, 'w-8')}><span className="sr-only">펼치기</span></th>
                <th className={SHEET_TH}>시각</th>
                <th className={SHEET_TH}>사용자</th>
                <th className={SHEET_TH}>질문</th>
                <th className={SHEET_TH}>사유</th>
                <th className={SHEET_TH}>메모</th>
                <th className={cn(SHEET_TH, 'text-right')}>실패 걸음</th>
                <th className={SHEET_TH}><span className="sr-only">동작</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const isOpen = open === r.messageId;
                return (
                  <Fragment key={r.messageId}>
                    <tr className="hover:bg-row-hover">
                      <td className={SHEET_TD}>
                        <button type="button" onClick={() => setOpen(isOpen ? null : r.messageId)} aria-expanded={isOpen}
                          title={isOpen ? '접기' : '답 보기'} aria-label={isOpen ? '접기' : '답 보기'}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-xl text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                        </button>
                      </td>
                      <td className={cn(SHEET_TD, 'whitespace-nowrap font-mono text-xs')}>{fmt(r.at)}</td>
                      <td className={SHEET_TD}>{r.username}</td>
                      <td className={cn(SHEET_TD, 'max-w-[360px] truncate')} title={r.question}>{r.question || '—'}</td>
                      <td className={SHEET_TD}>{FEEDBACK_REASON_LABEL[r.reason ?? ''] ?? r.reason ?? '—'}</td>
                      <td className={cn(SHEET_TD, 'max-w-[280px] truncate text-muted-foreground')} title={r.note ?? ''}>{r.note || '—'}</td>
                      <td className={cn(SHEET_TD, 'text-right tabular-nums', r.failedSteps > 0 && 'text-status-critical')}>{r.failedSteps}</td>
                      <td className={cn(SHEET_TD, 'whitespace-nowrap text-right')}>
                        {r.mine && (
                          <Link to={`${ASSISTANT_BASE}/c/${r.conversationId}`} className="text-xs text-primary hover:underline">대화 열기</Link>
                        )}
                      </td>
                    </tr>
                    {isOpen && (
                      <tr>
                        <td colSpan={8} className="border-b border-border bg-secondary/20 px-6 py-3">
                          <div className="max-w-3xl space-y-2">
                            {!!r.steps.length && <InvestigationSteps steps={r.steps} live={false} />}
                            <GapNotice steps={r.steps} />
                            <div className="prose prose-sm max-w-none text-foreground dark:prose-invert [&_pre]:overflow-x-auto [&_pre]:text-xs">
                              <AnswerMarkdown content={r.answer} steps={r.steps} />
                            </div>
                            {r.model && <div className="text-xs text-muted-foreground">{r.model}</div>}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </MacCard>
  );
}
