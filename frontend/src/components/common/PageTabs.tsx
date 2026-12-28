import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** 화면 맨 위 밑줄 탭 행 — K8S 운영·점검 첫 화면이 함께 쓴다. `actions` 는 행 오른쪽 끝. */
export function PageTabs<T extends string>({ label, tabs, value, onChange, actions }: {
  label: string;
  tabs: readonly { id: T; label: ReactNode }[];
  value: T;
  onChange: (id: T) => void;
  actions?: ReactNode;
}) {
  return (
    <div className="flex items-end gap-2 border-b border-border">
      <div role="tablist" aria-label={label} className="flex min-w-0 flex-1 flex-wrap gap-1">
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}
            className={cn('hub-tab relative flex h-10 items-center gap-1.5 whitespace-nowrap rounded-t-xl px-3 text-sm transition-colors',
              'hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              'after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full',
              value === t.id ? 'font-semibold text-primary after:bg-primary' : 'text-muted-foreground after:bg-transparent')}>
            {t.label}
          </button>
        ))}
      </div>
      {actions}
    </div>
  );
}
