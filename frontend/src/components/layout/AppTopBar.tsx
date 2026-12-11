import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Bot, ChevronDown, Star, Sun, Menu, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavCatalog } from '@/hooks/useNavCatalog';
import { useAuthStore } from '@/stores/authStore';
import { useFavorites } from '@/hooks/useFavorites';
import { useInstalledAppsActions } from '@/hooks/useHomePrefs';
import { useToday } from '@/hooks/useToday';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useNavLabel } from '@/i18n/useNavLabel';
import { useLocale } from '@/i18n/useLocale';
import { fmtShellDate } from '@/i18n/format';
import { FlyoutShell, FlyoutLink, FlyoutAction } from './NavFlyout';
import { FavoritesFlyoutBody } from './FavoritesFlyoutBody';
import { WorkAlarmBell } from './WorkAlarmBell';
import { AddAppDialog } from './AddAppDialog';
import { filterSectionsByAccess, installableAppById, topbarAppSections } from './installableApps';

// Sidebar.tsx 의 flyout hover-intent 와 동일한 지연값 — 두 진입점의 체감 반응 속도를 맞춘다.
const HOVER_OPEN_DELAY = 150;
const HOVER_CLOSE_DELAY = 200;

/**
 * 전역 상단바 — 사용자가 설치(opt-in)한 업무 도메인 leaf 페이지 + 즐겨찾기를
 * 이름 옆에 노출한다.
 *
 * 예전엔 "협업"/"문서 관리" 그룹 전체와 즐겨찾기가 항상 떠 있었다. 사용자 요청("업무 관리로
 * 개명 + 문서관리·즐겨찾기·아일랜드도 개인이 추가하는 방식으로")에 따라 사이드바와 같은
 * opt-in leaf 카탈로그로 바꿨다 — 기본은 `/tasks-mgmt` + "+" 버튼이고, 옛 레이아웃 계정은
 * 행 단위 버전 이관으로 변환된다(main.py::_migrate_home_prefs_layout).
 */
export function AppTopBar() {
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const myName = user?.displayName?.trim() || user?.username || null;
  useToday(); // 자정 넘기면 날짜 표기가 갱신되도록 리렌더만 구독(반환값은 안 씀)
  const { t } = useTranslation();
  const { locale } = useLocale();
  // 표시 라벨 — 관리자 커스텀 라벨 우선, 없으면 현재 로케일 번역(R-6).
  const getLabel = useNavLabel();
  const { navMap, featureAllowed } = useNavCatalog();
  const { isPinned, togglePin } = useFavorites();

  const {
    homePrefs, installedApps, toggle: toggleInstalledApp, move: moveInstalledApp, reset: resetInstalledApps,
  } = useInstalledAppsActions();
  const topbarInstalled = useMemo(
    () => installedApps.filter((id) => installableAppById(id)?.domain === 'work'),
    [installedApps],
  );
  const [catalogOpen, setCatalogOpen] = useState(false);
  const catalogSections = useMemo(
    () => filterSectionsByAccess(topbarAppSections(), featureAllowed),
    [featureAllowed],
  );

  const [favoritesOpen, setFavoritesOpen] = useState(false);
  const [favoritesAnchor, setFavoritesAnchor] = useState<DOMRect | null>(null);

  // D-076 — `lg:` 미만(<1024px)에서는 버튼이 `overflow-x-auto` 로 조용히 잘려 보이지
  // 않게 밀려나므로, 개별 버튼 대신 이 트리거 하나로 접는다.
  const [moreOpen, setMoreOpen] = useState(false);
  const [moreAnchor, setMoreAnchor] = useState<DOMRect | null>(null);
  // D-080 — 클릭/키보드로 연 flyout 만 첫 항목으로 포커스를 옮기고 닫힐 때 트리거로 돌아온다.
  // hover 로 연 것은 포커스를 건드리지 않는다(Sidebar.tsx 와 동일).
  const [flyoutFocus, setFlyoutFocus] = useState<{ autoFocus: boolean; trigger: HTMLElement | null }>({ autoFocus: false, trigger: null });
  const focusProps = { autoFocus: flyoutFocus.autoFocus, returnFocusTo: flyoutFocus.trigger };

  // 마우스를 올리면(hover-intent) 클릭 없이도 드롭다운이 바로 열리고, 벗어나면 지연 후
  // 닫힌다. Sidebar.tsx 와 동일한 패턴 — 패널 위에서는 onMouseEnter 가 예약된 닫기를
  // 취소해준다(FlyoutShell onMouseEnter/onMouseLeave).
  const openTimerRef = useRef<number | undefined>(undefined);
  const closeTimerRef = useRef<number | undefined>(undefined);
  const clearHoverTimers = () => {
    if (openTimerRef.current !== undefined) { window.clearTimeout(openTimerRef.current); openTimerRef.current = undefined; }
    if (closeTimerRef.current !== undefined) { window.clearTimeout(closeTimerRef.current); closeTimerRef.current = undefined; }
  };
  // 여러 드롭다운이 동시에 열리지 않도록, 새로 열기 전에 나머지를 전부 닫는다.
  const closeAllFlyouts = () => {
    setFavoritesOpen(false);
    setMoreOpen(false);
  };
  const scheduleFlyoutOpen = (openFn: () => void) => {
    clearHoverTimers();
    openTimerRef.current = window.setTimeout(() => {
      closeAllFlyouts();
      setFlyoutFocus({ autoFocus: false, trigger: null });
      openFn();
      openTimerRef.current = undefined;
    }, HOVER_OPEN_DELAY);
  };
  const scheduleFlyoutClose = (closeFn: () => void) => {
    clearHoverTimers();
    closeTimerRef.current = window.setTimeout(() => {
      closeFn();
      closeTimerRef.current = undefined;
    }, HOVER_CLOSE_DELAY);
  };
  const cancelScheduledClose = () => {
    if (closeTimerRef.current !== undefined) { window.clearTimeout(closeTimerRef.current); closeTimerRef.current = undefined; }
  };
  useEffect(() => clearHoverTimers, []);

  useEffect(() => { setFavoritesOpen(false); setMoreOpen(false); }, [location.pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setFavoritesOpen(false); setMoreOpen(false); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);


  const dateStr = fmtShellDate(new Date(), locale);

  /** leaf 링크 하나를 가로 pill 버튼으로 그린다 — 설치 단위 자체가 최하위 메뉴라 드롭다운이 없다. */
  const renderLeafButton = (path: string, key: string) => {
    const entry = navMap[path];
    if (!entry || !featureAllowed(path)) return null;
    const active = location.pathname === path;
    return (
      <Link
        key={key}
        to={path}
        className={cn(
          'flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-sm whitespace-nowrap transition-colors',
          active ? 'bg-primary/10 text-primary font-semibold' : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
        )}
      >
        <entry.icon className={cn('w-4 h-4 flex-shrink-0', entry.iconColor)} />
        {getLabel(path)}
      </Link>
    );
  };

  const renderInstalled = () => topbarInstalled.map((appId) => {
    if (appId === 'favorites') {
      const isOpen = favoritesOpen;
      return (
        <button
          key="favorites"
          type="button"
          aria-haspopup="menu"
          aria-expanded={isOpen}
          title={t('shell.favorites')}
          aria-label={t('shell.favorites')}
          onMouseEnter={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            scheduleFlyoutOpen(() => { setFavoritesOpen(true); setFavoritesAnchor(rect); });
          }}
          onMouseLeave={() => scheduleFlyoutClose(() => setFavoritesOpen(false))}
          onClick={(e) => {
            clearHoverTimers();
            const rect = e.currentTarget.getBoundingClientRect();
            const wasOpen = favoritesOpen;
            closeAllFlyouts();
            setFlyoutFocus({ autoFocus: true, trigger: e.currentTarget });
            if (!wasOpen) { setFavoritesAnchor(rect); setFavoritesOpen(true); }
          }}
          className={cn(
            'flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-sm whitespace-nowrap transition-colors',
            isOpen ? 'bg-primary/10 text-primary font-semibold' : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
          )}
        >
          <Star className="w-4 h-4 flex-shrink-0" />
          {t('shell.favorites')}
        </button>
      );
    }
    return renderLeafButton(appId, appId);
  });

  return (
    <header className="sticky top-0 z-30 flex-none h-[var(--topbar-h)] flex items-center gap-3 pl-3 lg:pl-4 pr-3 lg:pr-4 border-b border-border bg-background">
      {/* 사용자 / 날짜 */}
      <div className="relative z-10 flex items-center gap-2 min-w-0 flex-shrink-0">
        <Sun className="w-4 h-4 text-primary flex-shrink-0" />
        {myName && <span className="text-sm font-semibold leading-none whitespace-nowrap">{t('shell.topbar.greeting', { name: myName })}</span>}
        <span className="text-xs text-muted-foreground tabular-nums hidden sm:inline">{dateStr}</span>
      </div>

      {/* 설치된 업무 도메인 앱 — 사용자가 opt-in 으로 고른 leaf 페이지 + 즐겨찾기/아일랜드.
          relative z-10 로 아래 click-outside 오버레이(z-0)보다 위에 둔다 — 안 그러면 버튼이
          포지션 없는 요소라 오버레이가 항상 위에 그려져, hover 로 연 flyout 이 열리자마자
          오버레이에 가려 mouseleave 로 판정돼 바로 닫혀버린다. */}
      <nav aria-label={t('shell.topbar.workNav')} className="relative z-10 hidden lg:flex items-center gap-1 min-w-0 overflow-x-auto">
        {renderInstalled()}
        <button
          type="button"
          title={t('shell.topbar.catalog.title')}
          aria-label={t('shell.topbar.catalog.title')}
          onClick={() => setCatalogOpen(true)}
          className="flex items-center justify-center w-8 h-8 rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors flex-shrink-0"
        >
          <Plus className="w-4 h-4" />
        </button>
      </nav>

      {/* D-076 — 1024px 미만은 개별 버튼 대신 이 트리거 하나로 접는다. */}
      <div className="relative z-10 lg:hidden flex items-center gap-1">
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={moreOpen}
          title={t('shell.topbar.workMenu')}
          aria-label={t('shell.topbar.workMenu')}
          onMouseEnter={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            scheduleFlyoutOpen(() => { setMoreOpen(true); setMoreAnchor(rect); });
          }}
          onMouseLeave={() => scheduleFlyoutClose(() => setMoreOpen(false))}
          onClick={(e) => {
            clearHoverTimers();
            const rect = e.currentTarget.getBoundingClientRect();
            setFlyoutFocus({ autoFocus: true, trigger: e.currentTarget });
            setMoreAnchor(rect);
            setMoreOpen((cur) => !cur);
          }}
          className={cn(
            'flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-sm whitespace-nowrap transition-colors',
            moreOpen
              ? 'bg-primary/10 text-primary font-semibold'
              : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
          )}
        >
          <Menu className="w-4 h-4 flex-shrink-0" />
          {t('shell.topbar.menu')}
          <ChevronDown className="w-3.5 h-3.5 flex-shrink-0" />
        </button>
        <button
          type="button"
          title={t('shell.topbar.catalog.title')}
          aria-label={t('shell.topbar.catalog.title')}
          onClick={() => setCatalogOpen(true)}
          className="flex items-center justify-center w-8 h-8 rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors flex-shrink-0"
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>

      <div className="relative z-10 ml-auto flex items-center gap-1.5 flex-shrink-0">
        {/* DEVOPS AI ASSISTANT 진입점 — 예전 화면 검색 버튼 자리. 화면 검색은 Ctrl/⌘+K 단축키로 남는다. */}
        <Tooltip>
          <TooltipTrigger
            render={<Link to="/assistant" />}
            aria-label={t('shell.topbar.assistant')}
            aria-keyshortcuts="Control+J Meta+J"
            aria-current={location.pathname.startsWith('/assistant') ? 'page' : undefined}
            className={cn(
              'flex items-center justify-center w-8 h-8 rounded-lg border border-border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              location.pathname.startsWith('/assistant')
                ? 'bg-primary/10 text-primary'
                : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
            )}
          >
            <Bot className="w-4 h-4" />
          </TooltipTrigger>
          <TooltipContent side="bottom">{t('shell.topbar.assistant')}</TooltipContent>
        </Tooltip>
        <div className="flex items-center rounded-lg border border-border bg-card overflow-hidden">
          <WorkAlarmBell />
        </div>
      </div>

      {moreOpen && moreAnchor && (
        <>
          <div className="fixed inset-0 z-0" onClick={() => setMoreOpen(false)} aria-hidden />
          <FlyoutShell
            title={t('shell.topbar.workMenu')}
            anchorRect={moreAnchor}
            placement="bottom"
            {...focusProps}
            onClose={() => setMoreOpen(false)}
            onMouseEnter={cancelScheduledClose}
            onMouseLeave={() => scheduleFlyoutClose(() => setMoreOpen(false))}
          >
            <div className="space-y-1 pb-2">
              {topbarInstalled.length === 0 && (
                <div className="px-3 py-4 text-xs text-muted-foreground text-center leading-relaxed">
                  {t('shell.topbar.noApps')}
                </div>
              )}
              {topbarInstalled.map((appId) => {
                if (appId === 'favorites') {
                  return (
                    <FlyoutAction
                      key="favorites"
                      label={t('shell.favorites')}
                      Icon={Star}
                      onSelect={() => { setMoreOpen(false); setFavoritesAnchor(moreAnchor); setFavoritesOpen(true); }}
                    />
                  );
                }
                const entry = navMap[appId];
                if (!entry || !featureAllowed(appId)) return null;
                return (
                  <FlyoutLink
                    key={appId}
                    to={appId}
                    label={getLabel(appId)}
                    Icon={entry.icon}
                    iconColor={entry.iconColor}
                    iconSize={entry.iconSize}
                    active={location.pathname === appId}
                    onSelect={() => setMoreOpen(false)}
                    isPinned={isPinned(appId)}
                    onTogglePin={() => togglePin(appId)}
                  />
                );
              })}
            </div>
          </FlyoutShell>
        </>
      )}

      {favoritesOpen && favoritesAnchor && (
        <>
          <div className="fixed inset-0 z-0" onClick={() => setFavoritesOpen(false)} aria-hidden />
          <FlyoutShell
            title={t('shell.favorites')}
            anchorRect={favoritesAnchor}
            placement="bottom"
            {...focusProps}
            onClose={() => setFavoritesOpen(false)}
            onMouseEnter={cancelScheduledClose}
            onMouseLeave={() => scheduleFlyoutClose(() => setFavoritesOpen(false))}
          >
            <FavoritesFlyoutBody onClose={() => setFavoritesOpen(false)} />
          </FlyoutShell>
        </>
      )}

      {/* 상단바 "앱 추가" 카탈로그 — 이름 옆에 설치할 leaf 페이지 + 즐겨찾기를 고른다. */}
      <AddAppDialog
        open={catalogOpen}
        onClose={() => setCatalogOpen(false)}
        title={t('shell.topbar.catalog.title')}
        description={t('shell.topbar.catalog.description')}
        sections={catalogSections}
        installedApps={installedApps}
        onToggle={toggleInstalledApp}
        customized={homePrefs?.installedAppsCustomized ?? false}
        onReset={resetInstalledApps}
        onMove={moveInstalledApp}
      />
    </header>
  );
}
