import type { ReactNode } from 'react';
import { Select } from '@base-ui/react/select';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

/** 필터 선택 공용 컨트롤 — 보드 필터 줄의 모든 선택형 필터가 이 하나를 쓴다.
 *  Base UI Select 위에 얹어 화살표 이동·타입어헤드·Esc 닫기·포커스 복귀를 그대로 받는다.
 *  `value === ''` 는 "전체"(필터 없음)이고, 값이 걸리면 강조 톤으로 보인다. */
export interface FilterOption {
  value: string;
  label: string;
  /** 항목 앞에 붙는 작은 표식(아이콘·상태 점). */
  leading?: ReactNode;
}

interface FilterSelectProps {
  /** 버튼에 먼저 보이는 필터 이름 — "분류", "상태" … */
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: FilterOption[];
  /** "전체" 항목의 문구. 기본 "전체". */
  allLabel?: string;
  className?: string;
}

/** Base UI 는 빈 문자열을 값으로 다루지 않으므로 "전체" 는 내부 센티넬로 주고받는다. */
const ALL = '__all__';

export function FilterSelect({ label, value, onChange, options, allLabel = '전체', className }: FilterSelectProps) {
  const active = value !== '';
  const current = options.find((o) => o.value === value);
  const items = [{ value: ALL, label: allLabel }, ...options.map((o) => ({ value: o.value, label: o.label }))];

  return (
    <Select.Root
      items={items}
      value={active ? value : ALL}
      onValueChange={(v) => onChange(v === ALL || v == null ? '' : String(v))}
    >
      <Select.Trigger
        aria-label={label}
        className={cn(
          'inline-flex h-8 items-center gap-1.5 rounded-xl border px-3 text-sm transition-colors',
          'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary',
          active
            ? 'border-primary/40 bg-primary/10 text-primary'
            : 'border-border bg-secondary text-muted-foreground hover:text-foreground',
          className,
        )}
      >
        <span className="opacity-75">{label}</span>
        <span className="inline-flex items-center gap-1.5 font-semibold">
          {current?.leading}
          {current ? current.label : allLabel}
        </span>
        <ChevronDown className="h-3 w-3 opacity-60" aria-hidden="true" />
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner sideOffset={6} align="start" alignItemWithTrigger={false} className="z-50">
          <Select.Popup className="mi-pop max-h-72 min-w-[180px] overflow-auto rounded-xl border border-border bg-popover p-1 text-popover-foreground shadow-card outline-none">
            <Select.List>
              <FilterItem value={ALL} label={allLabel} />
              {options.map((o) => (
                <FilterItem key={o.value} value={o.value} label={o.label} leading={o.leading} />
              ))}
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}

function FilterItem({ value, label, leading }: { value: string; label: string; leading?: ReactNode }) {
  return (
    <Select.Item
      value={value}
      className="flex cursor-default items-center gap-2 rounded-xl px-2.5 py-1.5 text-sm outline-none data-[highlighted]:bg-secondary data-[selected]:text-primary"
    >
      {leading}
      <Select.ItemText>{label}</Select.ItemText>
      <Select.ItemIndicator className="ml-auto">
        <Check className="h-3.5 w-3.5" aria-hidden="true" />
      </Select.ItemIndicator>
    </Select.Item>
  );
}
