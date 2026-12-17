// DevOps 홈(`/`) — 로그인 첫 화면. 제목 + 롤링 공지 한 줄 + 서비스 바로가기 6개(K8S MANAGER·CICD·NEXUS·KEYCLOAK·
// OBSERVABILITY·DOCUMENT). 클러스터 상태 화면은 `/manager`(K8S MANAGER)로 내려갔다(2026-12-17 사용자 결정 — 목업
// 「DEVOPS MANAGER 랜딩」). 바로가기 격자는 카드 그리드 금지(§12.12.4)의 예외로 DESIGN.md D-259 에 적었다.
import { useEffect, useState, type ComponentType } from 'react';
import { Link } from 'react-router-dom';
import { Activity, Boxes, FileText, GitBranch, KeyRound, Megaphone, Package } from 'lucide-react';
import { cn } from '@/lib/utils';
import { PageShell } from '@/components/common/PageShell';
import { useNotices } from '@/hooks/useNotices';

interface Tile {
  to: string;
  label: string;
  desc: string;
  icon: ComponentType<{ className?: string }>;
  /** 아이콘 칩 색 — 카테고리 색은 `--chart-*` 만(§12.12) */
  chip: string;
}

const TILES: Tile[] = [
  { to: '/manager', label: 'K8S MANAGER', desc: '클러스터 상태·점검·운영', icon: Boxes, chip: 'bg-chart-6' },
  { to: '/common-services', label: 'CICD', desc: 'Jenkins·ArgoCD 배포', icon: GitBranch, chip: 'bg-chart-2' },
  { to: '/common-services', label: 'NEXUS', desc: '이미지·패키지 저장소', icon: Package, chip: 'bg-chart-7' },
  { to: '/common-services', label: 'KEYCLOAK', desc: '인증·SSO 계정 관리', icon: KeyRound, chip: 'bg-chart-1' },
  { to: '/observability', label: 'OBSERVABILITY', desc: '메트릭·로그 대시보드', icon: Activity, chip: 'bg-chart-5' },
  { to: '/docs', label: 'DOCUMENT', desc: '운영 문서·가이드', icon: FileText, chip: 'bg-chart-4' },
];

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
      className="flex h-10 w-full items-center gap-3 rounded-xl border border-border bg-card/80 pl-3 pr-1.5 text-sm">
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

export function DevopsHomePage() {
  return (
    <PageShell density="hub" className="flex flex-col items-center">
      <section aria-labelledby="home-title" className="flex w-full max-w-[34rem] flex-col items-center gap-5 pb-6 pt-10 text-center">
        {/* eslint-disable-next-line no-restricted-syntax -- 첫 화면 히어로 제목만 큰 글자(D-259, 사용자 결정 2026-12-17) */}
        <h1 id="home-title" className="text-5xl font-semibold tracking-tight text-foreground">DEVOPS MANAGER</h1>
        <NoticeTicker />
      </section>

      <nav aria-label="DevOps 서비스" className="relative w-full max-w-[34rem]">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
          <div className="absolute left-0 top-1/4 h-40 w-40 rounded-md bg-chart-6/25 blur-3xl" />
          <div className="absolute bottom-0 right-0 h-40 w-40 rounded-md bg-chart-4/20 blur-3xl" />
          <div className="absolute left-1/2 top-0 h-32 w-32 rounded-md bg-chart-7/15 blur-3xl" />
        </div>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {TILES.map(({ to, label, desc, icon: Icon, chip }) => (
            <li key={label}>
              <Link to={to}
                className={cn(
                  'flex min-h-[8.5rem] flex-col items-start gap-0.5 rounded-md border border-border/60 bg-card/70 p-3.5 pb-5 text-left backdrop-blur-md',
                  'shadow-[inset_0_-6px_0_hsl(var(--foreground)/0.05),0_12px_24px_-14px_hsl(var(--foreground)/0.35)]',
                  'transition-colors hover:bg-card/90 hover:border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                )}>
                <span className={cn('mb-2.5 grid h-12 w-12 place-items-center rounded-xl text-background shadow-[inset_0_-4px_0_hsl(var(--foreground)/0.18)]', chip)}>
                  <Icon className="h-6 w-6" aria-hidden="true" />
                </span>
                <span className="text-sm font-semibold text-foreground">{label}</span>
                <span className="text-xs text-muted-foreground">{desc}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </PageShell>
  );
}
