import { useState } from 'react';
import { ChevronDown, ChevronRight, Server } from 'lucide-react';
import { Skeleton, EmptyState, ErrorState } from '@/components/common';
import type { NodeSummary } from '@/services/api';
import { MaintenanceTag } from '@/components/common/MaintenanceTag';
import { formatNumber } from '@/lib/utils';

/** 클러스터 단위로 묶어 노드를 보여주는 collapsible 섹션.
 *  여러 클러스터를 한 화면에서 다룰 때 시각적 구분을 준다. */
export function ClusterNodeGroup({
  clusterName, nodes, isLoading, isError, error, onRefetch,
  selectedCount, isNodeChecked, onToggleNode, onToggleAll,
}: {
  clusterName: string;
  nodes: NodeSummary[];
  isLoading: boolean;
  isError: boolean;
  /** 조회 실패 원인 — ErrorState 가 서버 사유(formatApiError)·403 권한 안내로 바꿔 보여 준다. */
  error?: unknown;
  onRefetch: () => void;
  selectedCount: number;
  isNodeChecked: (name: string) => boolean;
  onToggleNode: (name: string) => void;
  onToggleAll: () => void;
}) {
  const [open, setOpen] = useState(true);
  const total = nodes.length;
  const selectable = nodes.filter((n) => !n.maintenance);
  const allSelected = selectable.length > 0 && selectable.every((n) => isNodeChecked(n.name));
  return (
    <div className="border-b border-border last:border-b-0">
      <header className="flex items-center gap-2 px-3 py-2 bg-muted/20 sticky top-0 z-[1]">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="p-0.5 rounded-xl text-muted-foreground hover:text-foreground"
          aria-expanded={open}
          aria-label={`${clusterName} 노드 ${open ? '접기' : '펼치기'}`}
        >
          {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        </button>
        <Server className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
        <span className="text-sm font-semibold truncate flex-1">{clusterName}</span>
        <span className="text-xs font-mono text-muted-foreground whitespace-nowrap">
          {formatNumber(selectedCount)}/{formatNumber(total)}
        </span>
        <button
          type="button"
          onClick={onToggleAll}
          disabled={selectable.length === 0}
          title={total > 0 && selectable.length === 0 ? '모든 노드가 유지보수 중입니다' : undefined}
          aria-label={`${clusterName} 노드 ${allSelected ? '모두 해제' : '모두 선택'}`}
          className="text-xs text-primary hover:text-primary/80 disabled:opacity-40"
        >
          {allSelected ? '해제' : '모두'}
        </button>
      </header>
      {open && (
        <div>
          {isLoading ? (
            <div className="p-3 space-y-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3 py-1.5">
                  <Skeleton width={14} height={14} />
                  <Skeleton width={140} height={12} />
                  <Skeleton width={90} height={10} />
                </div>
              ))}
            </div>
          ) : isError ? (
            <ErrorState compact error={error} title={`${clusterName} 노드를 불러오지 못했습니다`} onRetry={onRefetch} />
          ) : total === 0 ? (
            <EmptyState compact title="노드가 없습니다." description="이 클러스터에서 조회된 노드가 없습니다. 새로고침해 보세요." />
          ) : (
            nodes.map((n) => (
              <NodeRow
                key={n.name}
                node={n}
                checked={isNodeChecked(n.name)}
                onToggle={() => onToggleNode(n.name)}
              />
            ))
          )}
        </div>
      )}
    </div>
  );
}

function NodeRow({ node, checked, onToggle }: { node: NodeSummary; checked: boolean; onToggle: () => void }) {
  const host = node.internalIp || node.name;
  return (
    <label className={`flex items-center gap-3 px-3 py-2 cursor-pointer border-b border-border/40 last:border-b-0 hover:bg-row-hover transition-colors ${
      checked ? 'bg-primary/5' : ''
    }`}>
      <input
        type="checkbox"
        checked={checked}
        onChange={onToggle}
        className="w-4 h-4 accent-primary flex-shrink-0"
      />
      {/* 좌측 제어 열(320px)에 맞춰 두 줄 — 이름 / IP·역할·kubelet 버전 */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className={`w-2 h-2 rounded-full flex-shrink-0 ${node.ready ? 'bg-muted-foreground/40' : 'bg-status-critical'}`} aria-hidden />
          <span className="font-mono text-sm text-foreground truncate">{node.name}</span>
          {!node.ready && <span className="sr-only">(NotReady)</span>}
          {node.maintenance && <MaintenanceTag maintenance={node.maintenance} />}
        </div>
        <div className="flex items-center gap-1.5 flex-wrap pl-4 mt-0.5">
          <span className="text-xs font-mono text-muted-foreground">{host}</span>
          {node.roles.map((r) => (
            <span key={r} className="text-xs px-1.5 rounded bg-secondary text-muted-foreground">{r}</span>
          ))}
          {node.kubeletVersion && (
            <span className="text-xs font-mono text-muted-foreground">{node.kubeletVersion}</span>
          )}
        </div>
      </div>
    </label>
  );
}
