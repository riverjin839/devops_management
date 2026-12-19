import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * 아이콘만 보이다가 hover·포커스 때 라벨이 옆으로 펼쳐지는 버튼(D-267 펼쳐지는 버튼) — 「+」→「+ 새 항목」.
 * 라벨은 aria-label·title 로도 붙어 터치 기기·스크린리더에서 그대로 읽힌다.
 */
export const ExpandButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: ReactNode;
  label: string;
  variant?: 'default' | 'outline';
}>(({ icon, label, variant = 'default', className, ...props }, ref) => (
  <button ref={ref} type="button" aria-label={label} title={label}
    className={cn(buttonVariants({ variant, size: 'default' }), 'mi-expand-btn gap-0 px-2', className)} {...props}>
    {icon}
    <span className="mi-expand-label"><span className="pl-1.5">{label}</span></span>
  </button>
));
ExpandButton.displayName = 'ExpandButton';
