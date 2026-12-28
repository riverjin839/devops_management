// 상태 일러스트 진입점 — 그림 라이브러리(@lucasmarkes/hairline)는 이 그림을 쓰는 화면에서만 받도록 지연 로딩한다.
// 그리는 동안은 같은 5:4 칸을 비워 둬 화면이 밀리지 않는다. 구현은 `LevelFigureImpl.tsx`.
import { lazy, Suspense } from 'react';
import { cn } from '@/lib/utils';
import type { ManagerLevel } from '@/types';

export type LevelFigureKind = 'app' | 'terminal' | 'stack' | 'cabinet' | 'router';

export interface LevelFigureProps {
  level: ManagerLevel;
  kind?: LevelFigureKind;
  /** 접근성 이름에 넣을 대상 이름 */
  name?: string;
  className?: string;
}

const Impl = lazy(() => import('./LevelFigureImpl'));

export function LevelFigure(props: LevelFigureProps) {
  return (
    <Suspense fallback={<div className={cn('aspect-[5/4] w-full', props.className)} aria-hidden="true" />}>
      <Impl {...props} />
    </Suspense>
  );
}
