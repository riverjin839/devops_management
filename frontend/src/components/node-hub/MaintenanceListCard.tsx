// 유지보수 창 목록 — 진행 중 · 예정 · 최근 종료(7일). 종료는 operator.
import { MacCard } from '@/components/ui/MacCard';
import { Button } from '@/components/ui/button';
import { EmptyState, StatusBadge } from '@/components/common';
import type { MaintenanceWindow } from '@/types';
import { shortTime } from './nodeHubShared';

const STATE_LABEL = { active: '진행 중', scheduled: '예정', ended: '종료' } as const;

export function MaintenanceListCard({ items, canOperate, operateHint, onEnd, ending, onStart }: {
  items: MaintenanceWindow[];
  canOperate: boolean;
  operateHint: (title: string) => string;
  onEnd: (id: string) => void;
  ending: boolean;
  onStart: () => void;
}) {
  return (
    <MacCard
      title="유지보수"
      description="진행 중 · 예정 · 최근 7일 종료"
      actions={(
        <Button size="sm" variant="outline" className="rounded-xl" disabled={!canOperate} title={operateHint('유지보수 시작')} onClick={onStart}>
          유지보수 시작…
        </Button>
      )}
      bodyPadding="p-0"
    >
      {items.length === 0 ? (
        <EmptyState compact title="유지보수 기록이 없습니다" description="노드 작업 전에 걸어 두면 그 동안 알림이 멈추고 일괄 작업 대상에서 빠진다." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-border bg-secondary/60 text-left text-xs text-muted-foreground">
                <th scope="col" className="px-3 py-2 font-medium">상태</th>
                <th scope="col" className="px-3 py-2 font-medium">대상</th>
                <th scope="col" className="px-3 py-2 font-medium">사유</th>
                <th scope="col" className="px-3 py-2 font-medium">기간</th>
                <th scope="col" className="px-3 py-2 font-medium">효과</th>
                <th scope="col" className="px-3 py-2 font-medium">등록</th>
                <th scope="col" className="px-3 py-2 font-medium"><span className="sr-only">작업</span></th>
              </tr>
            </thead>
            <tbody>
              {items.map((w) => (
                <tr key={w.id} className="border-b border-border last:border-0">
                  <td className="px-3 py-2">
                    <StatusBadge variant={w.state === 'active' ? 'info' : 'neutral'} label={STATE_LABEL[w.state]} icon={false} />
                  </td>
                  <td className="px-3 py-2 font-mono text-xs text-foreground">{w.scope === 'cluster' ? '클러스터 전체' : w.target}</td>
                  <td className="max-w-[280px] break-words px-3 py-2 text-foreground">{w.reason}</td>
                  <td className="px-3 py-2 text-xs text-muted-foreground">
                    {shortTime(w.startsAt)} ~ {shortTime(w.endedAt ?? w.endsAt)}{w.endedAt ? ' (일찍 종료)' : ''}
                  </td>
                  <td className="px-3 py-2 text-xs text-muted-foreground">
                    {[w.suppressAlerts && '알림 억제', w.excludeBulk && '일괄 작업 제외'].filter(Boolean).join(' · ') || '—'}
                  </td>
                  <td className="px-3 py-2 text-xs text-muted-foreground">{w.createdBy ?? '—'}{w.endedBy ? ` · 종료 ${w.endedBy}` : ''}</td>
                  <td className="px-3 py-2 text-right">
                    {w.state !== 'ended' && (
                      <Button size="sm" variant="outline" className="rounded-xl" disabled={!canOperate || ending}
                        title={operateHint('유지보수 종료')} onClick={() => onEnd(w.id)}>
                        종료
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </MacCard>
  );
}
