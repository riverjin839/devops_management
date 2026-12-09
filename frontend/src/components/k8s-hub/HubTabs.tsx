import { CLUSTER_BASE } from '@/lib/clusterHref';
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useHubTabShortcuts } from './useHubTabShortcuts';
import { useClusterSwitchGuardStore } from '@/stores/clusterSwitchGuardStore';
import { HUB_CATEGORIES, type HubCategory, type HubView } from './hubViews';
import { sumBadges, type HubBadge, type HubBadges } from './useHubBadges';

interface HubTabsProps {
  clusterId: string;
  /** 접근 제어를 통과한 뷰만. */
  views: readonly HubView[];
  active: HubView;
  /** 탭 행 오른쪽 자리 — 화면 동작 버튼(`PageHeader` actions)과 화면 컨트롤(SSH 대상 노드 선택)이 포털로 들어온다. */
  slotRef?: (el: HTMLDivElement | null) => void;
  /** 화면별 실패·경고 개수 — 상위 탭은 하위 화면 합계. */
  badges?: HubBadges;
}

/** 하위 메뉴 닫힘 지연(ms) — 탭에서 메뉴로 마우스를 옮기는 사이 닫히지 않게. */
const CLOSE_DELAY = 140;
const LAST_KEY = 'pep.k8sHub.lastView';

/** 카테고리별 마지막으로 연 하위 화면 — 상위 탭을 누르면 그 화면으로(세션 동안, 저장 실패는 무시). */
function readLast(): Record<string, string> {
  try { return JSON.parse(sessionStorage.getItem(LAST_KEY) ?? '{}') as Record<string, string>; } catch { return {}; }
}
function writeLast(cat: string, id: string) {
  try { sessionStorage.setItem(LAST_KEY, JSON.stringify({ ...readLast(), [cat]: id })); } catch { /* 저장 불가 — 첫 화면으로 간다 */ }
}

/** 실패·경고 배지 — 둘 다 0 이면 그리지 않는다(정상은 중립). 색은 더 나쁜 쪽. */
export function HubCountBadge({ badge, className }: { badge?: HubBadge; className?: string }) {
  if (!badge || badge.fail + badge.warn === 0) return null;
  const parts = [badge.fail ? `실패 ${badge.fail}` : '', badge.warn ? `경고 ${badge.warn}` : ''].filter(Boolean).join(' · ');
  return (
    <span
      title={parts}
      aria-label={parts}
      className={cn(
        'inline-grid min-w-[18px] h-[18px] place-items-center rounded-full px-1.5 text-xs font-semibold leading-none tabular-nums',
        badge.fail ? 'bg-status-critical/15 text-status-critical' : 'bg-status-warning/15 text-status-warning',
        className,
      )}
    >
      {badge.fail + badge.warn}
    </span>
  );
}

/**
 * 허브 탭 바 — 앱 내비게이션처럼 한 줄. 뷰가 하나뿐인 탭은 누르면 바로 그 화면,
 * 하위 화면이 있는 탭(▾)은 **마우스를 올리면 바로** 하위 메뉴가 열려 한 번에 고른다(터치는 첫 탭이 메뉴를 연다).
 * 상위 탭을 누르면 그 카테고리에서 마지막으로 연 화면으로 간다. 선택된 탭은 밑줄, 하위 화면이 있으면 탭 이름이 그 화면 이름.
 * 뷰 전환은 **path** 이동(`/manager/clusters/:clusterId/:view`) — 뒤로가기가 이전 뷰로 돌아온다. 쿼리는 넘기지 않는다.
 * `[` `]` 단축키로 이전/다음 화면(`useHubTabShortcuts`). 숨은 뷰(링크로 연 관측·로그·진단)는 열려 있는 동안만 끝에 탭으로 보인다.
 */
export function HubTabs({ clusterId, views, active, slotRef, badges = {} }: HubTabsProps) {
  const navigate = useNavigate();
  // 열린 터미널 세션이 있는 뷰(k9s·노드 SSH)는 탭을 떠나기 전에 확인한다(D-246) — 클릭·단축키 모두 여기를 지난다.
  const switchGuard = useClusterSwitchGuardStore((s) => s.guard);
  const [open, setOpen] = useState<HubCategory | null>(null);
  const go = (id: string) => {
    setOpen(null);
    if (id === active.id) return;
    const v = views.find((x) => x.id === id);
    if (v) writeLast(v.category, id);
    const path = `${CLUSTER_BASE}/${clusterId}/${id}`;
    if (switchGuard?.({ clusterId, path })) return;
    navigate(path);
  };

  const groups = HUB_CATEGORIES
    .map((c) => ({ ...c, views: views.filter((v) => v.category === c.id) }))
    .filter((g) => g.views.length > 0);
  // [ ] 로 이전/다음 화면 — 탭 순서대로 이어 붙인 순서(숨은 뷰 제외)
  useHubTabShortcuts(groups.flatMap((g) => g.views.map((v) => v.id)), active.id, go);

  const closeTimer = useRef<number | undefined>(undefined);
  const lastPointer = useRef<string>('mouse');
  const rootRef = useRef<HTMLDivElement | null>(null);
  const cancelClose = () => window.clearTimeout(closeTimer.current);
  const scheduleClose = () => { cancelClose(); closeTimer.current = window.setTimeout(() => setOpen(null), CLOSE_DELAY); };
  useEffect(() => () => window.clearTimeout(closeTimer.current), []);
  // 바깥을 누르면 닫는다(터치에서 연 메뉴).
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!rootRef.current?.contains(e.target as Node)) setOpen(null); };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  const hiddenActive = !groups.some((g) => g.id === active.category);

  const focusItem = (cat: string, idx: number) => {
    const items = rootRef.current?.querySelectorAll<HTMLElement>(`[data-hub-menu="${cat}"] [role="menuitem"]`);
    if (!items?.length) return;
    items[(idx + items.length) % items.length].focus();
  };

  return (
    <div className="flex flex-wrap items-end gap-x-2 border-b border-border" aria-keyshortcuts="[ ]">
      <div ref={rootRef} role="menubar" aria-label="허브 화면" className="flex flex-wrap items-end">
        {groups.map((g) => {
          const multi = g.views.length > 1;
          const isActive = g.id === active.category;
          const Icon = (isActive ? active : g.views[0]).icon;
          const label = multi && isActive ? active.label : g.label;
          const badge = multi ? sumBadges(badges, g.views.map((v) => v.id)) : badges[g.views[0].id];
          const isOpen = open === g.id;
          return (
            <div
              key={g.id}
              className="relative"
              onPointerEnter={(e: ReactPointerEvent) => { if (e.pointerType === 'mouse') { cancelClose(); setOpen(multi ? g.id : null); } }}
              onPointerLeave={(e: ReactPointerEvent) => { if (e.pointerType === 'mouse') scheduleClose(); }}
            >
              <button
                type="button"
                role="menuitem"
                aria-haspopup={multi ? 'menu' : undefined}
                aria-expanded={multi ? isOpen : undefined}
                aria-current={isActive ? 'page' : undefined}
                onPointerDown={(e) => { lastPointer.current = e.pointerType; }}
                onClick={() => {
                  if (!multi) { go(g.views[0].id); return; }
                  // 터치는 마우스오버가 없으니 첫 탭은 메뉴만 연다.
                  if (lastPointer.current !== 'mouse' && !isOpen) { setOpen(g.id); return; }
                  const last = readLast()[g.id];
                  go(g.views.some((v) => v.id === last) ? last : g.views[0].id);
                }}
                onKeyDown={(e: ReactKeyboardEvent) => {
                  if (multi && e.key === 'ArrowDown') { e.preventDefault(); setOpen(g.id); requestAnimationFrame(() => focusItem(g.id, 0)); }
                  if (e.key === 'Escape') setOpen(null);
                }}
                className={cn(
                  'hub-tab relative flex h-10 items-center gap-1.5 whitespace-nowrap rounded-t-xl px-3 text-sm transition-colors',
                  'hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  'after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:transition-colors',
                  isActive ? 'font-semibold text-primary after:bg-primary' : 'text-muted-foreground after:bg-transparent',
                  isOpen && 'bg-secondary text-foreground',
                )}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                {label}
                <HubCountBadge badge={badge} />
                {multi && <ChevronDown className={cn('h-3.5 w-3.5 shrink-0 transition-transform', isOpen && 'rotate-180')} aria-hidden="true" />}
              </button>
              {multi && isOpen && (
                <div
                  role="menu"
                  aria-label={`${g.label} 화면`}
                  data-hub-menu={g.id}
                  tabIndex={-1}
                  className="absolute left-0 top-full z-30 mt-1 min-w-[220px] rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-lg"
                  onKeyDown={(e) => {
                    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'));
                    const i = items.indexOf(document.activeElement as HTMLElement);
                    if (e.key === 'ArrowDown') { e.preventDefault(); focusItem(g.id, i + 1); }
                    if (e.key === 'ArrowUp') { e.preventDefault(); focusItem(g.id, i - 1); }
                    if (e.key === 'Escape') { setOpen(null); }
                  }}
                >
                  {/* 탭과 메뉴 사이 빈틈 — 마우스가 지나가는 동안 닫히지 않게 */}
                  <span className="absolute inset-x-0 -top-2 h-2" aria-hidden="true" />
                  {g.views.map((v) => {
                    const VIcon = v.icon;
                    const cur = v.id === active.id;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        role="menuitem"
                        aria-current={cur ? 'page' : undefined}
                        onClick={() => go(v.id)}
                        className={cn(
                          'flex w-full items-center gap-2.5 whitespace-nowrap rounded-xl px-2.5 py-2 text-left text-sm',
                          'hover:bg-secondary focus-visible:bg-secondary focus-visible:outline-none',
                          cur ? 'bg-primary/10 font-semibold text-primary' : 'text-foreground',
                        )}
                      >
                        <VIcon className={cn('h-4 w-4 shrink-0', cur ? 'text-primary' : 'text-muted-foreground')} aria-hidden="true" />
                        <span className="flex-1">{v.label}</span>
                        <HubCountBadge badge={badges[v.id]} />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
        {hiddenActive && (
          <span
            role="menuitem"
            aria-current="page"
            className="relative flex h-10 items-center gap-1.5 whitespace-nowrap px-3 text-sm font-semibold text-primary after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-primary"
          >
            <active.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            {active.label}
          </span>
        )}
      </div>
      {slotRef && <div ref={slotRef} className="ml-auto flex flex-wrap items-center gap-2 pb-1.5" />}
    </div>
  );
}
