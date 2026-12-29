// DevOps 홈(`/`) — 로그인 첫 화면. 히어로(제목 + 화면 검색 칸) 아래 서비스 바로가기 7개(위 K8S 운영·점검·구축, 아래 CICD·NEXUS·KEYCLOAK·DOCUMENT —
// 정의는 메인 레일과 함께 쓰는 `devopsServices.ts`) + 내 링크 카드(`home/HomeLinks`) + 그 아래 롤링 공지 한 줄, 화면 높이 가운데. 클러스터 상태 화면은 `/manager`(K8S MANAGER)로 내려갔다(2026-12-17 사용자 결정 — 목업
// 「DEVOPS MANAGER 랜딩」). NEXUS 카드는 공통 서비스에 등록된 Nexus 웹 주소가 있으면 새 탭으로 연다(없으면 공통 서비스 화면). 바로가기 격자는 카드 그리드 금지(§12.12.4)의 예외로 DESIGN.md D-259 에 적었다.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, Megaphone, Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { LANDING_CARD, LANDING_GLOW_BG } from '@/lib/landing';
import { PageShell } from '@/components/common/PageShell';
import { useNotices } from '@/hooks/useNotices';
import { HomeLinks } from '@/components/home/HomeLinks';
import { DEVOPS_SERVICES, type DevopsService } from '@/components/layout/devopsServices';
import { useCommonServiceInstances } from '@/hooks/useCommonServices';
import { useCommandPaletteStore } from '@/stores/commandPaletteStore';

const ROLL_MS = 4000;
const mmdd = (iso: string) => iso.slice(5, 10);

function NoticeTicker() {
  const { data } = useNotices({ limit: 10 });
  const items = data ?? [];
  const [idx, setIdx] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused || items.length < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = window.setInterval(() => setIdx((i) => (i + 1) % items.length), ROLL_MS);
    return () => window.clearInterval(t);
  }, [paused, items.length]);

  if (items.length === 0) return null;
  const n = items[idx % items.length];
  return (
    <div role="region" aria-label="공지사항"
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}
      className="flex h-10 w-full items-center gap-3 rounded-xl border border-border bg-card/80 pl-3 pr-1.5 text-left text-sm sm:h-12 sm:pl-4 sm:text-base">
      <span className="inline-flex shrink-0 items-center gap-1 rounded border border-primary/40 px-1.5 py-px text-xs font-medium text-foreground sm:text-sm">
        <Megaphone className="h-3 w-3 sm:h-3.5 sm:w-3.5" aria-hidden="true" />{n.kind}
      </span>
      <div className="h-10 min-w-0 flex-1 overflow-hidden sm:h-12">
        <Link key={n.id} to="/notices" title={n.title}
          className="notice-roll-in flex h-10 items-center gap-3 rounded text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-12">
          <span className="min-w-0 flex-1 truncate">{n.title}</span>
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground sm:text-sm">{mmdd(n.createdAt)}</span>
        </Link>
      </div>
      <Link to="/notices" className="shrink-0 rounded-xl px-2.5 py-1 text-xs text-primary hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm">
        전체
      </Link>
    </div>
  );
}

const IN_CLUSTER_HOST = /^https?:\/\/[^/:]+\.svc(\.cluster\.local)?(?=[:/]|$)/i;

const CARD_CLASS = cn(
  LANDING_CARD,
  'flex h-full min-h-[138px] flex-col items-start gap-[3px] rounded-launcher p-3.5 pb-5 text-left sm:min-h-[184px] sm:gap-1 sm:p-5 sm:pb-6',
);

/** `webService` 가 있으면 등록된 인스턴스 중 웹 주소(http/https)가 있는 첫 인스턴스를 새 탭으로 연다 — 없으면 PEP 화면(`to`).
 *  클러스터 내부 주소(`*.svc`)는 백엔드만 닿고 브라우저는 못 여므로 건너뛴다. */
function ServiceCard({ svc }: { svc: DevopsService }) {
  const { title, desc, Icon, tone, Badge, badgeLabel } = svc;
  const { data: instances } = useCommonServiceInstances(svc.webService ?? '');
  const web = instances?.find((i) => /^https?:\/\//i.test(i.endpointUrl ?? '') && !IN_CLUSTER_HOST.test(i.endpointUrl ?? ''));
  const body = (
    <>
      <span className="relative mb-[9px] grid h-[58px] w-[52px] items-center justify-items-start sm:mb-3 sm:h-[76px] sm:w-[68px]">
        <Icon className="-ml-1.5 h-[46px] w-[46px] text-foreground sm:-ml-2 sm:h-[60px] sm:w-[60px]" strokeWidth={1.6} aria-hidden="true" />
        {/* 배지 밑에 card 바탕을 깔아 대표 아이콘 선이 비쳐 보이지 않게 한다 — 색은 그 위 반투명 층 */}
        <span title={badgeLabel} className="absolute bottom-1 right-3.5 h-6 w-6 rounded-full bg-card ring-2 ring-card/85 sm:right-[18px] sm:h-8 sm:w-8">
          <span className={cn('grid h-full w-full place-items-center rounded-full text-background', tone)}>
            <Badge className="h-3 w-3 sm:h-4 sm:w-4" strokeWidth={2.6} aria-hidden="true" />
          </span>
        </span>
      </span>
      <span className="flex items-center gap-1 text-sm font-semibold tracking-[0.01em] text-foreground sm:text-lg">
        {title}
        {web && <ExternalLink className="h-3 w-3 text-muted-foreground sm:h-4 sm:w-4" aria-hidden="true" />}
      </span>
      <span className="text-xs text-muted-foreground sm:text-sm">{desc}</span>
    </>
  );
  if (web?.endpointUrl) {
    return (
      <a href={web.endpointUrl} target="_blank" rel="noopener noreferrer" title={`${web.name} 웹 화면 — 새 탭 (${web.endpointUrl})`}
        aria-label={`${title} — 새 탭에서 열기`} className={CARD_CLASS}>
        {body}
      </a>
    );
  }
  return <Link to={svc.to} className={CARD_CLASS}>{body}</Link>;
}

// 목업 「main 기준 + 히어로」(2026-12-20) — 히어로 = 제목 · 키워드 한 줄 · 화면 검색 칸(Ctrl/⌘+K 팔레트를 연다).
// 목업 「DevOps 홈 (main 현재 · 편집용)」 값: 카드 묶음과 공지 줄 736px(D-310 — sm 미만은 옛 크기) · 카드 흰 50% ·
// 그림자 절반 · 대표 아이콘 60px(사이드바처럼 선 아이콘) + 오른쪽 아래에 걸친 기능 배지 32px · 뒤 색 번짐(방사형 3개, `lib/landing.ts`).
export function DevopsHomePage() {
  const openPalette = useCommandPaletteStore((s) => s.setOpen);
  return (
    <PageShell density="hub" className="app-min-h-screen mx-auto flex flex-col items-center justify-center">
      <section aria-labelledby="home-title" className="mb-6 flex w-full max-w-[46rem] flex-col items-center gap-2.5 px-6 text-center sm:px-0">
        <h1 id="home-title" className="text-2xl font-semibold tracking-tight text-foreground sm:text-6xl"><span className="home-flow-text">DEVOPS MANAGER</span></h1>
        <p className="text-sm text-muted-foreground sm:text-xl">운영 · 점검 · 구축 · 배포 · 저장소 · 인증 · 문서</p>
        <button type="button" onClick={() => openPalette(true)}
          aria-keyshortcuts="Control+K Meta+K" title="클러스터·서비스·문서를 이름으로 찾아 바로 이동"
          className="mt-2.5 flex h-11 w-full items-center gap-2.5 rounded-xl border border-border bg-card/85 pl-3.5 pr-2 text-left text-sm text-muted-foreground shadow-[0_6px_16px_-10px_hsl(var(--foreground)/0.14)] transition-colors hover:border-primary/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-14 sm:gap-3 sm:pl-5 sm:pr-3.5 sm:text-lg">
          <Search className="h-4 w-4 shrink-0 sm:h-5 sm:w-5" aria-hidden="true" />
          <span>찾기</span>
          <kbd className="ml-auto shrink-0 rounded border border-border bg-background px-1.5 py-0.5 text-xs sm:text-sm">Ctrl K</kbd>
        </button>
      </section>
      <nav aria-label="DevOps 서비스" className="relative isolate flex w-full justify-center px-6 pb-3 sm:pb-4">
        <div aria-hidden="true" className={cn('pointer-events-none absolute inset-x-[10%] bottom-5 top-0 -z-10 blur-[10px]', LANDING_GLOW_BG)} />
        <ul className="grid w-full max-w-[46rem] auto-rows-fr grid-cols-2 gap-3 sm:grid-cols-12 sm:gap-4">
          {/* 위 줄 K8S 3장, 아래 줄 나머지 4장 */}
          {DEVOPS_SERVICES.map((svc, i) => <li key={svc.key} className={i < 3 ? 'sm:col-span-4' : 'sm:col-span-3'}><ServiceCard svc={svc} /></li>)}
        </ul>
      </nav>
      <div className="flex w-full justify-center px-6 pb-5"><HomeLinks /></div>
      <div className="w-full max-w-[46rem] px-6 sm:px-0"><NoticeTicker /></div>
    </PageShell>
  );
}
