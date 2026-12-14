// 열린 알람 목록 — 클러스터 펼침(첫 화면)·클러스터 화면 상태 탭이 함께 쓴다. 숫자만이 아니라 알람 이름·귀속(서비스·앱)·대상을
// 한 줄에, 위험 먼저·최근 순. 이름 → 그 알람으로 거른 인박스, 귀속 칩 → 서비스·앱 화면, 못 실은 나머지는 「그 밖 N건」 → 클러스터 인박스.
import { Link } from 'react-router-dom';
import { BellRing, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ManagerAlarmItem, ManagerCluster } from '@/types';
import { AlarmBadge, LevelIcon } from './badges';
import { alarmHref, alarmOwner, alarmTarget } from './shared';

const LINK = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function AlarmItemLine({ clusterId, item, className }: { clusterId: string; item: ManagerAlarmItem; className?: string }) {
  const owner = alarmOwner(clusterId, item);
  const target = alarmTarget(item);
  return (
    <div className={cn('grid grid-cols-[18px_minmax(0,1fr)_auto] items-center gap-2 text-sm hover:bg-secondary/60', className)}>
      <LevelIcon level={item.severity} />
      <span className="flex min-w-0 items-baseline gap-1.5">
        <Link to={alarmHref(clusterId, item.alertname)} title={item.summary || item.alertname}
          className={cn('truncate text-foreground hover:text-primary hover:underline', LINK)}>{item.alertname}</Link>
        {target && <span className="truncate text-xs text-muted-foreground" title={target}>{target}</span>}
      </span>
      {owner ? (
        <Link to={owner.to} title={owner.label}
          className={cn('max-w-[10rem] truncate rounded border border-border px-1 text-xs text-muted-foreground hover:text-foreground', LINK)}>
          {owner.label}
        </Link>
      ) : <span />}
    </div>
  );
}

/** ``limit`` 건까지 보이고 나머지는 「그 밖 N건」. 알람이 없으면 아무것도 그리지 않는다(호출 쪽이 빈 상태를 정한다). */
export function ManagerAlarmList({ c, limit, rowClassName, header = true }: {
  c: ManagerCluster; limit: number; rowClassName?: string; header?: boolean;
}) {
  const total = c.alarms.critical + c.alarms.warning;
  if (!total) return null;
  const items = (c.alarms.items ?? []).slice(0, limit);
  const rest = total - items.length;
  return (
    <div>
      {header && (
        <div className={cn('grid grid-cols-[18px_minmax(0,1fr)_auto] items-center gap-2 text-xs text-muted-foreground', rowClassName)}>
          <LevelIcon level={c.alarms.critical ? 'critical' : 'warning'} className="h-3.5 w-3.5" />
          <Link to={alarmHref(c.id)} className={cn('inline-flex min-w-0 items-center gap-1.5 font-semibold text-foreground hover:text-primary hover:underline', LINK)}>
            <BellRing className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />열린 알람
          </Link>
          <AlarmBadge critical={c.alarms.critical} warning={c.alarms.warning} />
        </div>
      )}
      {items.map((a) => <AlarmItemLine key={a.id} clusterId={c.id} item={a} className={rowClassName} />)}
      {rest > 0 && (
        <Link to={alarmHref(c.id)}
          className={cn('flex items-center gap-1 text-xs text-muted-foreground hover:bg-secondary/60 hover:text-foreground', LINK, rowClassName)}>
          {items.length ? `그 밖 ${rest}건` : `모든 알람 ${rest}건`}<ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}
