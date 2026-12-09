// 노드 탭 — Cloudera Manager 의 Instances/Hosts 처럼 노드 표에서 골라 적용·재시작한다(적용 버튼은 여기에만 있다).
// 노드별: 그룹 · 적용된 버전 · 상태(설정 대기 — 재시작 필요 / 드리프트 / 최신 / 마지막 실행 실패) · 현재 값 출처 · 마지막 재시작.
// CILIUM 은 클러스터 값 하나라 행이 하나(DaemonSet)이고 '적용' 탭으로 보인다.
import { useEffect, useMemo, useState } from 'react';
import { Play, RotateCw } from 'lucide-react';
import { MacCard } from '@/components/ui/MacCard';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, InfoHint, LoadingState, StatusBadge } from '@/components/common';
import { useServiceConfigNodes } from '@/hooks/useServiceConfig';
import { formatRelativeTime } from '@/lib/utils';
import type { ServiceConfigNodeRow } from '@/types';
import { versionName } from './versionName';

const TH = 'text-left px-3 py-2 text-xs font-medium text-muted-foreground border-b border-border whitespace-nowrap';
const TD = 'px-3 py-2 border-b border-border align-top text-sm';

function NodeState({ r }: { r: ServiceConfigNodeRow }) {
  const out = [];
  if (r.restartPending) out.push(<StatusBadge key="rp" variant="warning" label="설정 대기 — 재시작 필요" />);
  if (r.driftKeys.length) {
    out.push(<span key="dr" title={r.driftKeys.join(', ')}><StatusBadge variant="critical" label={`드리프트 ${r.driftKeys.length}`} /></span>);
  }
  if (r.lastResult && r.lastResult.status === 'failed') {
    out.push(<span key="lf" title={r.lastResult.error ?? undefined}><StatusBadge variant="critical" label={`마지막 ${r.lastResult.action === 'restart' ? '재시작' : '적용'} 실패`} /></span>);
  }
  if (!out.length) return <span className="text-xs text-muted-foreground">최신</span>;
  return <span className="flex flex-wrap gap-1">{out}</span>;
}

interface Props {
  clusterId: string;
  service: string;
  serviceLabel: string;
  /** 지금 보고 있는 그룹(적용 범위) — null = 기본. */
  groupId: string | null;
  groupName: string;
  latestVersionNo: number | null;
  latestVersionLabel: string | null;
  canOperate: boolean;
  operateHint: (label: string) => string;
  busy: boolean;
  disabledReason?: string;
  /** 이 그룹 범위 적용(nodes 가 있으면 그 노드만). */
  onApply: (nodes: string[] | null) => void;
  /** 재시작만(nodes 가 비면 전체 롤링). */
  onRestart: (nodes: string[]) => void;
  /** 다른 그룹 노드만 골랐을 때 그 그룹으로 범위를 바꾼다. */
  onSwitchGroup: (groupId: string | null) => void;
}

export function NodesView({
  clusterId, service, serviceLabel, groupId, groupName, latestVersionNo, latestVersionLabel, canOperate, operateHint,
  busy, disabledReason, onApply, onRestart, onSwitchGroup,
}: Props) {
  const q = useServiceConfigNodes(clusterId, service, true);
  const data = q.data;
  const rows = useMemo(() => data?.nodes ?? [], [data]);
  const [sel, setSel] = useState<Set<string>>(new Set());
  useEffect(() => { setSel(new Set()); }, [clusterId, service]);
  const selRows = rows.filter((r) => sel.has(r.node));
  const selGroups = new Set(selRows.map((r) => r.groupId ?? ''));
  const crossGroup = selGroups.size > 1 || (selRows.length > 0 && !selGroups.has(groupId ?? ''));
  const scopeRows = rows.filter((r) => (r.groupId ?? null) === (groupId ?? null));

  if (q.isLoading) return <LoadingState />;
  if (q.isError) return <ErrorState error={q.error} title="노드 상태를 불러오지 못했습니다" onRetry={() => { void q.refetch(); }} />;
  if (!data || rows.length === 0) {
    return <EmptyState title="수집된 노드가 없습니다" description={`먼저 「수집」으로 ${serviceLabel} 현재 값을 읽어 오세요.`} />;
  }

  const off = !canOperate || busy || !!disabledReason;
  const offHint = (label: string) => (disabledReason ?? operateHint(label));
  const ver = latestVersionLabel ?? versionName(latestVersionNo, null, '');

  if (data.clusterScoped) {
    const r = rows[0];
    return (
      <MacCard title="적용 대상" titleExtra={<InfoHint label="적용 대상" text={`${serviceLabel} 은(는) 클러스터에 값이 하나(ConfigMap)라 노드를 고르지 않는다. 적용은 ConfigMap 변경 + DaemonSet 롤링 재시작, 재시작을 미루면 '설정 대기' 로 남고 「롤링 재시작」으로 반영한다.`} />}
        actions={(
          <>
            <Button size="sm" disabled={off || !latestVersionNo} onClick={() => onApply(null)} title={offHint(`${ver} 적용`)} aria-label={`${ver} 적용`}><Play /> {ver} 적용…</Button>
            <Button size="sm" variant="outline" disabled={off} onClick={() => onRestart([])} title={offHint('롤링 재시작')} aria-label="롤링 재시작"><RotateCw /> 롤링 재시작…</Button>
          </>
        )}>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead><tr><th className={TH}>대상</th><th className={TH}>적용된 버전</th><th className={TH}>상태</th><th className={TH}>현재 값 출처</th><th className={TH}>마지막 롤아웃</th></tr></thead>
            <tbody>
              <tr>
                <td className={`${TD} font-mono text-xs`}>cilium (클러스터)</td>
                <td className={`${TD} tabular-nums`}>{versionName(r.appliedVersionNo, r.appliedVersionLabel)}</td>
                <td className={TD}><NodeState r={r} /></td>
                <td className={`${TD} text-xs text-muted-foreground`}>{r.source ?? '—'}{r.collectedAt ? ` · ${formatRelativeTime(r.collectedAt)}` : ''}</td>
                <td className={`${TD} text-xs`}>{r.lastRestartAt ? formatRelativeTime(r.lastRestartAt) : '—'}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </MacCard>
    );
  }

  const allChecked = sel.size > 0 && sel.size === rows.length;
  const toggle = (node: string, on: boolean) => setSel((s) => { const n = new Set(s); if (on) n.add(node); else n.delete(node); return n; });
  return (
    <MacCard
      title="노드"
      titleExtra={(
        <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
          {data.counts.nodes}대
          {data.counts.restartPending > 0 && <StatusBadge variant="warning" label={`재시작 필요 ${data.counts.restartPending}`} />}
          {data.counts.drift > 0 && <StatusBadge variant="critical" label={`드리프트 ${data.counts.drift}`} />}
          {sel.size > 0 && <span>· 선택 {sel.size}</span>}
          <InfoHint label="노드 탭" text={'적용은 지금 보고 있는 노드 그룹 범위의 최신 버전을 고른 노드(또는 그룹 전체)에 반영한다. 설정 대기 — 재시작 필요 = 적용 때 재시작을 미뤄 파일만 바뀐 노드. 「롤링 재시작」으로 한 번에 반영한다.'} />
        </span>
      )}
      actions={(
        <>
          {data.counts.restartPending > 0 && (
            <Button size="sm" variant="outline" onClick={() => setSel(new Set(rows.filter((r) => r.restartPending).map((r) => r.node)))}>재시작 필요 노드 선택</Button>
          )}
          {crossGroup && selGroups.size === 1 ? (
            <Button size="sm" variant="outline" onClick={() => onSwitchGroup([...selGroups][0] || null)}>
              {selRows[0]?.groupName} 그룹으로 범위 바꾸기
            </Button>
          ) : null}
          <Button size="sm" disabled={off || !latestVersionNo || (sel.size > 0 && crossGroup) || (sel.size === 0 && scopeRows.length === 0)}
            onClick={() => onApply(sel.size ? [...sel] : null)}
            title={sel.size && crossGroup ? `고른 노드가 ${groupName} 그룹이 아닙니다 — 같은 그룹 노드만 고르거나 범위를 바꾸세요` : offHint(`${ver} 적용`)}
            aria-label={sel.size ? `선택 노드에 ${ver} 적용` : `${groupName} 그룹에 ${ver} 적용`}>
            <Play /> {sel.size ? `선택 ${sel.size}대에 ${ver} 적용…` : `${groupName} 그룹 ${scopeRows.length}대에 ${ver} 적용…`}
          </Button>
          {data.restartable && (
            <>
              <Button size="sm" variant="outline" disabled={off || sel.size === 0} onClick={() => onRestart([...sel])}
                title={sel.size === 0 ? '재시작할 노드를 고르세요' : offHint('선택 노드 재시작')} aria-label="선택 노드 재시작">
                <RotateCw /> 선택 노드 재시작…
              </Button>
              <Button size="sm" variant="outline" disabled={off} onClick={() => onRestart([])} title={offHint('롤링 재시작')} aria-label="롤링 재시작">
                <RotateCw /> 롤링 재시작…
              </Button>
            </>
          )}
        </>
      )}
      bodyPadding="p-0"
    >
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr>
              <th className={`${TH} w-8`}><input type="checkbox" aria-label="전체 선택" checked={allChecked} onChange={(e) => setSel(e.target.checked ? new Set(rows.map((r) => r.node)) : new Set())} /></th>
              <th className={TH}>노드</th><th className={TH}>그룹</th><th className={TH}>적용된 버전</th><th className={TH}>상태</th>
              <th className={TH}>현재 값 출처</th><th className={TH}>마지막 재시작</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.node} className={sel.has(r.node) ? 'bg-primary/5' : undefined}>
                <td className={TD}><input type="checkbox" aria-label={`${r.node} 선택`} checked={sel.has(r.node)} onChange={(e) => toggle(r.node, e.target.checked)} /></td>
                <td className={`${TD} font-mono text-xs`}>{r.node}</td>
                <td className={`${TD} text-xs`}>{r.groupName}</td>
                <td className={`${TD} text-xs tabular-nums`} title={r.appliedAt ?? undefined}>{versionName(r.appliedVersionNo, r.appliedVersionLabel)}</td>
                <td className={TD}><NodeState r={r} /></td>
                <td className={`${TD} text-xs text-muted-foreground`}>{r.source ?? '—'}{r.collectedAt ? ` · ${formatRelativeTime(r.collectedAt)}` : ''}</td>
                <td className={`${TD} text-xs`}>{r.lastRestartAt ? formatRelativeTime(r.lastRestartAt) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </MacCard>
  );
}
