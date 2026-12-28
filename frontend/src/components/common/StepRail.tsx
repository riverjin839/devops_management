// 세로 단계 레일 — 실행형 화면·마법사의 단계 표시 공용 부품(DESIGN_SYSTEM.md §12.6.2).
// 끝난 단계 = 강조색 체크 원 + 강조색 연결선, 현재 단계 = 번호 + 회전 링, 이후 단계 = 중립색.
// 단계 아래 값 1줄(`sub`) — 상태색은 실패한 단계의 값 줄에만 쓴다(정상은 중립색, §12.12).
// 단계 상태는 서버의 단계 이벤트(SSE `step`)만 보고 정한다 — 로그 문자열을 파싱하지 않는다.
// `orientation="horizontal"` — 결과 위 한 줄 칩 + 화살표(TCPDUMP). 현재 = 강조색 채움, 끝남 = 옅은 강조색, 이후 = 회색 테두리.
import { Check, ChevronRight, Loader2, X } from 'lucide-react';

export type StepRailStatus = 'pending' | 'running' | 'done' | 'failed';

export interface StepRailItem {
  id: string;
  label: string;
  status: StepRailStatus;
  /** 단계 아래 값 1줄(예: "11대 · 유지보수 제외 1"). */
  sub?: string;
}

interface Props {
  steps: readonly StepRailItem[];
  /** 단계를 고르면 부른다(끝났거나 진행 중인 단계만). 없으면 레일은 표시 전용. */
  onSelect?: (id: string) => void;
  selected?: string | null;
  label?: string;
  className?: string;
  orientation?: 'vertical' | 'horizontal';
}

function Marker({ status, index }: { status: StepRailStatus; index: number }) {
  if (status === 'done') {
    return (
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-primary-foreground">
        <Check className="h-3.5 w-3.5" aria-hidden />
      </span>
    );
  }
  if (status === 'failed') {
    return (
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-status-critical text-primary-foreground">
        <X className="h-3.5 w-3.5" aria-hidden />
      </span>
    );
  }
  if (status === 'running') {
    return (
      <span className="relative flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold text-primary">
        <span className="absolute inset-0 rounded-full border-2 border-primary/25 border-t-primary animate-spin motion-reduce:animate-none" aria-hidden />
        {index + 1}
      </span>
    );
  }
  return (
    <span className="flex h-6 w-6 items-center justify-center rounded-full border border-border text-xs text-muted-foreground">
      {index + 1}
    </span>
  );
}

const STATUS_TEXT: Record<StepRailStatus, string> = {
  pending: '대기', running: '진행 중', done: '완료', failed: '실패',
};

const CHIP_CLS: Record<StepRailStatus, string> = {
  pending: 'border-border text-muted-foreground',
  running: 'border-primary bg-primary text-primary-foreground font-semibold',
  done: 'border-primary/30 bg-primary/10 text-primary',
  failed: 'border-status-critical/40 text-status-critical',
};

function StepChips({ steps, label, className }: { steps: readonly StepRailItem[]; label: string; className: string }) {
  return (
    <ol aria-label={label} className={`flex flex-wrap items-center gap-1 ${className}`}>
      {steps.map((s, i) => (
        <li key={s.id} aria-current={s.status === 'running' ? 'step' : undefined} className="flex items-center gap-1">
          <span className={`inline-flex h-7 items-center gap-1.5 rounded-xl border px-2.5 text-xs ${CHIP_CLS[s.status]}`} title={s.sub}>
            {s.status === 'done' && <Check className="h-3 w-3" aria-hidden />}
            {s.status === 'failed' && <X className="h-3 w-3" aria-hidden />}
            {s.status === 'running' && <Loader2 className="h-3 w-3 animate-spin motion-reduce:animate-none" aria-hidden />}
            {s.label}
            <span className="sr-only">{STATUS_TEXT[s.status]}</span>
          </span>
          {i < steps.length - 1 && <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />}
        </li>
      ))}
    </ol>
  );
}

export function StepRail({ steps, onSelect, selected, label = '실행 단계', className = '', orientation = 'vertical' }: Props) {
  if (orientation === 'horizontal') return <StepChips steps={steps} label={label} className={className} />;
  return (
    <ol aria-label={label} className={`flex flex-col ${className}`}>
      {steps.map((s, i) => {
        const last = i === steps.length - 1;
        const reached = s.status !== 'pending';
        const current = s.status === 'running';
        const body = (
          <>
            <span className="flex flex-col items-center self-stretch">
              <Marker status={s.status} index={i} />
              {!last && (
                <span aria-hidden className={`mt-1 w-0.5 flex-1 min-h-4 rounded-full ${s.status === 'done' ? 'bg-primary' : 'bg-border'}`} />
              )}
            </span>
            <span className={`min-w-0 pb-4 text-left ${last ? 'pb-0' : ''}`}>
              <span className={`block text-sm ${current ? 'font-semibold text-foreground' : reached ? 'text-foreground' : 'text-muted-foreground'}`}>
                {s.label}
              </span>
              {s.sub && (
                <span className={`block text-xs truncate ${s.status === 'failed' ? 'text-status-critical' : 'text-muted-foreground'}`} title={s.sub}>
                  {s.sub}
                </span>
              )}
              <span className="sr-only">{STATUS_TEXT[s.status]}</span>
            </span>
          </>
        );
        return (
          <li key={s.id} aria-current={current ? 'step' : undefined}>
            {onSelect && reached ? (
              <button
                type="button"
                onClick={() => onSelect(s.id)}
                aria-pressed={selected === s.id}
                className={`flex w-full gap-3 rounded-xl px-1 -mx-1 hover:bg-secondary/60 ${selected === s.id ? 'bg-secondary' : ''}`}
              >
                {body}
              </button>
            ) : (
              <div className="flex gap-3">{body}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
