// 구축 진행 — 큰 단계 다섯 개(신규 구축은 권장 단계 「부하 테스트」까지 여섯)와 진행 막대. 단계를 누르면 아래에 그 단계의 내용이 열린다.
import { useEffect, useState } from 'react';
import { Check, X } from 'lucide-react';
import { isLive } from '@/hooks/useClusterBuild';
import { cn, formatDateTime, formatNumber } from '@/lib/utils';
import type { BuildRun } from '@/types';
import { KIND_META, STATUS_LABEL, blockers, duration, isBad, progressOf } from './buildMeta';

export type Mark = 'done' | 'now' | 'next' | 'fail' | 'wait';
export const BENCH_STAGE = 5;
const MARK_TEXT: Record<Mark, string> = { done: '끝남', now: '진행 중', next: '시작 전', fail: '문제 있음', wait: '대기' };
const DOT: Record<Mark, string> = {
  done: 'border-primary bg-primary text-primary-foreground', now: 'border-primary/25 text-foreground', next: 'border-primary text-foreground',
  fail: 'border-status-critical bg-status-critical text-primary-foreground', wait: 'border-border text-muted-foreground',
};

/** 단계 원 — 진행 중이면 테두리가 돈다. 큰 단계와 세부 단계가 함께 쓴다. */
export function StepDot({ mark, no, small }: { mark: Mark; no: number; small?: boolean }) {
  const icon = small ? 'h-3 w-3' : 'h-5 w-5';
  return (
    <span className={cn('relative grid flex-none place-items-center rounded-full bg-card font-semibold tabular-nums transition-colors', small ? 'h-6 w-6 border text-xs' : 'h-9 w-9 border-2 text-sm', DOT[mark])}>
      {mark === 'done' ? <Check className={icon} aria-hidden /> : mark === 'fail' ? <X className={icon} aria-hidden /> : no}
      {mark === 'now' && <span aria-hidden className="absolute -inset-0.5 animate-spin rounded-full border-2 border-transparent border-r-primary border-t-primary motion-reduce:animate-none" />}
    </span>
  );
}

const stageLabels = (run: BuildRun) => [
  { label: '구성 확인' }, { label: KIND_META[run.kind].pre }, { label: KIND_META[run.kind].run }, { label: '사후 점검' },
  { label: '브랜치 저장', hint: '실행한 구성의 커밋이 이 클러스터 브랜치에 있는지 확인' },
];

function subText(run: BuildRun, i: number): string {
  if (i === 0) return run.commitSha && run.stage > 0 ? run.commitSha.slice(0, 8) : '';
  if (i === 4) return run.savedSha ? run.savedSha.slice(0, 8) : '';
  if (i !== run.stage) return i === 2 && run.stage > 2 ? duration(run.seconds) : '';
  if (run.status === 'blocked') return `조치 필요 ${formatNumber(blockers(run.precheck?.items).length)}`;
  if (run.status === 'running' && run.steps.length) return `${formatNumber(run.steps.length)}단계 · ${formatNumber(run.steps.reduce((n, s) => n + s.tasks, 0))}개 작업`;
  return STATUS_LABEL[run.status];
}

/** `bench` 는 신규 구축에만 붙는 마지막 단계다. 구축의 완료 여부에는 영향을 주지 않는다. */
export function BuildStepper({ run, view, onView, bench }: { run: BuildRun; view: number; onView: (i: number) => void; bench?: { mark: Mark; sub: string } }) {
  const live = isLive(run.status);
  const closed = run.status === 'closed';
  return (
    <ol aria-label="단계" className="flex overflow-x-auto px-3 pb-3 pt-4">
      {[...stageLabels(run), ...(bench ? [{ label: '부하 테스트', hint: '하지 않아도 구축은 완료됩니다' }] : [])].map(({ label, hint }, i) => {
        const last = i === BENCH_STAGE ? bench : undefined;
        const here = last ? last.mark !== 'wait' && last.mark !== 'done' : i === run.stage && !closed && run.status !== 'done';
        const done = last ? last.mark === 'done' : run.status === 'done' || (closed ? false : i < run.stage) || (i === 4 && !!run.savedSha);
        const mark: Mark = last ? last.mark : done ? 'done' : !here ? 'wait' : isBad(run.status) ? 'fail' : live ? 'now' : 'next';
        const sub = last ? last.sub : subText(run, i);
        const body = (
          <>
            <StepDot mark={mark} no={i + 1} />
            <span title={hint} className={cn('text-sm', mark === 'wait' ? 'text-muted-foreground' : 'text-foreground', here && 'font-semibold',
              view === i && 'underline decoration-2 underline-offset-4')}>{label}</span>
            <span className={cn('min-h-[18px] text-xs tabular-nums', mark === 'fail' ? 'font-semibold text-status-critical' : 'text-muted-foreground')}>{sub}</span>
            <span className="sr-only">{MARK_TEXT[mark]}</span>
          </>
        );
        const box = 'grid w-full justify-items-center gap-1 rounded-xl px-1 py-1';
        return (
          <li key={label} aria-current={here ? 'step' : undefined} className="relative min-w-24 flex-1 text-center">
            {i > 0 && (
              <span aria-hidden className="absolute right-[calc(50%+24px)] top-[21px] h-1 w-[calc(100%-48px)] overflow-hidden rounded-full bg-border">
                <span className={cn('block h-full w-full origin-left bg-primary transition-transform duration-300 motion-reduce:transition-none', done || here ? 'scale-x-100' : 'scale-x-0')} />
              </span>
            )}
            {(last ? last.mark !== 'wait' : i < 4 && (done || here || closed))
              ? <button type="button" aria-pressed={view === i} onClick={() => onView(i)} className={cn(box, 'hover:bg-row-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring')}>{body}</button>
              : <span className={box}>{body}</span>}
          </li>
        );
      })}
    </ol>
  );
}

function useTick(on: boolean) {
  const [, setN] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t = window.setInterval(() => setN((n) => n + 1), 1000);
    return () => window.clearInterval(t);
  }, [on]);
}

export function BuildProgress({ run, readAt }: { run: BuildRun; readAt: number }) {
  const live = isLive(run.status);
  useTick(live);
  if (!live && run.status !== 'failed' && run.status !== 'cancelled') return null;
  const now = Date.parse(run.now) + (live ? Date.now() - readAt : 0);
  const ratio = progressOf(run);
  const check = run.status === 'check' ? run.precheck : run.status === 'post' ? run.postcheck : null;
  const step = run.steps.at(-1);
  const what = check
    ? `점검 ${formatNumber(check.items.filter((i) => i.status !== 'pending').length)} / ${formatNumber(check.items.length)}`
    : run.status === 'queued' ? '실행 환경 준비' : step ? `${formatNumber(step.no)}단계 · ${step.title}` : STATUS_LABEL[run.status];
  const silent = run.status === 'running' && run.lastReportAt ? Math.round((now - Date.parse(run.lastReportAt)) / 1000) : 0;
  const times = [
    run.startedAt && !check && `시작 ${formatDateTime(run.startedAt)}`,
    run.startedAt && !check && `${duration((Date.parse(live ? new Date(now).toISOString() : run.finishedAt ?? run.now) - Date.parse(run.startedAt)) / 1000)} 지남`,
    run.status === 'running' && step?.task,
  ].filter(Boolean).join(' · ');
  return (
    <div className="border-t border-border px-4 pb-3 pt-3">
      <div className="flex items-end justify-between gap-3">
        <span className="min-w-0 truncate text-sm" aria-live="polite" title={what}>{what}</span>
        {ratio !== null && <span className="text-xl font-semibold leading-none tabular-nums" title={check ? undefined : '같은 작업의 지난 실행 시간으로 계산'}>{Math.floor(ratio * 100)}%</span>}
      </div>
      <div role="progressbar" aria-label="진행률" aria-valuemin={0} aria-valuemax={100} aria-valuenow={ratio === null ? undefined : Math.floor(ratio * 100)} className="mb-1.5 mt-2 h-2.5 overflow-hidden rounded-full bg-secondary">
        <div className={cn('relative h-full w-full origin-left overflow-hidden rounded-full transition-transform duration-300 motion-reduce:transition-none', live ? 'bg-primary' : 'bg-status-critical', live && ratio === null && 'bg-primary/30')}
          style={{ transform: `scaleX(${ratio ?? 1})` }}>
          {live && <span aria-hidden className="build-sheen absolute inset-0" />}
        </div>
      </div>
      <div className="flex min-w-0 justify-between gap-3 text-xs tabular-nums text-muted-foreground">
        <span className="truncate" title={times}>{times}</span>
        {silent > 60 && <span className="flex-none text-status-warning" title="설치 Job 이 PEP 로 보고하지 못하고 있습니다. 설치 자체는 계속될 수 있습니다">마지막 보고 {duration(silent)} 전</span>}
      </div>
    </div>
  );
}
