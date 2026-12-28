/* eslint-disable react-refresh/only-export-components -- buttonVariants shared alongside Button, same pattern as StatusBadge.tsx */
import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '@/lib/utils';

// 비활성 버튼도 포인터를 받는다(pointer-events-none 금지) — 권한·상태 사유를 title 로 띄우는 버튼이 많다(DESIGN_SYSTEM §12.9 withHint).
const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl text-sm font-medium mi-press disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-primary/90 active:bg-primary/80',
        destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90 active:bg-destructive/80',
        outline: 'border border-border bg-card hover:bg-secondary active:bg-muted',
        secondary: 'bg-secondary text-secondary-foreground shadow-control hover:bg-secondary/80 active:bg-muted',
        ghost: 'hover:bg-secondary hover:text-foreground active:bg-muted',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        // 높이 규격(D-257): 기본·sm·icon 은 입력(ui/input, h-8)과 같은 32px — 한 줄에 놓으면 위아래가 맞는다.
        default: 'h-8 px-3 [&_svg]:size-4',
        sm: 'h-8 px-2.5 text-xs [&_svg]:size-3.5',
        lg: 'h-9 px-4 [&_svg]:size-4',
        icon: 'h-8 w-8 [&_svg]:size-4',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  /** true면 자식 엘리먼트에 버튼 스타일/props 만 전달(Radix Slot) — 링크를 버튼처럼 쓸 때 등 */
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = 'Button';

export { Button, buttonVariants };
