// Manager 공용 줄 — 서비스 한 줄·앱 서비스 한 줄·「정상 N개」 접기. 클러스터 상태 화면·라이프사이클 탭이 쓴다.
import { Link } from 'react-router-dom';
import type { Server } from 'lucide-react';
import type { ManagerAppRow, ManagerServiceRow } from '@/types';
import { cn, formatNumber } from '@/lib/utils';
import { ConfigBadge, LevelSr } from './badges';
import { SERVICE_NAME, appHref, serviceHref, LEVEL_TEXT } from './shared';

export function ServiceLine({ clusterId, row }: { clusterId: string; row: ManagerServiceRow }) {
  const title = row.reasons.length ? row.reasons.join('\n') : row.key;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-1 pl-1.5 pr-2 text-sm hover:bg-row-hover">
      <Link to={serviceHref(clusterId, row.key)} title={title}
        className={cn('truncate hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', LEVEL_TEXT[row.level] || 'text-foreground')}>
        {SERVICE_NAME[row.key] ?? row.key}<LevelSr level={row.level} />
      </Link>
      <span className="flex items-center gap-1">
        <ConfigBadge n={row.driftNodes} />
      </span>
    </div>
  );
}

export function AppLine({ row }: { row: ManagerAppRow }) {
  const title = row.reasons.length ? row.reasons.join('\n') : `${row.name} (${row.namespace})`;
  return (
    <div className="py-1 pl-1.5 pr-2 text-sm hover:bg-secondary/60">
      <Link to={appHref(row.id)} title={title}
        className={cn('flex min-w-0 items-center gap-1.5 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', LEVEL_TEXT[row.level] || 'text-foreground')}>
        <span className="truncate hover:underline">{row.name}<LevelSr level={row.level} /></span>
        <span className="shrink-0 rounded-xl border border-border px-1 text-xs text-muted-foreground">{row.namespace}</span>
      </Link>
    </div>
  );
}

export function OkFold({ n, label, icon: Icon, showLabel, onOpen }: { n: number; label: string; icon: typeof Server; showLabel: boolean; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} aria-expanded={false}
      className="flex w-full items-center gap-2 py-1.5 pl-1.5 text-left text-sm hover:bg-row-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {showLabel && <span className="inline-flex items-center gap-1.5 text-foreground"><Icon className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />{label}</span>}
      <span className="text-xs text-muted-foreground">정상 {formatNumber(n)}개</span>
    </button>
  );
}
