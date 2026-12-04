/* eslint-disable react-refresh/only-export-components -- fieldClass 를 Input 과 함께 내보낸다(button.tsx 의 buttonVariants 와 같은 방식) */
import * as React from 'react';

import { cn } from '@/lib/utils';

/**
 * 입력 상자 공용 모양(D-256).
 * - 테두리는 --input 토큰(배경 대비 3:1 이상), 바탕은 카드와 같은 색(회색 채움 없음).
 * - 포커스는 테두리 + 1px 링 하나(흐린 2px 후광 없음).
 * - 모서리는 rounded-xl 토큰 — 기본 각진 모서리, 설정 「모서리」에서 둥글게(D-258).
 * 크기·폭·여백은 들어 있지 않다. 쓰는 쪽이 한 줄 입력은 `cn(fieldClass, 'w-full h-8 px-2.5')`,
 * 여러 줄 입력은 `cn(fieldClass, 'w-full px-2.5 py-1.5')` 처럼 붙인다.
 */
export const fieldClass =
  'rounded-xl border border-input bg-card text-sm text-foreground placeholder:text-muted-foreground ' +
  'focus-visible:outline-none focus-visible:border-primary focus-visible:ring-1 focus-visible:ring-primary ' +
  'disabled:cursor-not-allowed disabled:opacity-60';

/** 한 줄 입력·선택은 높이 32px(h-8) — ui/button 기본·sm·icon 과 같은 높이(D-257). */
const fieldSize = 'h-8 px-2.5';
/** 여러 줄 입력은 높이를 정하지 않는다. */
const areaSize = 'px-2.5 py-1.5';

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => <input ref={ref} className={cn(fieldClass, fieldSize, className)} {...props} />,
);
Input.displayName = 'Input';

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => <textarea ref={ref} className={cn(fieldClass, areaSize, className)} {...props} />,
);
Textarea.displayName = 'Textarea';

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, ...props }, ref) => <select ref={ref} className={cn(fieldClass, fieldSize, className)} {...props} />,
);
Select.displayName = 'Select';
