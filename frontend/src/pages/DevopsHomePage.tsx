// DevOps 홈(`/`) — 로그인 첫 화면. 서비스 바로가기 6개(K8S MANAGER·CICD·NEXUS·KEYCLOAK·OBSERVABILITY·DOCUMENT —
// 정의는 메인 레일과 함께 쓰는 `devopsServices.ts`) + 그 아래 롤링 공지 한 줄, 화면 높이 가운데. 클러스터 상태 화면은 `/manager`(K8S MANAGER)로 내려갔다(2026-12-17 사용자 결정 — 목업
// 「DEVOPS MANAGER 랜딩」). 바로가기 격자는 카드 그리드 금지(§12.12.4)의 예외로 DESIGN.md D-259 에 적었다.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Megaphone } from 'lucide-react';
import { cn } from '@/lib/utils';
import { PageShell } from '@/components/common/PageShell';
import { useNotices } from '@/hooks/useNotices';
import { DEVOPS_SERVICES } from '@/components/layout/devopsServices';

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
      className="flex h-10 w-full items-center gap-3 rounded-xl border border-border bg-card/80 pl-3 pr-1.5 text-left text-sm">
      <span className="inline-flex shrink-0 items-center gap-1 rounded border border-primary/40 px-1.5 py-px text-xs font-medium text-primary">
        <Megaphone className="h-3 w-3" aria-hidden="true" />{n.kind}
      </span>
      <div className="h-10 min-w-0 flex-1 overflow-hidden">
        <Link key={n.id} to="/notices" title={n.title}
          className="notice-roll-in flex h-10 items-center gap-3 rounded text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <span className="min-w-0 flex-1 truncate">{n.title}</span>
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{mmdd(n.createdAt)}</span>
        </Link>
      </div>
      <Link to="/notices" className="shrink-0 rounded-xl px-2.5 py-1 text-xs text-primary hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        전체
      </Link>
    </div>
  );
}

// 목업 「DevOps 홈 (main 현재 · 편집용)」 값: 제목 없음(h1 은 화면 낭독용) · 카드 묶음과 공지 줄 544px · 카드 흰 50% ·
// 그림자 절반 · 대표 아이콘 46px(사이드바처럼 선 아이콘) + 오른쪽 아래에 걸친 기능 배지 24px · 뒤 색 번짐(방사형 3개).
// Tailwind 는 소스의 글자 그대로를 찾으므로 한 문자열로 둔다.
const GLOW_BG = 'bg-[radial-gradient(40%_55%_at_22%_40%,hsl(var(--chart-6)/0.35),transparent_70%),radial-gradient(40%_55%_at_78%_65%,hsl(var(--chart-4)/0.3),transparent_70%),radial-gradient(35%_50%_at_55%_20%,hsl(var(--chart-3)/0.22),transparent_70%)]';

export function DevopsHomePage() {
  return (
    <PageShell density="hub" className="app-min-h-screen flex flex-col items-center justify-center">
      <h1 className="sr-only">DEVOPS MANAGER</h1>
      <nav aria-label="DevOps 서비스" className="relative isolate flex w-full justify-center px-6 pb-10 pt-2">
        <div aria-hidden="true" className={cn('pointer-events-none absolute inset-x-[10%] bottom-5 top-0 -z-10 blur-[10px]', GLOW_BG)} />
        <ul className="grid w-full max-w-[34rem] auto-rows-fr grid-cols-2 gap-3 sm:grid-cols-3">
          {DEVOPS_SERVICES.map(({ key, to, title, desc, Icon, tone, Badge, badgeLabel }) => (
            <li key={key}>
              <Link to={to}
                className={cn(
                  'flex h-full min-h-[138px] flex-col items-start gap-[3px] rounded-md border border-card/80 bg-card/50 p-3.5 pb-5 text-left backdrop-blur-lg backdrop-saturate-150',
                  'shadow-[inset_0_1px_0_hsl(var(--card)/0.9),inset_0_-4px_0_hsl(var(--foreground)/0.03),0_7px_14px_-7px_hsl(var(--foreground)/0.14)]',
                  'transition-colors hover:bg-card/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                )}>
                <span className="relative mb-[9px] grid h-[58px] w-[52px] items-center justify-items-start">
                  <Icon className="-ml-1.5 h-[46px] w-[46px] text-foreground" strokeWidth={1.6} aria-hidden="true" />
                  {/* 배지 밑에 card 바탕을 깔아 대표 아이콘 선이 비쳐 보이지 않게 한다 — 색은 그 위 반투명 층 */}
                  <span title={badgeLabel} className="absolute bottom-1 right-3.5 h-6 w-6 rounded-full bg-card ring-2 ring-card/85">
                    <span className={cn('grid h-full w-full place-items-center rounded-full text-background', tone)}>
                      <Badge className="h-3 w-3" strokeWidth={2.6} aria-hidden="true" />
                    </span>
                  </span>
                </span>
                <span className="text-sm font-semibold tracking-[0.01em] text-foreground">{title}</span>
                <span className="text-xs text-muted-foreground">{desc}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <div className="w-full max-w-[34rem] px-6 sm:px-0"><NoticeTicker /></div>
    </PageShell>
  );
}
