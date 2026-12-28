// 상태 일러스트 — @lucasmarkes/hairline 의 등각 선화(MIT). 상세 화면의 넓은 칸에서 대상의 운영 레벨을 그림으로 보인다.
// 레벨이 높을수록 포인터에 세게 반응하고(intensity), 경고·위험은 그림이 스스로 움직인다(play — prefers-reduced-motion 이면 쉰다).
// 색은 테마 토큰에서 온다(`index.css` 의 `.hairline-level`) — 켜진 선만 레벨 색, 나머지는 중립.
import { Cabinet, Exploded, Router, Stack, Terminal } from '@lucasmarkes/hairline/react';
import { cn } from '@/lib/utils';
import type { ManagerLevel } from '@/types';
import { LEVEL_LABEL } from './shared';
import type { LevelFigureKind, LevelFigureProps } from './LevelFigure';

/** 대상 종류 → 그림. 앱 = 층으로 나뉜 앱 창, 그 외는 가까운 사물. */
const FIGURES: Record<LevelFigureKind, typeof Exploded> = { app: Exploded, terminal: Terminal, stack: Stack, cabinet: Cabinet, router: Router };

const INTENSITY: Record<ManagerLevel, number> = { ok: 0.2, unknown: 0.35, warning: 0.65, critical: 0.95 };

export default function LevelFigureImpl({ level, kind = 'app', name, className }: LevelFigureProps) {
  const Figure = FIGURES[kind];
  return (
    <Figure
      className={cn('hairline-level w-full', className)}
      data-level={level}
      intensity={INTENSITY[level]}
      play={level === 'warning' || level === 'critical'}
      label={[name, `상태 ${LEVEL_LABEL[level]}`].filter(Boolean).join(' — ')}
    />
  );
}
