import { useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

/**
 * 공용 분절 선택기 — 탭·토글 모양을 하나로 맞춘다(K8s 자원 관리에서 승격, K8s 클러스터 허브 탭바도 사용).
 * - `mode="tabs"`: 아래 내용을 통째로 바꾸는 탭(`role="tablist"`/`tab` + `aria-selected`, ←/→ 로 이동).
 * - `mode="toggle"`(기본): 같은 내용의 기준값만 바꾸는 토글(`role="group"` + `aria-pressed`).
 * - 옵션의 3번째 요소(선택)는 그 탭의 설명 — 마우스오버·포커스 툴팁으로 보여 준다.
 * - 선택 배경은 버튼마다 그리지 않고 표시자 하나가 선택된 탭으로 미끄러진다(D-266).
 */
export function SegTabs<T extends string>({ value, onChange, options, label, mode = 'toggle', size = 'sm', className = '', idPrefix }: {
  value: T; onChange: (v: T) => void; options: readonly (readonly [T, ReactNode] | readonly [T, ReactNode, string])[];
  label: string; mode?: 'tabs' | 'toggle'; size?: 'sm' | 'md'; className?: string;
  /** 주면 탭에 `{idPrefix}-tab-{값}` id 와 `aria-controls={idPrefix}-panel-{값}` 를 단다 — 패널이 `aria-labelledby` 로 되짚게. */
  idPrefix?: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const groupRef = useRef<HTMLDivElement>(null);
  // moving: 선택이 바뀐 측정에서만 미끄러진다 — 글꼴 로드·창 크기 변화로 다시 잰 값은 바로 반영한다.
  const [ind, setInd] = useState<{ x: number; w: number; i: number; moving: boolean } | null>(null);
  const activeIndex = options.findIndex((o) => o[0] === value);
  useLayoutEffect(() => {
    const measure = () => {
      const el = refs.current[activeIndex];
      const group = groupRef.current;
      if (!el || !group) { setInd(null); return; }
      // 소수점 위치까지 잰다(offsetLeft 는 정수로 잘려 버튼 배경과 1px 어긋난다). 열리는 중인 팝업의 scale 은 나눠서 뺀다.
      const g = group.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      const scale = group.offsetWidth ? g.width / group.offsetWidth : 1;
      const next = { x: (r.left - g.left) / scale - group.clientLeft, w: r.width / scale, i: activeIndex };
      setInd((prev) => ({ ...next, moving: prev != null && prev.i !== activeIndex }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (groupRef.current) ro.observe(groupRef.current);
    return () => ro.disconnect();
  }, [activeIndex, options.length]);
  const isTabs = mode === 'tabs';
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    if (!isTabs || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End')) return;
    e.preventDefault();
    const n = options.length;
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + n) % n;
    onChange(options[next][0]);
    refs.current[next]?.focus();
  };
  const pad = size === 'md' ? 'px-3 py-1 text-sm' : 'px-2 py-0.5 text-xs';
  return (
    <div ref={groupRef} role={isTabs ? 'tablist' : 'group'} aria-label={label}
      className={`relative inline-flex rounded-xl border border-border bg-muted/20 p-0.5 ${className}`}>
      {ind && (
        <span aria-hidden data-moving={ind.moving || undefined}
          className="mi-seg-ind absolute left-0 top-0.5 bottom-0.5 rounded-lg bg-primary"
          style={{ transform: `translateX(${ind.x}px)`, width: ind.w }} />
      )}
      {options.map((opt, i) => {
        const [k, l] = opt;
        const hint = opt.length > 2 ? opt[2] : undefined;
        const on = value === k;
        const props = {
          type: 'button' as const,
          ref: (el: HTMLButtonElement | null) => { refs.current[i] = el; },
          role: isTabs ? 'tab' : undefined,
          id: isTabs && idPrefix ? `${idPrefix}-tab-${k}` : undefined,
          'aria-controls': isTabs && idPrefix ? `${idPrefix}-panel-${k}` : undefined,
          'aria-selected': isTabs ? on : undefined,
          'aria-pressed': isTabs ? undefined : on,
          tabIndex: isTabs && !on ? -1 : undefined,
          onClick: () => onChange(k),
          onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => onKey(e, i),
          className: `mi-press relative inline-flex items-center gap-1 rounded-lg ${pad} ${on ? 'text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`,
        };
        if (!hint) return <button key={k} {...props}>{l}</button>;
        return (
          <Tooltip key={k}>
            <TooltipTrigger {...props}>{l}</TooltipTrigger>
            <TooltipContent className="max-w-[320px]">{hint}</TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
}
