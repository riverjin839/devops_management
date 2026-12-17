// 메인 레일의 DevOps 서비스 6종(홈 바로 아래) — 접힌 레일은 아이콘 + hover 이름, 펼친 레일은 아이콘 + 이름.
// 정의는 DevOps 홈과 함께 쓴다(`devopsServices.ts`).
import { Link, useLocation } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { DEVOPS_SERVICES } from './devopsServices';

export function ServiceRail({ expanded }: { expanded: boolean }) {
  const { pathname, search } = useLocation();
  return (
    <div className={cn('flex flex-col gap-1', expanded ? 'items-stretch px-2' : 'items-center')}>
      {DEVOPS_SERVICES.map((s) => {
        const active = s.match(pathname, search);
        const cls = cn('flex h-10 items-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          active ? 'bg-primary/10 text-primary' : 'text-foreground hover:bg-secondary');
        if (expanded) {
          return (
            <Link key={s.key} to={s.to} title={s.desc} aria-current={active ? 'page' : undefined} data-rail-item=""
              className={cn(cls, 'gap-2.5 px-2.5')}>
              <s.Icon className="h-5 w-5 flex-none" aria-hidden="true" />
              <span className={cn('truncate text-sm', active && 'font-semibold')}>{s.title}</span>
            </Link>
          );
        }
        return (
          <Tooltip key={s.key}>
            <TooltipTrigger render={<Link to={s.to} />} aria-label={s.title} aria-current={active ? 'page' : undefined}
              data-rail-item="" className={cn(cls, 'w-10 justify-center')}>
              <s.Icon className="h-5 w-5" aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent side="right">{s.title}</TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
}
