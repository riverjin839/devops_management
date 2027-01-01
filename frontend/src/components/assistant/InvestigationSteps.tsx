import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Loader2 } from 'lucide-react';
import { InfoHint } from '@/components/common';
import type { AssistantStep } from '@/types';
import { cn } from '@/lib/utils';
import { SHEET_TD, SHEET_TH } from './shared';

const STEPS_HINT = '답을 쓰기 전에 부른 읽기 도구 — kubectl get·describe·logs·top 상당 조회와 PEP 알람·점검·변경 이력. 변경 명령은 없습니다.';

function fmtMs(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`;
}

/**
 * 답 위의 「조사 과정」 시트 — 걸음마다 도구·대상·결과. 명령(cmd) 열은 관리자에게만 온다.
 * ``focus`` — 답의 근거 번호를 누르면 펼치고 그 걸음 행을 강조한다(``focusKey`` 로 같은 번호 재클릭도 반영).
 */
export function InvestigationSteps({ steps, live, focus = null, focusKey = 0 }: {
  steps: AssistantStep[]; live: boolean; focus?: number | null; focusKey?: number;
}) {
  const [open, setOpen] = useState<boolean | null>(null);
  useEffect(() => {
    if (focus != null) setOpen(true);
  }, [focus, focusKey]);
  if (steps.length === 0) return null;
  const expanded = open ?? false;
  const current = live ? (steps.find((s) => s.status === 'running') ?? steps[steps.length - 1]) : null;
  const total = steps.reduce((a, s) => a + (s.ms || 0), 0);
  const failed = steps.filter((s) => s.status === 'error').length;
  const skipped = steps.filter((s) => s.status === 'skipped').length;
  const stopped = steps.filter((s) => s.status === 'stopped').length;
  const showCmd = steps.some((s) => s.cmd);

  return (
    <div className="text-xs">
      <div className="flex items-center gap-1 text-muted-foreground">
        <button
          type="button"
          onClick={() => setOpen(!expanded)}
          aria-expanded={expanded}
          className="inline-flex items-center gap-1 rounded-xl hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          {current ? (
            <>
              <Loader2 className="h-3 w-3 animate-spin" />
              조사 중
              <span className="font-mono">{current.tool}</span>
              <span className="tabular-nums">{steps.length}단계</span>
            </>
          ) : (
            <>
              조사 과정
              <span className="tabular-nums">{steps.length}단계 · {fmtMs(total)}</span>
            </>
          )}
          {failed > 0 && <span className="text-status-critical">실패 {failed}</span>}
          {skipped > 0 && <span>건너뜀 {skipped}</span>}
          {stopped > 0 && <span>중단 {stopped}</span>}
        </button>
        <InfoHint text={STEPS_HINT} label="조사 과정" />
      </div>
      {expanded && (
        <table className="mt-1 w-full border-collapse">
          <thead>
            <tr>
              <th className={cn(SHEET_TH, 'w-8 text-right')}>#</th>
              <th className={SHEET_TH}>도구</th>
              <th className={SHEET_TH}>대상</th>
              <th className={SHEET_TH}>결과</th>
              {showCmd && <th className={SHEET_TH}>명령</th>}
              <th className={cn(SHEET_TH, 'w-16 text-right')}>시간</th>
            </tr>
          </thead>
          <tbody>
            {steps.map((s) => (
              <tr key={s.i} className={cn(focus === s.i && 'bg-primary/10')}>
                <td className={cn(SHEET_TD, 'text-right tabular-nums text-muted-foreground')}>{s.i}</td>
                <td className={cn(SHEET_TD, 'font-mono')}>{s.tool}</td>
                <td className={cn(SHEET_TD, 'text-muted-foreground')}>{s.target || '—'}</td>
                <td className={cn(SHEET_TD, s.status === 'error' && 'text-status-critical', (s.status === 'skipped' || s.status === 'stopped') && 'text-muted-foreground')}>
                  {s.status === 'running'
                    ? <span className="inline-flex items-center gap-1 text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" />조회 중</span>
                    : s.summary}
                </td>
                {showCmd && <td className={cn(SHEET_TD, 'max-w-[240px] truncate font-mono text-muted-foreground')} title={s.cmd}>{s.cmd ?? ''}</td>}
                <td className={cn(SHEET_TD, 'text-right tabular-nums text-muted-foreground')}>{s.status === 'running' ? '' : fmtMs(s.ms)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
