// DevOps 랜딩(`/`, 로그인 첫 화면) — 서비스 6종을 가운데 정렬로: 3D 카드 아이콘 · 이름 · 한 줄 설명, 누르면 그 서비스 화면.
// 서비스 정의는 메인 레일과 함께 쓴다(`components/layout/devopsServices.ts`). 예전 첫 화면(DevOps Manager)은 K8S MANAGEMENT(`/manager`).
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { PageShell } from '@/components/common/PageShell';
import { DEVOPS_SERVICES } from '@/components/layout/devopsServices';

// 윗면 하이라이트 + 아래 두께(같은 색을 어둡게) + 바닥 그림자 — hover 는 두께를 늘려 떠오르게, 누르면 눌린다.
const CARD_3D = [
  'shadow-[inset_0_2px_0_hsl(0_0%_100%/0.35),0_8px_0_-1px_color-mix(in_srgb,hsl(var(--deep))_62%,black),0_18px_24px_-8px_hsl(var(--foreground)/0.3)]',
  'group-hover:shadow-[inset_0_2px_0_hsl(0_0%_100%/0.35),0_12px_0_-1px_color-mix(in_srgb,hsl(var(--deep))_62%,black),0_24px_30px_-8px_hsl(var(--foreground)/0.3)]',
  'group-focus-visible:shadow-[inset_0_2px_0_hsl(0_0%_100%/0.35),0_12px_0_-1px_color-mix(in_srgb,hsl(var(--deep))_62%,black),0_24px_30px_-8px_hsl(var(--foreground)/0.3)]',
  'group-active:translate-y-1.5 group-active:shadow-[inset_0_2px_0_hsl(0_0%_100%/0.35),0_3px_0_-1px_color-mix(in_srgb,hsl(var(--deep))_62%,black)]',
].join(' ');

export function DevopsLandingPage() {
  return (
    <PageShell density="doc" className="flex min-h-[calc(100vh-7rem)] flex-col items-center justify-center">
      <h1 className="mb-12 text-xl font-normal text-foreground">DevOps</h1>
      <ul className="grid grid-cols-1 gap-x-10 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
        {DEVOPS_SERVICES.map((s) => (
          <li key={s.key}>
            <Link to={s.to}
              className="group flex w-60 flex-col items-center rounded-md p-2 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4">
              <span className={cn('mb-7 grid h-28 w-28 place-items-center rounded-2xl text-background transition-[transform,box-shadow] duration-150', s.tone, CARD_3D)}>
                <s.Icon className="h-12 w-12" strokeWidth={1.6} aria-hidden="true" />
              </span>
              <span className="text-base font-semibold tracking-wide text-foreground group-hover:text-primary">{s.title}</span>
              <span className="mt-1.5 text-sm text-muted-foreground">{s.desc}</span>
            </Link>
          </li>
        ))}
      </ul>
    </PageShell>
  );
}
