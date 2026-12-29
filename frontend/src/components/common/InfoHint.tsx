import { useEffect, useId, useState } from 'react';
import { Tooltip as BaseTooltip } from '@base-ui/react/tooltip';

type Side = 'top' | 'bottom' | 'left' | 'right';

const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex]';

/**
 * 설명이 붙을 요소 — InfoHint 를 둔 자리에서 찾는다(D-266: 설명은 라벨·머리글·제목 자체의 hover, ⓘ 아이콘 없음).
 * 1) 감싼 요소가 글자를 직접 가지면 그 요소(`<label>대상 노드 <InfoHint/></label>`, `<th>이름 <InfoHint/></th>`)
 * 2) 아니면 바로 앞 형제 요소(`<h1>제목</h1>{titleExtra}` — PageHeader·MacCard 의 titleExtra)
 * 3) 둘 다 없으면 한 단계 위로 올라가 다시 본다(titleExtra 를 감싼 빈 span 등).
 */
function findTarget(anchor: HTMLElement): HTMLElement | null {
  let node: HTMLElement = anchor;
  for (let depth = 0; depth < 3; depth += 1) {
    const parent = node.parentElement;
    if (!parent) return null;
    const ownText = Array.from(parent.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
    if (ownText) return parent;
    let prev = node.previousElementSibling as HTMLElement | null;
    while (prev?.dataset.infoHint !== undefined) prev = prev.previousElementSibling as HTMLElement | null;
    if (prev) return prev;
    node = parent;
  }
  return null;
}

/**
 * 상시 설명 문장 대신 쓰는 hover 설명 — 아이콘을 그리지 않고, 놓인 자리의 라벨·머리글·제목(`findTarget`)에
 * 마우스를 올리거나 키보드로 포커스하면 툴팁을 띄운다(D-266). 스크린리더는 대상의 `aria-describedby` 로 읽는다.
 * 화면 본문에는 데이터(값·건수·상태·시각)와 결과·오류 문구만 두고, "이건 무엇이다" 류 설명은 여기로 옮긴다(DESIGN_SYSTEM §12.12.1).
 */
export function InfoHint({ text, label, side = 'top', align = 'center' }: { text: string; label?: string; side?: Side; align?: 'start' | 'center' }) {
  const id = useId();
  const [anchor, setAnchor] = useState<HTMLSpanElement | null>(null);
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!anchor || !text) return undefined;
    const el = findTarget(anchor);
    if (!el) return undefined;
    setTarget(el);
    const prevDescribedBy = el.getAttribute('aria-describedby');
    const madeFocusable = !el.matches(FOCUSABLE);
    el.setAttribute('aria-describedby', prevDescribedBy ? `${prevDescribedBy} ${id}` : id);
    el.classList.add('cursor-help');
    if (madeFocusable) el.tabIndex = 0;
    const show = () => setOpen(true);
    const hide = () => setOpen(false);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') hide(); };
    el.addEventListener('mouseenter', show);
    el.addEventListener('mouseleave', hide);
    el.addEventListener('focus', show);
    el.addEventListener('blur', hide);
    el.addEventListener('keydown', onKey);
    return () => {
      el.removeEventListener('mouseenter', show);
      el.removeEventListener('mouseleave', hide);
      el.removeEventListener('focus', show);
      el.removeEventListener('blur', hide);
      el.removeEventListener('keydown', onKey);
      if (prevDescribedBy) el.setAttribute('aria-describedby', prevDescribedBy);
      else el.removeAttribute('aria-describedby');
      el.classList.remove('cursor-help');
      if (madeFocusable) el.removeAttribute('tabindex');
      setOpen(false);
      setTarget(null);
    };
  }, [anchor, text, id]);

  if (!text) return null;
  return (
    <>
      <span ref={setAnchor} id={id} data-info-hint="" hidden>{label ? `${label}: ${text}` : text}</span>
      <BaseTooltip.Root open={open && !!target}>
        <BaseTooltip.Portal>
          <BaseTooltip.Positioner anchor={target} side={side} align={align} sideOffset={6} className="z-[70]">
            <BaseTooltip.Popup className="pointer-events-none max-w-[320px] whitespace-pre-line rounded-lg border border-border bg-popover px-2.5 py-1.5 text-xs font-normal text-popover-foreground shadow-md">
              {text}
            </BaseTooltip.Popup>
          </BaseTooltip.Positioner>
        </BaseTooltip.Portal>
      </BaseTooltip.Root>
    </>
  );
}
