import { useLayoutEffect, useState } from 'react';
import { TOPBAR_PAGE_QUERY, TOPBAR_PAGE_SLOT_ID } from '@/lib/topbar';

/** 화면 머리를 올릴 상단바 자리 — 좁은 화면이거나 자리가 없는 화면(홈·K8S)이면 null. */
export function useTopbarPageSlot(): HTMLElement | null {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  // 그리기 전에 옮겨야 머리가 본문에 한 번 보였다 사라지지 않는다.
  useLayoutEffect(() => {
    const mql = window.matchMedia(TOPBAR_PAGE_QUERY);
    const sync = () => setSlot(mql.matches ? document.getElementById(TOPBAR_PAGE_SLOT_ID) : null);
    sync();
    mql.addEventListener('change', sync);
    return () => mql.removeEventListener('change', sync);
  }, []);
  return slot;
}
