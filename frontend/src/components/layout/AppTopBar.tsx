import { Link, useLocation } from 'react-router-dom';
import { Bot } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { TOPBAR_PAGE_SLOT_ID } from '@/lib/topbar';
import { FetchLine } from './FetchLine';
import { ManualLink } from '@/components/common/ManualLink';
import { WorkAlarmBell } from './WorkAlarmBell';
import { BuildClusterSelect } from '@/components/cluster-build/BuildClusterSelect';
import { ManagerClusterSelect } from '@/components/manager/ManagerClusterSelect';

/**
 * 전역 상단바 — 오른쪽 끝 **사용법(현재 화면 매뉴얼) · 어시스턴트 · 알람 벨 · 도움말/계정** 만 둔다.
 *
 * 2026-12-14 사용자 결정(통합 문서 계획 `docs/02-design/unified-docs/` 1단계): 상단바 앱 기능
 * (설치 업무 앱 버튼·즐겨찾기 flyout·「+」 앱 추가·좁은 화면 「메뉴」)을 모두 지우고,
 * 우측 `Bot` 아이콘(DEVOPS AI ASSISTANT)을 메인 UI 의 첫 진입점으로 삼는다.
 * - 업무·지식 화면 진입로 → 어시스턴트 사이드바 「업무」·「문서」 묶음(`components/assistant/AssistantSidebar.tsx`).
 * - 즐겨찾기 목록 → ⌘K 화면 검색 맨 위 「즐겨찾기」 섹션(`CommandPalette.tsx`). 별표 추가/해제는 사이드바 flyout 그대로.
 * - `home_prefs.installedApps` 의 업무 도메인 항목은 데이터만 남고 그려지지 않는다.
 *
 * 왼쪽 — K8S 운영·점검·구축 화면(`/manager`·`/inspect`·`/build` 아래)에서만 클러스터 셀렉트(`ManagerClusterSelect`, 2026-12-17). 클러스터 화면이면
 * 그 옆에 상태 아이콘·문제 배지·「운영 | 점검 | 구축」 전환이 붙는다(`ManagerClusterPage` 가 포털로 넣는다, D-333).
 * 그 밖의 화면은 화면 머리(제목·하위 탭·동작 버튼)가 `PageHeader` 에서 이 줄로 들어온다(`lib/topbar.ts`).
 * 홈(`/`)은 비워 두고 밑줄을 뺀다(2026-12-20). 그 밖의 화면은 `topbar-page` — 라이트에서 남색 바(D-377).
 */
/** Sidebar 가 도움말·사용자 버튼을 portal 로 넣는 자리. */
export const TOPBAR_ACCOUNT_SLOT_ID = 'topbar-account-slot';
/** ManagerClusterPage 가 클러스터 상태·「운영 | 점검 | 구축」 전환을 portal 로 넣는 자리. */
export const TOPBAR_CLUSTER_SLOT_ID = 'topbar-cluster-slot';

export function AppTopBar() {
  const location = useLocation();
  const { t } = useTranslation();
  const onAssistant = location.pathname.startsWith('/assistant');
  const onBuild = /^\/build(\/|$)/.test(location.pathname);
  const onK8s = onBuild || /^\/(manager|inspect)(\/|$)/.test(location.pathname);
  const onHome = location.pathname === '/';

  return (
    <header className={cn(
      'sticky top-0 z-30 flex-none h-[var(--topbar-h)] flex items-center gap-3 pl-3 lg:pl-4 pr-3 lg:pr-4 border-b bg-topbar',
      // 홈은 히어로가 상단바 바로 아래에서 시작해 밑줄 없이 이어 보이게 한다(목업 「main 기준 + 히어로」).
      onHome ? 'border-transparent' : 'topbar-page border-border',
    )}>
      <FetchLine />
      {onK8s && (
        <div className="flex min-w-0 items-center gap-2">
          {onBuild ? <BuildClusterSelect /> : <ManagerClusterSelect />}
          <div id={TOPBAR_CLUSTER_SLOT_ID} className="flex shrink-0 items-center gap-2" />
        </div>
      )}
      {!onK8s && !onHome && <div id={TOPBAR_PAGE_SLOT_ID} className="flex min-w-0 flex-1 items-center" />}
      <div className="ml-auto flex items-center gap-1.5 flex-shrink-0">
        <ManualLink />
        {/* DEVOPS AI ASSISTANT — 메인 UI 첫 진입점(Ctrl/⌘+J). 화면 검색은 Ctrl/⌘+K 단축키로 남는다. */}
        <Tooltip>
          <TooltipTrigger
            render={<Link to="/assistant" />}
            aria-label={t('shell.topbar.assistant')}
            aria-keyshortcuts="Control+J Meta+J"
            aria-current={onAssistant ? 'page' : undefined}
            className={cn(
              'flex items-center justify-center w-8 h-8 rounded-lg border border-border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              onAssistant
                ? 'bg-primary/10 text-primary'
                : 'bg-card text-muted-foreground hover:bg-secondary hover:text-foreground dark:bg-transparent dark:hover:bg-secondary',
            )}
          >
            <Bot className="w-4 h-4" />
          </TooltipTrigger>
          <TooltipContent side="bottom">{t('shell.topbar.assistant')}</TooltipContent>
        </Tooltip>
        <div className="flex items-center rounded-lg border border-border bg-card overflow-hidden">
          <WorkAlarmBell />
        </div>
        {/* 도움말·사용자 메뉴 — 버튼과 flyout 은 Sidebar 가 그린다(상태·대화상자를 그쪽이 들고 있어서). */}
        <div id={TOPBAR_ACCOUNT_SLOT_ID} className="flex items-center gap-1.5" />
      </div>
    </header>
  );
}
