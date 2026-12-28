import { cn } from '@/lib/utils';

// 접힘 ↔ 펼침 화살표가 돌지 않고 선 모양 자체가 바뀐다(D-268 아이콘 변신). 경로 모양은 index.css `.mi-d-*`.
// CSS `d` 를 모르는 브라우저(Safari 등)는 `d` 속성으로 바로 바뀐다 — CSS 가 있으면 속성보다 앞선다.
const PATHS = {
  chevrons: ['M6 17L11 12L6 7M13 17L18 12L13 7', 'M18 17L13 12L18 7M11 17L6 12L11 7'],
  chevron: ['M9 18L15 12L9 6', 'M6 9L12 15L18 9'],
} as const;

export function MorphChevron({ kind, on, className }: { kind: keyof typeof PATHS; on: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"
      className={className} data-on={on || undefined} aria-hidden="true">
      <path className={cn('mi-dpath', `mi-d-${kind}`)} d={PATHS[kind][on ? 1 : 0]} />
    </svg>
  );
}
