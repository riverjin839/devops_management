// 선택한 노드 요약 — 상태 근거 · 알람 · 에이전트 · 위치 · 유지보수. 조작은 기존 화면(SSH·라벨·K8s 상세 관리)으로 보낸다.
import { CLUSTER_BASE } from '@/lib/clusterHref';
import { Link } from 'react-router-dom';
import { MacCard } from '@/components/ui/MacCard';
import { Button } from '@/components/ui/button';
import type { NodeHubRow } from '@/types';
import { NodeFlags, NodeStatusBadge } from './NodeTable';
import { agentLabel, locationLabel, roleLabel, shortTime } from './nodeHubShared';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[88px_minmax(0,1fr)] gap-2 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="m-0 min-w-0 break-words text-foreground">{children}</dd>
    </div>
  );
}

export function NodeDetailPanel({ clusterId, node, canOperate, operateHint, onStartMaintenance, onEndMaintenance, ending }: {
  clusterId: string;
  node: NodeHubRow | null;
  canOperate: boolean;
  operateHint: (title: string) => string;
  onStartMaintenance: (target: string) => void;
  onEndMaintenance: (windowId: string) => void;
  ending: boolean;
}) {
  if (!node) {
    return (
      <MacCard title="선택한 노드">
        <p className="text-sm text-muted-foreground">표의 노드 이름이나 랙 지도의 칸을 누르면 여기에 요약이 나온다.</p>
      </MacCard>
    );
  }
  const agent = agentLabel(node);
  const alertTotal = node.alerts.critical + node.alerts.warning + node.alerts.info;
  return (
    <MacCard title="선택한 노드" titleExtra={<NodeStatusBadge row={node} />}>
      <div className="space-y-4">
        <div className="space-y-1">
          <div className="break-all text-base font-semibold text-foreground">{node.name}</div>
          <NodeFlags row={node} />
          {node.reasons.length > 0 && <p className="text-xs text-muted-foreground">판정 근거: {node.reasons.join(' · ')}</p>}
        </div>

        <dl className="m-0 space-y-1.5">
          <Row label="역할">{roleLabel(node)}</Row>
          <Row label="IP">{node.ip ?? '—'}</Row>
          <Row label="kubelet">{node.kubeletVersion ?? '—'}</Row>
          <Row label="CPU">{node.cpuUsage ? `${node.cpuUsage} / ${node.cpuCapacity ?? '—'}` : (node.cpuCapacity ?? '—')}</Row>
          <Row label="메모리">{node.memUsage ? `${node.memUsage} / ${node.memCapacity ?? '—'}` : (node.memCapacity ?? '—')}</Row>
          <Row label="조건">{node.conditions.length ? node.conditions.join(', ') : '—'}</Row>
          <Row label="테인트">{node.taints}개</Row>
          <Row label="위치">{node.location ? locationLabel(node) : <Link to="/dc-inventory" className="text-primary hover:underline">DC 인벤토리에서 연결</Link>}</Row>
          <Row label="에이전트">
            <span className={agent.tone === 'warn' ? 'font-semibold text-status-warning' : undefined}>{agent.text}</span>
            {node.agent && (node.agent.violationCount + node.agent.mismatchCount > 0) && (
              <span className="ml-1 text-xs text-status-warning">· OS 파라미터 위반 {node.agent.violationCount} · 불일치 {node.agent.mismatchCount}</span>
            )}
          </Row>
          <Row label="열린 알람">
            {alertTotal === 0 ? <span className="text-muted-foreground">없음</span> : (
              <Link to={`/alerts?cluster=${clusterId}&q=${encodeURIComponent(node.name)}`} className="text-primary hover:underline">
                critical {node.alerts.critical} · warning {node.alerts.warning}{node.alerts.info ? ` · info ${node.alerts.info}` : ''}
              </Link>
            )}
          </Row>
        </dl>

        {node.maintenance.length > 0 && (
          <div className="space-y-2 rounded-md border border-border p-3">
            <div className="text-xs font-semibold text-muted-foreground">진행 중인 유지보수</div>
            {node.maintenance.map((w) => (
              <div key={w.id} className="flex flex-wrap items-start justify-between gap-2 text-sm">
                <div className="min-w-0">
                  <div className="break-words text-foreground">{w.reason}</div>
                  <div className="text-xs text-muted-foreground">
                    {w.scope === 'cluster' ? '클러스터 전체' : w.target} · ~{shortTime(w.endsAt)} · {w.createdBy ?? '—'}
                    {w.suppressAlerts ? ' · 알림 억제' : ''}{w.excludeBulk ? ' · 일괄 작업 제외' : ''}
                  </div>
                </div>
                <Button size="sm" variant="outline" className="rounded-xl" disabled={!canOperate || ending}
                  title={operateHint('유지보수 종료')} onClick={() => onEndMaintenance(w.id)}>
                  종료
                </Button>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap gap-2 border-t border-border pt-3">
          <Button size="sm" className="rounded-xl" disabled={!canOperate} title={operateHint('이 노드 유지보수 시작')}
            onClick={() => onStartMaintenance(node.name)}>
            유지보수 시작…
          </Button>
          <Link to={`${CLUSTER_BASE}/${clusterId}/node-ssh`} className="inline-flex h-8 items-center rounded-xl border border-border bg-card px-3 text-xs text-foreground hover:bg-secondary">SSH</Link>
          <Link to={`${CLUSTER_BASE}/${clusterId}/node-labels`} className="inline-flex h-8 items-center rounded-xl border border-border bg-card px-3 text-xs text-foreground hover:bg-secondary">라벨</Link>
          <Link to={`${CLUSTER_BASE}/${clusterId}/manage`} className="inline-flex h-8 items-center rounded-xl border border-border bg-card px-3 text-xs text-foreground hover:bg-secondary" title="cordon · drain 은 K8s 상세 관리 ▸ 노드에서">cordon · drain</Link>
        </div>
      </div>
    </MacCard>
  );
}
