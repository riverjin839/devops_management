// 노드 행 동작 메뉴(⋯) — CM 서비스 행의 ▾ 처럼 행에서 바로 그 노드의 다음 작업으로.
// 조작 자체는 기존 화면이 한다(인스펙터·SSH·라벨·cordon/drain = K8s 상세 관리). 유지보수 시작만 이 화면의 대화상자.
import { CLUSTER_BASE } from '@/lib/clusterHref';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Ban, MoreHorizontal, ScanSearch, Tags, TerminalSquare, Wrench } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { NodeHubRow } from '@/types';

const MENU_W = 220;

export function NodeRowMenu({ clusterId, row, canOperate, operateHint, onStartMaintenance }: {
  clusterId: string;
  row: NodeHubRow;
  canOperate: boolean;
  /** `useCanOperate().withHint` — 권한 없을 때 사유를 붙인 title. */
  operateHint: (title: string) => string;
  onStartMaintenance: (node: string) => void;
}) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!open || !btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    const h = menuRef.current?.offsetHeight ?? 220;
    const below = r.bottom + 4 + h <= window.innerHeight;
    setPos({ top: below ? r.bottom + 4 : Math.max(8, r.top - 4 - h), left: Math.max(8, Math.min(r.right - MENU_W, window.innerWidth - MENU_W - 8)) });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const close = () => setOpen(false);
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!menuRef.current?.contains(t) && !btnRef.current?.contains(t)) close();
    };
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  const goView = (view: string) => { setOpen(false); navigate(`${CLUSTER_BASE}/${clusterId}/${view}`); };
  const items: { key: string; icon: typeof Ban; label: string; run: () => void; disabled?: boolean; title?: string; danger?: boolean; sep?: boolean }[] = [
    { key: 'inspect', icon: ScanSearch, label: '노드 검사', run: () => goView('inspector?scope=node') },
    { key: 'ssh', icon: TerminalSquare, label: 'SSH', run: () => goView('node-ssh') },
    { key: 'labels', icon: Tags, label: '노드 라벨', run: () => goView('node-labels') },
    {
      key: 'maint', icon: Wrench, label: '유지보수 시작', sep: true, disabled: !canOperate || row.inMaintenance,
      title: row.inMaintenance ? '이미 유지보수 중' : operateHint('유지보수 시작'),
      run: () => { setOpen(false); onStartMaintenance(row.name); },
    },
    { key: 'cordon', icon: Ban, label: 'cordon · drain', danger: true, title: 'K8s 상세 관리 ▸ 노드에서', run: () => goView('manage') },
  ];

  const label = `${row.name} 동작`;
  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'row-menu-btn grid h-7 w-7 place-items-center rounded-xl border text-muted-foreground transition-colors',
          'hover:border-border hover:bg-card hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          open ? 'border-border bg-card text-foreground' : 'border-transparent',
        )}
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
      </button>
      {open && createPortal(
        <div
          ref={menuRef}
          role="menu"
          aria-label={label}
          tabIndex={-1}
          style={pos ? { top: pos.top, left: pos.left } : undefined}
          className={cn('fixed z-50 w-[220px] rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-lg', !pos && 'invisible')}
          onKeyDown={(e) => {
            const its = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])'));
            const i = its.indexOf(document.activeElement as HTMLElement);
            if (e.key === 'ArrowDown') { e.preventDefault(); its[(i + 1) % its.length]?.focus(); }
            if (e.key === 'ArrowUp') { e.preventDefault(); its[(i - 1 + its.length) % its.length]?.focus(); }
            if (e.key === 'Escape') { setOpen(false); btnRef.current?.focus(); }
          }}
        >
          {items.map((it) => (
            <div key={it.key}>
              {it.sep && <div className="mx-1 my-1 border-t border-border" role="separator" />}
              <button
                type="button"
                role="menuitem"
                disabled={it.disabled}
                title={it.title}
                onClick={it.run}
                className={cn(
                  'flex w-full items-center gap-2.5 whitespace-nowrap rounded-xl px-2.5 py-1.5 text-left text-sm',
                  'hover:bg-secondary focus-visible:bg-secondary focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50',
                  it.danger ? 'text-status-critical' : 'text-foreground',
                )}
              >
                <it.icon className={cn('h-4 w-4 shrink-0', it.danger ? 'text-status-critical' : 'text-muted-foreground')} aria-hidden="true" />
                {it.label}
              </button>
            </div>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}
