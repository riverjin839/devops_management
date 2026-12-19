import { Pause, Play, Radio, Trash2 } from 'lucide-react';
import { RUN_BTN, SUB_BTN } from './constants';
import { RunAlert, StopButton } from './ConsoleParts';

/** 스트림 카드 제목 옆 상태 — 실행 중도 중립색 아이콘(§12.12-3, D-179 ③). */
export function StreamIndicator({ running, paused, ended, count }: { running: boolean; paused: boolean; ended: boolean; count: number }) {
  const label = running ? (paused ? '일시정지' : '수신 중') : ended ? '서버 종료' : '중지됨';
  return (
    <span className="text-xs text-muted-foreground tabular-nums inline-flex items-center gap-1" aria-live="polite">
      {running && !paused ? <Radio className="w-3 h-3" aria-hidden /> : running ? <Pause className="w-3 h-3" aria-hidden /> : null}
      {label} · {count}건
    </span>
  );
}

/** 스트림 실행 바 — 시작 ↔ 중지(전폭) + 일시정지·비우기. */
export function StreamRunBar({ running, paused, canClear, startLabel, onStart, onStop, onTogglePause, onClear, error }: {
  running: boolean;
  paused: boolean;
  canClear: boolean;
  startLabel: string;
  onStart: () => void;
  onStop: () => void;
  onTogglePause: () => void;
  onClear: () => void;
  error: string | null;
}) {
  return (
    <>
      <RunAlert message={error} />
      {running ? (
        <StopButton onClick={onStop} />
      ) : (
        <button type="button" onClick={onStart} className={`${RUN_BTN} bg-primary hover:bg-primary/90 text-primary-foreground`}>
          <Play className="w-4 h-4" aria-hidden /> {startLabel}
        </button>
      )}
      <div className="flex items-center gap-2">
        <button type="button" onClick={onTogglePause} disabled={!running} aria-pressed={paused} className={SUB_BTN}>
          {paused ? <Play className="w-3.5 h-3.5" aria-hidden /> : <Pause className="w-3.5 h-3.5" aria-hidden />}
          {paused ? '재개' : '일시정지'}
        </button>
        <button type="button" onClick={onClear} disabled={!canClear} className={SUB_BTN}>
          <Trash2 className="w-3.5 h-3.5" aria-hidden /> 비우기
        </button>
      </div>
      <p className="text-center text-xs text-muted-foreground">조회 전용 스트림 — 확인 없이 바로 시작됩니다</p>
    </>
  );
}
