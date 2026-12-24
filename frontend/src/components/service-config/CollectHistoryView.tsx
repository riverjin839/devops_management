// 수집 이력 탭 — 날짜별 수집(좌) / 그날 끝 시점 노드 값 ↔ 지금 노드 값 diff(우) / 그날 값으로 원복(새 버전, 적용은 노드 탭).
// 이력은 수집 스냅샷(내용이 바뀔 때만 쌓임)을 날짜(브라우저 시간대)로 묶은 것이다 — 에이전트·K8S API 감시·SSH 수집·적용 후 다시 읽기 모두.
import { useEffect, useMemo, useState } from 'react';
import { History } from 'lucide-react';
import { MacCard } from '@/components/ui/MacCard';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, EmptyState, ErrorState, InfoHint, LoadingState, SegTabs, useToast } from '@/components/common';
import { useRestoreServiceConfigDay, useServiceConfigHistory, useServiceConfigHistoryDiff } from '@/hooks/useServiceConfig';
import { formatApiError, formatDateTime, formatNumber } from '@/lib/utils';
import type { ServiceConfigHistoryRow } from '@/types';
import { nameOf } from './versionName';
import { SHEET_TH as TH, SHEET_TD_TOP as TD } from '@/components/ui/sheet';

const CHANGE_ROW: Record<ServiceConfigHistoryRow['change'], string> = {
  changed: 'bg-status-warning/10',
  added: 'bg-status-healthy/10',
  removed: 'bg-status-critical/10',
};
const CHANGE_LABEL: Record<ServiceConfigHistoryRow['change'], string> = { changed: '바뀜', added: '그 뒤 생김', removed: '그 뒤 사라짐' };

function nodesText(nodes: string[], total: number): string {
  if (total > 0 && nodes.length === total && total > 1) return `전체 ${formatNumber(total)}`;
  return nodes.length > 3 ? `${nodes.slice(0, 3).join(', ')} 외 ${nodes.length - 3}` : nodes.join(', ');
}

interface Props {
  clusterId: string;
  service: string;
  serviceLabel: string;
  groupId: string | null;
  groupName: string;
  canOperate: boolean;
  operateHint: string;
  /** 원복으로 새 버전을 만든 뒤(또는 버전이 이미 그 값이라 다시 적용만 하면 될 때) — 노드 탭으로 이어간다. */
  onRestored: (versionNo: number | null) => void;
}

export function CollectHistoryView({ clusterId, service, serviceLabel, groupId, groupName, canOperate, operateHint, onRestored }: Props) {
  const toast = useToast();
  const histQ = useServiceConfigHistory(clusterId, service, groupId, true);
  const days = useMemo(() => histQ.data?.days ?? [], [histQ.data]);
  const [day, setDay] = useState<string | null>(null);
  const [onlyChanged, setOnlyChanged] = useState<'changed' | 'all'>('changed');
  const [confirm, setConfirm] = useState(false);
  // 기본 선택 = 지금과 다른 가장 최근 날짜(없으면 맨 위)
  useEffect(() => {
    if (!days.length) { setDay(null); return; }
    if (day && days.some((d) => d.day === day)) return;
    setDay((days.find((d) => d.changedKeys > 0) ?? days[0]).day);
  }, [days, day]);
  const diffQ = useServiceConfigHistoryDiff(clusterId, service, day, groupId);
  const diff = diffQ.data;
  const restore = useRestoreServiceConfigDay(clusterId, service);
  const selected = days.find((d) => d.day === day);
  const isToday = days[0]?.day === day;

  const onRestore = async () => {
    if (!day) return;
    try {
      const r = await restore.mutateAsync({ day, groupId });
      setConfirm(false);
      toast.success(`${day} 값으로 ${nameOf(r.version)} 을 저장했습니다`, '노드에는 아직 반영되지 않았습니다 — 노드 탭에서 적용하세요');
      onRestored(r.version.versionNo);
    } catch (e) {
      const msg = formatApiError(e);
      setConfirm(false);
      if (msg.includes('다시 적용')) {  // 버전은 이미 그날 값 — 노드만 바뀐 경우: 노드 탭에서 다시 적용
        toast.info('새 버전이 필요 없습니다', msg);
        onRestored(null);
      } else {
        toast.error('원복 실패', msg);
      }
    }
  };

  if (histQ.isLoading) return <LoadingState />;
  if (histQ.isError) return <ErrorState error={histQ.error} title="수집 이력을 불러오지 못했습니다" onRetry={() => { void histQ.refetch(); }} />;
  if (!days.length) {
    return <EmptyState icon={History} title="수집 이력이 없습니다" description={`최근 ${histQ.data?.windowDays ?? 90}일 동안 ${serviceLabel} 값을 수집한 기록이 없습니다. 「수집」으로 현재 값을 읽어 오세요.`} />;
  }

  return (
    <div className="grid gap-3 lg:grid-cols-[240px_minmax(0,1fr)]">
      <MacCard title="날짜별 수집" bodyPadding="p-1.5"
        titleExtra={<InfoHint label="날짜별 수집" text={`값이 바뀐 수집만 쌓인다(에이전트 보고·K8S API 감시·SSH 수집·적용 후 다시 읽기). 날짜는 이 브라우저 시간대 기준, 최근 ${histQ.data?.windowDays ?? 90}일.`} />}>
        <ul className="space-y-0.5" aria-label="수집 날짜">
          {days.map((d, i) => (
            <li key={d.day}>
              <button type="button" onClick={() => setDay(d.day)} aria-current={d.day === day ? 'true' : undefined}
                className={`w-full text-left rounded-xl px-2.5 py-2 border ${d.day === day ? 'border-primary bg-primary/5' : 'border-transparent hover:bg-secondary'}`}>
                <span className="block text-sm font-semibold text-foreground tabular-nums">{d.day}{i === 0 ? ' · 최근' : ''}</span>
                <span className="block text-xs text-muted-foreground">
                  {d.sources.join(' · ')} · 노드 {formatNumber(d.nodes)} · {d.changedKeys ? `지금과 다른 키 ${formatNumber(d.changedKeys)}` : '지금과 같음'}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {histQ.data?.truncated && <p className="px-2.5 py-1.5 text-xs text-status-warning">수집 기록이 많아 앞부분만 보였습니다.</p>}
      </MacCard>

      <MacCard
        title={selected ? `${selected.day} ↔ 지금` : '비교'}
        titleExtra={<span className="text-xs text-muted-foreground">{groupName} · {diff ? `노드 ${formatNumber(diff.nodes.length)}` : ''}{diff?.thenCollectedAt ? ` · 그날 마지막 수집 ${formatDateTime(diff.thenCollectedAt)}` : ''}</span>}
        actions={(
          <>
            <SegTabs label="표시" value={onlyChanged} onChange={setOnlyChanged}
              options={[['changed', `바뀐 것 ${formatNumber(diff?.rows.length ?? 0)}`], ['all', '전체']] as const} />
            <Button size="sm" variant="outline" disabled={!canOperate || !diff || diff.rows.length === 0 || isToday}
              onClick={() => setConfirm(true)}
              title={!canOperate ? operateHint : isToday ? '가장 최근 날짜는 지금 값과 같습니다' : diff?.rows.length === 0 ? '지금과 같아 되돌릴 것이 없습니다' : `${day} 값으로 새 버전 만들기`}
              aria-label={`${day} 값으로 원복`}>
              이 날짜 값으로 원복…
            </Button>
          </>
        )}>
        {diffQ.isLoading ? <LoadingState compact /> : diffQ.isError ? (
          <ErrorState error={diffQ.error} title="비교를 불러오지 못했습니다" onRetry={() => { void diffQ.refetch(); }} />
        ) : diff ? (
          <>
            {diff.rows.length === 0 && onlyChanged === 'changed' ? (
              <EmptyState compact title="지금과 같습니다" description={`${diff.day} 끝 시점 노드 값이 지금 값과 같습니다.`} />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr><th className={TH}>키</th><th className={TH}>{service === 'cilium' ? '범위' : '노드'}</th><th className={TH}>{diff.day} 값</th><th className={TH}>지금 값</th><th className={TH}>변화</th></tr>
                  </thead>
                  <tbody>
                    {diff.rows.map((r) => (
                      <tr key={`${r.key}|${r.then}|${r.now}`} className={CHANGE_ROW[r.change]}>
                        <td className={`${TD} font-mono text-xs break-all`}>{r.key}{r.label && <span className="block font-sans text-xs text-muted-foreground">{r.label}</span>}</td>
                        <td className={`${TD} text-xs`} title={r.nodes.join(', ')}>{nodesText(r.nodes, diff.nodes.length)}</td>
                        <td className={`${TD} font-mono text-xs text-muted-foreground break-all`}>{r.then ?? '(없음)'}</td>
                        <td className={`${TD} font-mono text-xs font-semibold break-all`}>{r.now ?? '(없음)'}</td>
                        <td className={`${TD} text-xs whitespace-nowrap`}>{CHANGE_LABEL[r.change]}</td>
                      </tr>
                    ))}
                    {onlyChanged === 'all' && diff.unchanged.map((u) => (
                      <tr key={`same|${u.key}`}>
                        <td className={`${TD} font-mono text-xs break-all`}>{u.key}{u.label && <span className="block font-sans text-xs text-muted-foreground">{u.label}</span>}</td>
                        <td className={`${TD} text-xs`}>{u.nodeCount > 1 ? `전체 ${formatNumber(u.nodeCount)}` : formatNumber(u.nodeCount)}</td>
                        <td className={`${TD} font-mono text-xs text-muted-foreground break-all`}>{u.uniform ? u.value : '노드마다 다름'}</td>
                        <td className={`${TD} font-mono text-xs break-all`}>{u.uniform ? u.value : '노드마다 다름'}</td>
                        <td className={`${TD} text-xs text-muted-foreground`}>같음</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-2 text-xs text-muted-foreground">원복은 그날 값으로 새 버전(저장됨·미적용)을 만들 뿐이고, 노드는 노드 탭에서 적용해야 바뀐다.</p>
          </>
        ) : null}
      </MacCard>

      <ConfirmDialog
        open={confirm}
        title={`${day} 값으로 원복`}
        description={diff ? `바뀐 키 ${new Set(diff.rows.map((r) => r.key)).size}개를 ${day} 값(노드 간 다르면 다수 값)으로 되돌린 새 버전을 ${groupName} 범위에 저장합니다. 노드에는 아무것도 하지 않으며, 저장 뒤 노드 탭으로 이동합니다.` : undefined}
        confirmLabel="새 버전으로 저장"
        busy={restore.isPending}
        onConfirm={() => { void onRestore(); }}
        onCancel={() => setConfirm(false)}
      />
    </div>
  );
}
