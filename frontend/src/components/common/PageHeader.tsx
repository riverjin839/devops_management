import { type ComponentType, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useK8sHub } from '@/lib/k8sHub';
import { useTopbarPageSlot } from '@/hooks/useTopbarPageSlot';
import { InfoHint } from './InfoHint';
import { ManualLink } from './ManualLink';

interface PageHeaderProps {
  /** 페이지 제목 — 화면당 `<h1>` 은 이것 하나뿐이어야 한다. */
  title: ReactNode;
  /** 화면 설명 — 제목에 마우스를 올리면 보인다(§12.12.1). 늘 보여야 하는 값은 `description`. */
  hint?: string;
  /** 늘 보이는 한 줄 값(건수·기간 등, 선택). 설명 문장은 `hint` 로 준다. */
  description?: ReactNode;
  /** h1 앞 lucide 아이콘(선택). 색은 `text-muted-foreground` 고정 — 아이콘 타일(배경 박스) 금지. */
  icon?: ComponentType<{ className?: string }>;
  /** 뒤로가기 텍스트 링크 1종. pill/버튼 모양 뒤로가기는 쓰지 않는다. */
  back?: { to: string; label: string };
  /** 제목 앞 위치 경로(선택) — 위계가 있는 화면(문서 작성)에서 「문서 관리 › 운영 › K8S › 제목」처럼 쓴다. `back` 대신 쓴다. */
  crumbs?: { to: string; label: string }[];
  /** 제목 옆 배지·상태 등(선택). */
  titleExtra?: ReactNode;
  /** 우측 액션 영역(선택). */
  actions?: ReactNode;
  /** 영역 하위 화면 탭(선택) — 상단바에서는 제목 옆, 좁은 화면에서는 머리 아래 줄. */
  tabs?: ReactNode;
  className?: string;
  /** 사용 매뉴얼 키(`manual/manuals.ts`) — 우측에 「사용법」 링크(새 탭)를 그린다. 화면 안 설명 문장 대신 쓴다. */
  manual?: string;
  /** 제목 heading 레벨 — 기본 1. 다른 페이지 안에 임베드돼 바깥에 이미 `<h1>` 이 있을 때만 2 로 낮춘다
   *  (예: 홈 배치잡 탭의 `BatchJobsPage`, §12.12-1 — 화면당 h1 1개). 시각 크기는 같다.
   *  Manager 클러스터 화면 안(`useK8sHub()`)에서는 지정하지 않으면 2 —
   *  클러스터 화면 제목이 h1 이다. 허브 안에서는 제목·부제·`titleExtra`·`back` 을 그리지 않고(탭이 제목),
   *  `actions`·`manual` 은 허브 탭 행 오른쪽(`K8sHubEmbed.toolbarSlot`)으로 포털한다. */
  level?: 1 | 2;
}

/**
 * 페이지 헤더 표준 (DESIGN_SYSTEM.md §12.12-1, D-117).
 * 이전엔 페이지마다 `w-10 h-10 rounded-2xl bg-primary/10` 아이콘 타일 + `text-xl font-semibold` + 회색 부제,
 * 또는 pill 모양 뒤로가기 + `text-lg font-semibold` 를 손으로 그려 h1 이 22가지 class 로 흩어져 있었다.
 * 제목 크기·굵기·아이콘 톤·뒤로가기 모양을 여기 한 곳에 고정한다.
 */
export function PageHeader({ title, hint, description, icon: Icon, back, crumbs, titleExtra, actions, tabs, className, level, manual }: PageHeaderProps) {
  const hub = useK8sHub();
  const topbar = useTopbarPageSlot();
  const Heading = (level ?? (hub ? 2 : 1)) === 2 ? 'h2' : 'h1';
  // K8s 클러스터 허브 안 — 탭이 곧 제목이라 제목·부제·titleExtra(대개 클러스터 이름 반복)를 그리지 않는다(2026-12-04).
  // 제목은 화면 읽기용으로만 남기고, 동작 버튼·사용법 링크는 탭 행 오른쪽 자리(`toolbarSlot`)로 옮긴다.
  if (hub) {
    const tools = (actions || manual) ? (
      <div className="flex items-center gap-2 flex-wrap">
        {actions}
        {manual && <ManualLink topic={manual} />}
      </div>
    ) : null;
    return (
      <>
        <Heading className="sr-only">{title}</Heading>
        {tools && (hub.toolbarSlot ? createPortal(tools, hub.toolbarSlot) : <div className={cn('flex justify-end', className)}>{tools}</div>)}
      </>
    );
  }
  const toTopbar = !hub && !crumbs?.length && (level ?? 1) === 1 ? topbar : null;
  const header = (
    <header className={cn('flex justify-between gap-x-4 gap-y-2', toTopbar ? 'min-w-0 flex-1 items-center pr-3' : 'items-start flex-wrap', !toTopbar && className)}>
      <div className={cn('flex gap-3 min-w-0 flex-1', toTopbar || crumbs?.length || !description ? 'items-center' : 'items-start')}>
        {back && !hub && (
          <Link
            to={back.to}
            className={cn('inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground shrink-0 whitespace-nowrap', description && !toTopbar && 'mt-1')}
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            {back.label}
          </Link>
        )}
        {crumbs && crumbs.length > 0 && (
          <nav aria-label="위치" className="flex min-w-0 shrink items-center gap-1 text-sm text-muted-foreground">
            {crumbs.map((c, i) => (
              <span key={c.to + i} className="flex min-w-0 items-center gap-1">
                <Link to={c.to} title={c.label} className="max-w-48 truncate rounded hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary">
                  {c.label}
                </Link>
                <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              </span>
            ))}
          </nav>
        )}
        <div className="min-w-0">
          <div className={cn('flex items-center gap-2 min-w-0', !toTopbar && 'flex-wrap')}>
            {Icon && <Icon className="w-5 h-5 text-muted-foreground shrink-0" aria-hidden="true" />}
            <Heading className={cn('font-semibold leading-tight min-w-0', toTopbar ? 'truncate text-base' : 'text-xl')}>{title}</Heading>
            {hint && <InfoHint text={hint} side="bottom" align="start" />}
            {titleExtra}
          </div>
          {description && !toTopbar && <div className="text-sm text-muted-foreground mt-0.5">{description}</div>}
        </div>
        {toTopbar && tabs && <div className="shrink-0">{tabs}</div>}
      </div>
      {(actions || manual) && (
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {actions}
          {manual && <ManualLink topic={manual} />}
        </div>
      )}
    </header>
  );
  if (toTopbar) {
    return (
      <>
        {createPortal(header, toTopbar)}
        {description && <div className="text-sm text-muted-foreground">{description}</div>}
      </>
    );
  }
  return tabs ? <>{header}{tabs}</> : header;
}
