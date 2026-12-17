// DevOps 홈(`/`) — 로그인 첫 화면. 제목 + 롤링 공지 한 줄 + 서비스 바로가기 6개(K8S MANAGER·CICD·NEXUS·KEYCLOAK·
// OBSERVABILITY·DOCUMENT — 정의는 메인 레일과 함께 쓰는 `devopsServices.ts`). 클러스터 상태 화면은 `/manager`(K8S MANAGER)로 내려갔다(2026-12-17 사용자 결정 — 목업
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

// 목업 「DEVOPS MANAGER 랜딩」 값: 히어로 판(위→아래로 옅어짐) · 제목 52px/800 · 카드 높이 고정 2행 · 칩 54px · 뒤 색 번짐(방사형 3개).
const HERO_BG = 'bg-[linear-gradient(180deg,hsl(var(--secondary))_0%,hsl(var(--background))_100%)]';
// Tailwind 는 소스의 글자 그대로를 찾으므로 한 문자열로 둔다.
const GLOW_BG = 'bg-[radial-gradient(40%_55%_at_22%_40%,hsl(var(--chart-6)/0.35),transparent_70%),radial-gradient(40%_55%_at_78%_65%,hsl(var(--chart-4)/0.3),transparent_70%),radial-gradient(35%_50%_at_55%_20%,hsl(var(--chart-3)/0.22),transparent_70%)]';

export function DevopsHomePage() {
  return (
    <PageShell density="hub" className="flex flex-col">
      <section aria-labelledby="home-title" className={cn('flex flex-col items-center gap-3 rounded-md px-8 pb-7 pt-9 text-center', HERO_BG)}>
        {/* manager 테마는 h1 을 400 으로 고정한다(index.css `html.manager :is(h1, h2)`) — 히어로만 ! 로 목업 굵기 */}
        <h1 id="home-title" className="text-[52px] !font-extrabold leading-[1.1] !tracking-[-0.02em] text-foreground">DEVOPS MANAGER</h1>
        <div className="w-full max-w-[34rem]"><NoticeTicker /></div>
      </section>

      <nav aria-label="DevOps 서비스" className="relative isolate flex justify-center px-6 pb-10 pt-2">
        <div aria-hidden="true" className={cn('pointer-events-none absolute inset-x-[10%] bottom-5 top-0 -z-10 blur-[10px]', GLOW_BG)} />
        <ul className="grid w-full max-w-[34rem] auto-rows-fr grid-cols-2 gap-3 sm:grid-cols-3">
          {DEVOPS_SERVICES.map(({ key, to, title, desc, Icon, tone }) => (
            <li key={key}>
              <Link to={to}
                className={cn(
                  'flex h-full min-h-[138px] flex-col items-start gap-[3px] rounded-md border border-card/80 bg-card/70 p-3.5 pb-5 text-left backdrop-blur-lg backdrop-saturate-150',
                  'shadow-[inset_0_1px_0_hsl(var(--card)/0.9),inset_0_-8px_0_hsl(var(--foreground)/0.06),0_14px_28px_-14px_hsl(var(--foreground)/0.28)]',
                  'transition-colors hover:bg-card/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                )}>
                <span className={cn('mb-[11px] grid h-[54px] w-[54px] place-items-center rounded-xl text-background shadow-[inset_0_1px_0_hsl(var(--background)/0.35),inset_0_-5px_0_hsl(var(--foreground)/0.18)]', tone)}>
                  <Icon className="h-[30px] w-[30px]" strokeWidth={1.6} aria-hidden="true" />
                </span>
                <span className="text-sm font-semibold tracking-[0.01em] text-foreground">{title}</span>
                <span className="text-xs text-muted-foreground">{desc}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </PageShell>
  );
}
