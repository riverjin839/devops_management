import { useMemo, useRef, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import type { WorkGuide } from '@/types';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { fieldClass } from '@/components/ui/input';
import { cn } from '@/lib/utils';

interface Row { id: string; title: string; depth: number; path: string }

/** 깊이별 들여쓰기 — 다섯 단계부터는 같게 둔다(경로는 hover). */
const INDENT = ['pl-3', 'pl-7', 'pl-11', 'pl-[3.75rem]', 'pl-[4.75rem]'];

/**
 * 상위 문서 고르기 — 문서 트리를 들여쓰기로 펼쳐 보이고, 검색하면 경로로 좁힌다.
 * `exclude` 는 고를 수 없는 문서(수정 중인 문서와 그 하위 — 순환 방지).
 */
export function ParentPicker({ id, guides, exclude, value, onChange }: {
  id: string;
  guides: WorkGuide[];
  exclude: Set<string>;
  value: string;
  onChange: (parentId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [cursor, setCursor] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  // 트리 순서(형제는 제목순)로 편 행 목록 — 고아(상위가 없어진 문서)는 최상위로 본다.
  const rows = useMemo(() => {
    const ids = new Set(guides.map((g) => g.id));
    const kids = new Map<string, WorkGuide[]>();
    for (const g of guides) {
      const key = g.parentId && ids.has(g.parentId) ? g.parentId : '';
      kids.set(key, [...(kids.get(key) ?? []), g]);
    }
    const out: Row[] = [];
    const seen = new Set<string>();
    const walk = (pid: string, depth: number, prefix: string) => {
      for (const g of (kids.get(pid) ?? []).sort((a, b) => a.title.localeCompare(b.title, 'ko'))) {
        if (exclude.has(g.id) || seen.has(g.id)) continue;
        seen.add(g.id);
        const path = prefix ? `${prefix} › ${g.title}` : g.title;
        out.push({ id: g.id, title: g.title, depth, path });
        walk(g.id, depth + 1, path);
      }
    };
    walk('', 0, '');
    return out;
  }, [guides, exclude]);

  const needle = q.trim().toLowerCase();
  const shown: (Row | null)[] = needle
    ? rows.filter((r) => r.path.toLowerCase().includes(needle))
    : [null, ...rows];  // null = 최상위
  const current = rows.find((r) => r.id === value);

  const pick = (r: Row | null) => {
    onChange(r?.id ?? '');
    setOpen(false);
  };

  const move = (d: number) => {
    const next = Math.max(0, Math.min(shown.length - 1, cursor + d));
    setCursor(next);
    listRef.current?.querySelectorAll('[role="option"]')[next]?.scrollIntoView({ block: 'nearest' });
  };

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) { setQ(''); setCursor(Math.max(0, rows.findIndex((r) => r.id === value) + 1)); }
      }}
    >
      <PopoverTrigger
        id={id}
        title={current?.path ?? '최상위'}
        className={cn(fieldClass, 'flex h-9 w-full items-center gap-1 px-3 text-left')}
      >
        <span className={cn('min-w-0 flex-1 truncate', !current && 'text-muted-foreground')}>{current?.title ?? '최상위'}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="flex items-center gap-2 border-b border-border px-3">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input
            autoFocus
            value={q}
            onChange={(e) => { setQ(e.target.value); setCursor(0); }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
              else if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); if (shown.length) pick(shown[cursor] ?? null); }
            }}
            placeholder="문서 찾기"
            aria-label="상위 문서 찾기"
            className="h-9 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </div>
        <div ref={listRef} role="listbox" aria-label="상위 문서" className="max-h-80 overflow-y-auto py-1">
          {shown.length === 0 && <div className="px-3 py-2 text-sm text-muted-foreground">없음</div>}
          {shown.map((r, i) => (
            <button
              key={r?.id ?? 'root'}
              type="button"
              role="option"
              aria-selected={(r?.id ?? '') === value}
              title={r?.path}
              onClick={() => pick(r)}
              onMouseEnter={() => setCursor(i)}
              className={cn(
                'flex h-8 w-full items-center truncate pr-3 text-left text-sm',
                i === cursor && 'bg-secondary',
                (r?.id ?? '') === value ? 'font-semibold text-primary' : 'text-foreground',
              )}
            >
              <span className={cn('truncate', INDENT[Math.min(needle ? 0 : (r?.depth ?? 0), INDENT.length - 1)])}>
                {!r ? '최상위' : needle ? r.path : r.title}
              </span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
