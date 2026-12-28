import { useEffect, useState } from 'react';
import { cn, formatNumber } from '@/lib/utils';

const SHOW_AFTER_SEC = 3;

const elapsedText = (sec: number) => (sec < 60 ? `${sec}초` : `${Math.floor(sec / 60)}분 ${sec % 60}초`);

interface RunProgressProps {
  /** 대상별 진행 — 서버가 보내는 실행만(`useRunLog().progress`). 없으면 경과 시간만 보인다. */
  progress?: { done: number; total: number } | null;
  /** 이미 돌고 있던 실행에 붙을 때의 시작 시각. 없으면 화면에 나타난 때부터 센다. */
  since?: string | null;
  className?: string;
}

/** 긴 실행 진행 — 「실행 중 · 12초 · 3/6」(D-340). 실행 중일 때만 그린다(나타난 때가 시작이다). */
export function RunProgress({ progress, since, className }: RunProgressProps) {
  const [mountedAt] = useState(Date.now);
  const [now, setNow] = useState(mountedAt);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  const sec = Math.max(0, Math.floor((now - (since ? Date.parse(since) : mountedAt)) / 1000));
  const total = progress?.total ?? 0;
  return (
    <div className={cn('text-sm tabular-nums text-muted-foreground', className)}>
      <span role="status">실행 중</span>
      {sec >= SHOW_AFTER_SEC && ` · ${elapsedText(sec)}`}
      {progress && total > 0 && (
        <>
          {` · ${formatNumber(progress.done)}/${formatNumber(total)}`}
          <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted">
            <div className="h-full w-full origin-left bg-primary transition-transform duration-300"
              style={{ transform: `scaleX(${progress.done / total})` }} />
          </div>
        </>
      )}
    </div>
  );
}
