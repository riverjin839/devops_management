import { useEffect, useRef, useState, type ComponentType } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Moon, MoonStar, Sun, LogOut, User, Settings,
  Home, MessageSquare, HelpCircle, ScrollText, Bug, UserCog, Palette,
} from 'lucide-react';
import { useNavStyleStore, type NavStyle } from '@/stores/navStyleStore';
import { RailIndicator } from './RailIndicator';
import { useRailIndicator } from './useRailIndicator';
import { useUiSettings } from '@/hooks/useUiSettings';
import { useThemeStore } from '@/stores/themeStore';
import { useTranslation } from 'react-i18next';
import { useLocaleSync } from '@/i18n/useLocale';
import { NAV_GAP, useNavMetrics, useSidebarStore } from '@/stores/sidebarStore';
import { useAuthStore } from '@/stores/authStore';
import { resolveClusterIcon } from '@/lib/clusterIcons';
import { SidePane, ConfirmDialog, MorphChevron } from '@/components/common';
import { SelfAssigneePanel } from './SelfAssigneePanel';
import { UserFeedbackPanel, USER_FEEDBACK_TAB_TITLE, type UserFeedbackTab } from './UserFeedbackPanel';
import { FlyoutShell, FlyoutAction } from './NavFlyout';
import { ForgetSshAction } from './ForgetSshAction';
import { TOPBAR_ACCOUNT_SLOT_ID } from './AppTopBar';
import { cn } from '@/lib/utils';
import { useGuardedNavigate } from '@/hooks/useGuardedNavigate';
import { RailTooltip } from './RailTooltip';
import { ServiceRail } from './ServiceRail';

// 정적 네비게이션 정의(NAV_MAP / GROUPS / GroupId / DEFAULT_TITLE)는 navConfig 로 분리 —
// Settings 의 "화면 UI 설정" 탭(NavMenuManager / PageStyleManager)과 공유한다.
// 바탕 테마는 Manager 클래식(라이트)·다크·Navy Magenta 세 가지다(D-375).
const MENU_THEMES = [
  { id: 'manager', Icon: Sun },
  { id: 'dark', Icon: Moon },
  { id: 'navy-magenta', Icon: MoonStar },
] as const;
// 활성 아이콘 색·효과 — classic 은 배경+막대(버튼 안), 나머지는 레일 표시자(RailIndicator)가 위치를 맡는다.
const ACTIVE_CLASS: Record<NavStyle, string> = {
  classic: 'bg-primary/15 text-primary',
  spotlight: 'text-foreground nav-active-spotlight',
  notch: 'text-primary nav-active-notch',
};

// flyout 을 여는 아이콘에 마우스를 올렸을 때 클릭 없이 바로 열리게 하는 hover-intent 지연.
// OPEN 은 레일을 스쳐 지나가는 마우스에 flyout 이 깜빡이지 않도록, CLOSE 는 아이콘→flyout
// 이동 중 잠깐 hover 가 끊겨도 안 닫히도록 여유를 둔다(패널 쪽 onMouseEnter 가 다시 취소).
const HOVER_OPEN_DELAY = 150;
const HOVER_CLOSE_DELAY = 200;

// ── 호버 툴팁이 붙은 아이콘 버튼 — 레일에서 사용 ────────────────────────────
interface RailIconButtonProps {
  label: string;
  Icon: ComponentType<{ className?: string }>;
  active?: boolean;
  highlighted?: boolean;
  /** 클릭 시 호출. 클릭한 버튼의 화면상 위치(popover 앵커링)와 버튼 element(D-080 — flyout 이
   *  닫힐 때 포커스를 돌려줄 트리거)를 같이 넘긴다. 단순 액션(라우팅 등)은 무시해도 된다. */
  onClick: (rect?: DOMRect, el?: HTMLButtonElement | null) => void;
  /** flyout 이 열려있을 때는 툴팁을 숨김 (중복) */
  suppressTooltip?: boolean;
  /** D-059 — 클릭 시 flyout 이 열리는 아이콘(하위 경로 2개 이상)에 점 인디케이터를 붙여
   *  즉시 이동하는 아이콘과 시각적으로 구분한다. */
  hasFlyout?: boolean;
  /** 마우스를 올리면(hover-intent) 클릭 시 열리던 flyout 을 바로 연다. 지정하지 않으면
   *  기존처럼 클릭으로만 열린다(테마 토글 등 flyout 이 없는 단순 액션). */
  onHoverOpen?: (rect: DOMRect) => void;
  /** 위 hover-open 과 짝 — 마우스가 벗어나면 지연 후 닫는다(패널로 이동 중이면 flyout 쪽에서 취소). */
  onHoverClose?: () => void;
  /** 페이지로 이동하는 레일 메뉴 아이콘 — 활성 표시자가 따라가는 범위(`data-rail-item`)에 들어간다. */
  railItem?: boolean;
  /** 활성 표시 스타일(사용자 메뉴 ▸ 네비게이션 스타일). 기본 classic. */
  navStyle?: NavStyle;
  /** 상단바 오른쪽 끝에 그리는 버튼(도움말·사용자) — 상단바 아이콘 버튼 모양, 툴팁은 아래로. */
  topbar?: boolean;
}

function RailIconButton({ label, Icon, active, highlighted, onClick, suppressTooltip, hasFlyout, onHoverOpen, onHoverClose, railItem, navStyle = 'classic', topbar }: RailIconButtonProps) {
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  // top / left 는 viewport 기준 (position: fixed). 툴팁은 부모 overflow:auto 의 클리핑을
  // 회피하기 위해 document.body 에 portal 로 렌더한다.
  const [tooltipPos, setTooltipPos] = useState<{ top: number; left: number } | null>(null);

  const showTooltip = () => {
    const el = buttonRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setTooltipPos(topbar
      ? { top: rect.bottom + 6, left: rect.left + rect.width / 2 }
      : { top: rect.top + rect.height / 2, left: rect.right + 8 });
  };
  const hideTooltip = () => setTooltipPos(null);

  const handleClick = () => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (rect) onClick(rect, buttonRef.current);
  };

  const handleMouseEnter = () => {
    // flyout 이 있는 아이콘은 hover 시 flyout 자체가 열려 헤더에 라벨을 보여주므로,
    // 이름만 뜨는 툴팁을 따로 띄우면 두 개가 겹쳐 보인다 — flyout 이 없는 아이콘에만 띄운다.
    if (!hasFlyout) showTooltip();
    const rect = buttonRef.current?.getBoundingClientRect();
    if (rect) onHoverOpen?.(rect);
  };
  const handleMouseLeave = () => {
    hideTooltip();
    onHoverClose?.();
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-haspopup={hasFlyout ? 'menu' : undefined}
        aria-expanded={hasFlyout ? !!highlighted : undefined}
        aria-current={active ? 'page' : undefined}
        data-rail-item={railItem ? '' : undefined}
        onClick={handleClick}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onFocus={showTooltip}
        onBlur={hideTooltip}
        className={topbar ? cn(
          'flex items-center justify-center w-8 h-8 rounded-lg border border-border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          highlighted ? 'bg-secondary text-foreground' : 'bg-card text-muted-foreground hover:bg-secondary hover:text-foreground dark:bg-transparent dark:hover:bg-secondary',
        ) : `relative flex items-center justify-center w-10 h-10 rounded-xl transition-colors ${
          active
            ? ACTIVE_CLASS[navStyle]
            : highlighted
              ? 'bg-secondary text-foreground'
              : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground'
        }`}
      >
        {active && navStyle === 'classic' && (
          <span aria-hidden className="absolute left-0 top-1.5 -translate-x-[3px] w-1 h-7 bg-primary rounded-r" />
        )}
        <Icon className={topbar ? 'w-4 h-4' : 'w-5 h-5'} />
        {hasFlyout && !topbar && (
          <span aria-hidden className="absolute bottom-1 right-1 w-1.5 h-1.5 rounded-full bg-current opacity-50" />
        )}
      </button>
      {tooltipPos && !suppressTooltip && createPortal(
        <span
          role="tooltip"
          style={{ top: tooltipPos.top, left: tooltipPos.left, transform: topbar ? 'translateX(-50%)' : 'translateY(-50%)' }}
          className="fixed px-2 py-1 text-sm font-medium whitespace-nowrap bg-foreground text-background rounded shadow-lg pointer-events-none z-[60]"
        >
          {label}
        </span>,
        document.body,
      )}
    </>
  );
}

// ── Main ────────────────────────────────────────────────────────────────────

export function Sidebar() {
  const { t } = useTranslation();
  // 상단바 오른쪽 끝 자리 — 같은 커밋에서 그려지므로 effect 시점엔 이미 DOM 에 있다.
  const [accountSlot, setAccountSlot] = useState<HTMLElement | null>(null);
  useEffect(() => { setAccountSlot(document.getElementById(TOPBAR_ACCOUNT_SLOT_ID)); }, []);
  // R-6 — 서버 home_prefs.locale → 화면(로그인 셸에서 한 번).
  useLocaleSync();
  const { theme, setTheme } = useThemeStore();
  const location = useLocation();
  const navigate = useNavigate();
  const { data: settings } = useUiSettings();

  const currentUser = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.clear);
  const isAdmin = currentUser?.role === 'admin';
  // 레일 펼침(사용자 브라우저에 기억) — 접힘: 클러스터 아이콘 + hover 이름 / 펼침: 아이콘 + 클러스터명.
  const railExpanded = useSidebarStore((st) => st.railExpanded);
  const toggleRail = useSidebarStore((st) => st.toggleRail);
  const { width: navWidth } = useNavMetrics();

  // 레일 활성 표시 — classic(예전) / spotlight(기본) / notch. 마우스 연속 따라가기는 RailIndicator 참고.
  const { navStyle } = useNavStyleStore();
  const railRef = useRef<HTMLElement | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const railIndicator = useRailIndicator({
    railRef,
    navRef,
    navStyle,
    activeKey: location.pathname,
    layoutKey: railExpanded ? 'expanded' : 'collapsed',
  });


  // 홈 버튼 — 항상 홈으로 이동만 한다. 예전엔 이미 홈에 있을 때 work/platform 모드를
  // 토글하는 이중 동작이었지만(D-055), 모드 개념 자체가 폐지되며 순수 홈 이동 버튼이 됐다.
  const { go: guardedGo } = useGuardedNavigate();
  const handleHomeClick = () => guardedGo('/');

  // 홈 버튼 아이콘 — Settings(화면 UI 설정 → 홈 아이콘)에서 커스텀 가능, 미설정 시 기본 Home.
  // 과거 work/platform 모드별로 아이콘이 갈리던 것을 모드 폐지와 함께 단일화했다.
  const renderHomeButtonIcon = () => {
    const resolved = resolveClusterIcon(settings?.homeIcons?.work);
    if (resolved?.kind === 'lucide') {
      const IconC = resolved.Component;
      return <IconC className="w-5 h-5" />;
    }
    if (resolved?.kind === 'image') {
      return <img src={resolved.value} alt="" className="w-6 h-6 object-contain rounded" />;
    }
    if (resolved?.kind === 'text') {
      return <span className="text-base leading-none">{resolved.value}</span>;
    }
    return <Home className="w-5 h-5" />;
  };

  // D-077 — 레일 하단 개인 존을 사용자 메뉴(아바타) flyout 하나로 접었다: 내 정보 변경
  // (SidePane — 비밀번호 변경 포함) / 테마(라이트·다크) / 로그아웃(확인). 예전엔 테마·사용자·VOC·로그아웃이
  // 무라벨 아이콘 4개로 나란히 있어 로그아웃 오클릭이 잦았다.
  const [userFlyoutAnchor, setUserFlyoutAnchor] = useState<DOMRect | null>(null);
  const [selfPaneOpen, setSelfPaneOpen] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  // "도움말·지원" flyout — 화면 검색(⌘K) / VOC / 릴리즈 노트 / 버그 픽스 로그(admin).
  // 개발팀 내부 산출물(버그 픽스 로그)이 제품 셸에 상시 노출되던 것을 admin 전용으로 격리.
  const [helpFlyoutAnchor, setHelpFlyoutAnchor] = useState<DOMRect | null>(null);
  // 사용자 VOC 게시판 / 릴리즈 노트 / 버그 픽스 로그 — 우측 SidePane 하나 + 탭.
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackTab, setFeedbackTab] = useState<UserFeedbackTab>('voc');
  // D-080 — flyout 을 클릭/키보드로 열었는지(첫 항목 포커스 + 닫힐 때 트리거 복귀) hover 로
  // 열었는지(포커스 불간섭). 열 때마다 갱신하고 모든 FlyoutShell 에 같이 넘긴다.
  const [flyoutFocus, setFlyoutFocus] = useState<{ autoFocus: boolean; trigger: HTMLElement | null }>({ autoFocus: false, trigger: null });
  const openByClick = (el?: HTMLElement | null) => setFlyoutFocus({ autoFocus: true, trigger: el ?? null });

  // 마우스를 flyout 이 있는 아이콘에 올리면(hover-intent) 클릭 없이도 열리고, 벗어나면
  // 지연 후 닫힌다. 아이콘→패널로 이동하는 짧은 순간 hover 가 끊겨도 패널 쪽
  // onMouseEnter(cancelScheduledClose) 가 예약된 닫기를 취소해준다.
  const openTimerRef = useRef<number | undefined>(undefined);
  const closeTimerRef = useRef<number | undefined>(undefined);
  const clearHoverTimers = () => {
    if (openTimerRef.current !== undefined) { window.clearTimeout(openTimerRef.current); openTimerRef.current = undefined; }
    if (closeTimerRef.current !== undefined) { window.clearTimeout(closeTimerRef.current); closeTimerRef.current = undefined; }
  };
  // 여러 flyout 이 동시에 열리지 않도록, 새로 열기 전에 나머지를 전부 닫는다.
  const closeAllFlyouts = () => {
    setUserFlyoutAnchor(null);
    setHelpFlyoutAnchor(null);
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

  // 경로 변경되면 flyout 자동 닫기
  useEffect(() => {
    setUserFlyoutAnchor(null);
    setHelpFlyoutAnchor(null);
    setSelfPaneOpen(false);
    setFeedbackOpen(false);
  }, [location.pathname]);

  // ESC 로 flyout / edit mode 닫기
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setUserFlyoutAnchor(null);
        setHelpFlyoutAnchor(null);
            setSelfPaneOpen(false);
        setFeedbackOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /** flyout 이 닫힐 때(라우팅/액션) 호출 — 포커스 복귀는 FlyoutShell 이 트리거로 알아서 한다. */
  const focusProps = { autoFocus: flyoutFocus.autoFocus, returnFocusTo: flyoutFocus.trigger };

  return (
    <>
      {/* 메인 레일 — 떠 있는 바(라이트는 회색 바탕 위 흰 면, D-309). 화면 왼쪽·위·아래에서 NAV_GAP 만큼 떨어지고
          그림자(--rail-shadow)로 입체감을 준다. 위치 숫자는 본문 여백(NAV_OFFSET)과 맞물려 인라인으로 둔다. */}
      <aside
        style={{ width: navWidth, top: NAV_GAP, left: NAV_GAP, bottom: NAV_GAP }}
        ref={railRef}
        className={`fixed bg-background text-foreground border rounded-xl shadow-rail overflow-hidden flex flex-col z-40 ${
          // 글로우 노치는 오른쪽 테두리를 빛나는 선(RailIndicator)이 대신한다.
          navStyle === 'notch' ? 'border-border border-r-transparent' : 'border-border'
        }`}
      >
        <RailIndicator navStyle={navStyle} width={navWidth} />
        {/* 로고 — 클릭 시 홈(DevOps 랜딩)으로 이동만 한다(D-055 — 예전엔 모드 토글도 겸했다). 펼친 레일은 아이콘을 키우고 옆에 「DEVOPS / MANAGER」 두 줄. */}
        <div className={cn('flex items-center py-3 border-b border-border flex-shrink-0', railExpanded ? 'px-2' : 'justify-center')}>
          <RailTooltip label={t('shell.homeButton')} disabled={railExpanded}>
            <button
              type="button"
              onClick={handleHomeClick}
              aria-label={t('shell.homeButton')}
              className={cn('flex items-center gap-2.5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                railExpanded && 'w-full px-0.5 hover:bg-secondary')}
            >
              <span className={cn('home-clay flex-none rounded-home flex items-center justify-center',
                railExpanded ? 'h-11 w-11' : 'h-9 w-9')}>
                {renderHomeButtonIcon()}
              </span>
              {railExpanded && (
                <span className="flex min-w-0 flex-col text-left text-sm font-semibold leading-tight text-foreground" aria-hidden="true">
                  <span className="truncate">DEVOPS</span><span className="truncate">MANAGER</span>
                </span>
              )}
            </button>
          </RailTooltip>
        </div>

        {/* 서비스 레일. 등록 클러스터는 2026-12-17 레일에서 K8S MANAGER 상단바 셀렉트(ManagerClusterSelect)로 옮겼다. */}
        <nav
          ref={navRef}
          className="flex-1 py-2 overflow-y-auto"
          aria-label={t('shell.mainNav')}
          onPointerMove={railIndicator.onPointerMove}
          onPointerLeave={railIndicator.onPointerLeave}
          onFocus={railIndicator.onFocus}
          onBlur={railIndicator.onBlur}
        >
          <ServiceRail expanded={railExpanded} />
        </nav>

        <div className={cn('flex flex-shrink-0 border-t border-border py-1.5', railExpanded ? 'justify-end px-2' : 'justify-center')}>
          <RailTooltip label={railExpanded ? t('shell.rail.collapse') : t('shell.rail.expand')}>
            <button
              type="button"
              onClick={toggleRail}
              aria-expanded={railExpanded}
              aria-label={railExpanded ? t('shell.rail.collapse') : t('shell.rail.expand')}
              className="flex h-8 w-8 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <MorphChevron kind="chevrons" on={railExpanded} className="h-4 w-4" />
            </button>
          </RailTooltip>
        </div>
      </aside>

      {/* 도움말·사용자 메뉴 — 상단바 오른쪽 끝 자리(AppTopBar 의 slot)에 그린다. 상단바가 없는 화면이면 그리지 않는다. */}
      {accountSlot && createPortal(
        <>
          {currentUser && (
            <RailIconButton
              topbar
              label={t('shell.help.title')}
              Icon={HelpCircle}
              highlighted={!!helpFlyoutAnchor}
              suppressTooltip={!!helpFlyoutAnchor}
              hasFlyout
              onHoverOpen={(rect) => scheduleFlyoutOpen(() => setHelpFlyoutAnchor(rect))}
              onHoverClose={() => scheduleFlyoutClose(() => setHelpFlyoutAnchor(null))}
              onClick={(rect, el) => {
                clearHoverTimers();
                const wasOpen = !!helpFlyoutAnchor;
                closeAllFlyouts();
                openByClick(el);
                if (!wasOpen) setHelpFlyoutAnchor(rect ?? null);
              }}
            />
          )}
          {currentUser && (
            <RailIconButton
              topbar
              label={`${currentUser.displayName || currentUser.username} · ${currentUser.role}`}
              Icon={User}
              highlighted={!!userFlyoutAnchor}
              suppressTooltip={!!userFlyoutAnchor}
              hasFlyout
              onHoverOpen={(rect) => scheduleFlyoutOpen(() => setUserFlyoutAnchor(rect))}
              onHoverClose={() => scheduleFlyoutClose(() => setUserFlyoutAnchor(null))}
              onClick={(rect, el) => {
                clearHoverTimers();
                const wasOpen = !!userFlyoutAnchor;
                closeAllFlyouts();
                openByClick(el);
                if (!wasOpen) setUserFlyoutAnchor(rect ?? null);
              }}
            />
          )}
        </>,
        accountSlot,
      )}

      {/* 도움말·지원 flyout — 화면 검색(⌘K) / VOC / 릴리즈 노트 / 버그 픽스 로그(admin). */}
      {helpFlyoutAnchor && currentUser && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setHelpFlyoutAnchor(null)} aria-hidden />
          <FlyoutShell
            title={t('shell.help.title')}
            anchorRect={helpFlyoutAnchor}
            placement="bottom"
            {...focusProps}
            onClose={() => setHelpFlyoutAnchor(null)}
            onMouseEnter={cancelScheduledClose}
            onMouseLeave={() => scheduleFlyoutClose(() => setHelpFlyoutAnchor(null))}
          >
            <div className="space-y-1 pb-2">
              <FlyoutAction
                label={t('shell.help.voc')}
                Icon={MessageSquare}
                onSelect={() => { setHelpFlyoutAnchor(null); setFeedbackTab('voc'); setFeedbackOpen(true); }}
              />
              <FlyoutAction
                label={t('shell.help.releaseNotes')}
                Icon={ScrollText}
                onSelect={() => { setHelpFlyoutAnchor(null); setFeedbackTab('release-notes'); setFeedbackOpen(true); }}
              />
              {isAdmin && (
                <FlyoutAction
                  label={t('shell.help.bugFixLog')}
                  Icon={Bug}
                  title={t('shell.help.bugFixLogHint')}
                  onSelect={() => { setHelpFlyoutAnchor(null); setFeedbackTab('bug-fix-log'); setFeedbackOpen(true); }}
                />
              )}
            </div>
          </FlyoutShell>
        </>
      )}

      {/* 사용자 메뉴 flyout — 내 정보 변경 / 테마(라이트·다크) / 로그아웃(확인). */}
      {userFlyoutAnchor && currentUser && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setUserFlyoutAnchor(null)} aria-hidden />
          <FlyoutShell
            title={`${currentUser.displayName || currentUser.username} · ${currentUser.role}`}
            anchorRect={userFlyoutAnchor}
            placement="bottom"
            {...focusProps}
            onClose={() => setUserFlyoutAnchor(null)}
            onMouseEnter={cancelScheduledClose}
            onMouseLeave={() => scheduleFlyoutClose(() => setUserFlyoutAnchor(null))}
          >
            <div className="space-y-1 pb-2">
              <FlyoutAction
                label={t('shell.user.profile')}
                Icon={UserCog}
                onSelect={() => { setUserFlyoutAnchor(null); setSelfPaneOpen(true); }}
              />
              <div className="mx-2 my-1 border-t border-border" />
              <p className="px-2.5 pt-1.5 pb-0.5 text-xs font-medium text-muted-foreground flex items-center gap-1">
                <Palette className="w-3 h-3" aria-hidden="true" /> {t('shell.user.theme')}
              </p>
              {MENU_THEMES.map(({ id, Icon }) => (
                <FlyoutAction key={id} label={t(`shell.theme.${id}`)} Icon={Icon} checked={theme === id} onSelect={() => setTheme(id)} />
              ))}
              <div className="mx-2 my-1 border-t border-border" />
              {/* 설정 — 관리자만(라우트도 RequireAdmin). 2026-12-14 레일의 설정 아이콘을 여기로 옮겼다. */}
              {isAdmin && (
                <FlyoutAction
                  label={t('shell.user.settings')}
                  Icon={Settings}
                  onSelect={() => { setUserFlyoutAnchor(null); navigate('/settings'); }}
                />
              )}
              <ForgetSshAction onDone={() => setUserFlyoutAnchor(null)} />
              <FlyoutAction
                label={t('shell.user.logout')}
                Icon={LogOut}
                tone="danger"
                onSelect={() => { setUserFlyoutAnchor(null); setLogoutConfirmOpen(true); }}
              />
            </div>
          </FlyoutShell>
        </>
      )}

      {/* 로그아웃 확인 — 1클릭 즉시 로그아웃이던 것을 확인 다이얼로그로(작성 중인 폼 보호). */}
      <ConfirmDialog
        open={logoutConfirmOpen}
        title={t('shell.logout.title')}
        description={t('shell.logout.description')}
        confirmLabel={t('shell.logout.confirm')}
        danger
        onConfirm={() => { setLogoutConfirmOpen(false); logout(); }}
        onCancel={() => setLogoutConfirmOpen(false)}
      />

      {/* 내 정보 변경(비밀번호 변경 포함) — 우측 슬라이드 SidePane. 다른 상세 편집 패널(WbsFlowPage 등)과 동일한 패턴. */}
      {currentUser && (
        <SidePane
          open={selfPaneOpen}
          onClose={() => setSelfPaneOpen(false)}
          title={currentUser.displayName || currentUser.username}
          width="380px"
          bodyClassName="p-0"
        >
          <SelfAssigneePanel onChangePassword={() => setSelfPaneOpen(false)} />
        </SidePane>
      )}

      {/* 사용자 VOC 게시판 / 릴리즈 노트 / 버그 픽스 로그 — 우측 슬라이드 SidePane 하나에
          탭 3개로 통합. 제목은 활성 탭을 따라간다. */}
      <SidePane
        open={feedbackOpen}
        onClose={() => setFeedbackOpen(false)}
        title={USER_FEEDBACK_TAB_TITLE[feedbackTab]}
        width="640px"
        bodyClassName="p-0"
        resizable
        widthStorageKey="k8s:userFeedbackPanelWidth"
        minWidth={420}
        maxWidth={1100}
      >
        <UserFeedbackPanel open={feedbackOpen} activeTab={feedbackTab} onTabChange={setFeedbackTab} showBugFixLog={isAdmin} />
      </SidePane>

    </>
  );
}
