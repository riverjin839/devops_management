import { cssVarColor } from '@/lib/chartTokens';

// ── Constants ───────────────────────────────────────────────────────────────
// 노드 색은 사용자 데이터(저장값 hex)라 raw hex 화이트리스트 — 라벨만 한국어(§12.12-11).
export const NODE_COLORS = [
  { label: '기본', value: '' },
  { label: '청회색', value: '#64748b' },
  { label: '회색', value: '#6b7280' },
  { label: '진회색', value: '#71717a' },
  { label: '갈회색', value: '#78716c' },
  { label: '빨강', value: '#ef4444' },
  { label: '주황', value: '#f97316' },
  { label: '호박색', value: '#f59e0b' },
  { label: '노랑', value: '#eab308' },
  { label: '청록', value: '#14b8a6' },
  { label: '시안', value: '#06b6d4' },
  { label: '하늘색', value: '#0ea5e9' },
  { label: '파랑', value: '#3b82f6' },
  { label: '남색', value: '#6366f1' },
  { label: '보라', value: '#8b5cf6' },
  { label: '자주', value: '#a855f7' },
  { label: '분홍', value: '#ec4899' },
  { label: '장미색', value: '#f43f5e' },
  { label: '에메랄드', value: '#10b981' },
  { label: '연두', value: '#84cc16' },
  { label: '자홍', value: '#d946ef' },
];

// 가지·기본 노드 색은 테마 토큰(R-1). SVG/PNG 내보내기가 var() 를 풀지 못하므로 캔버스에서
// cssVarColor 리터럴로 바꿔 쓰고, 테마가 바뀌면 다시 읽는다. 사용자가 고른 node.color(hex)는 데이터라 그대로 둔다.
const BRANCH_TOKENS = ['--chart-1', '--chart-4', '--chart-6', '--chart-2', '--chart-3', '--chart-7', '--chart-5', '--chart-8'];

export interface MindMapPalette {
  root: string;
  node: string;
  branch: string[];
  badgeText: string;
}

export function mindMapPalette(): MindMapPalette {
  return {
    root: cssVarColor('--primary'),
    // 내보내기 배경(흰색)과 다크 테마 화면 양쪽에서 읽히는 중간 명도 — foreground 는 다크에서 흰 배경에 묻힌다.
    node: cssVarColor('--muted-foreground'),
    branch: BRANCH_TOKENS.map((t) => cssVarColor(t)),
    badgeText: cssVarColor('--background'),
  };
}
