import { X, Trash2, Cpu, MemoryStick, RotateCcw, Box } from 'lucide-react';
import type { TopoNode, TopoEdge } from '@/types';
import {
  fmtCpu, fmtMem, usageRatio, KIND_ABBR, EDGE_TYPE_LABEL,
} from './topologyShared';

// 상태 점 — 색 토큰 + 상태 글자를 함께 쓴다(D-096/D-097)
const STATUS_DOT: Record<string, string> = {
  critical: 'bg-status-critical', warning: 'bg-status-warning', healthy: 'bg-muted-foreground/40',
};
const STATUS_LABEL: Record<string, string> = {
  critical: '위험', warning: '경고', healthy: '정상',
};

interface Props {
  node: TopoNode;
  edges: TopoEdge[];
  nodeName: (id: string) => string;
  onClose: () => void;
  onDeleteLink?: (manualId: string) => void;
  onDeleteExternal?: (node: TopoNode) => void;
  /** D-090 — 삭제는 서버가 operator 이상을 요구한다. 없으면(기본) 항상 활성. */
  canOperate?: boolean;
  withHint?: (title: string) => string;
  ariaWithHint?: (label: string) => string;
}

export function NodeDetailPanel({
  node, edges, nodeName, onClose, onDeleteLink, onDeleteExternal, canOperate = true, withHint = (t) => t, ariaWithHint = (t) => t,
}: Props) {
  const related = edges.filter((e) => e.source === node.id || e.target === node.id);
  const cpuR = usageRatio(node.metrics.cpu.usage, node.metrics.cpu.request, node.metrics.cpu.limit);
  const memR = usageRatio(node.metrics.mem.usage, node.metrics.mem.request, node.metrics.mem.limit);

  return (
    <div role="region" aria-label={`${node.name} 상세`} className="absolute top-3 right-3 w-72 max-h-[calc(100%-1.5rem)] overflow-y-auto bg-card border border-border rounded-md shadow-card z-20">
      <div className="flex items-start gap-2 px-4 pt-3.5 pb-2 border-b border-border">
        <span className="text-xs font-semibold px-1.5 py-0.5 rounded-md mt-0.5 bg-secondary text-foreground border border-border">
          {KIND_ABBR[node.kind] ?? node.kind}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold leading-tight break-all">{node.name}</p>
          <p className="text-xs text-muted-foreground">{node.namespace}{node.ghost ? ' · (없음)' : ''}</p>
        </div>
        <button onClick={onClose} className="p-1 rounded-xl text-muted-foreground hover:bg-secondary" title="닫기" aria-label="닫기">
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="px-4 py-3 space-y-3">
        {/* 상태 */}
        <div className="flex items-center gap-2 text-sm">
          <span className={`w-2 h-2 rounded-full ${STATUS_DOT[node.status] ?? 'bg-status-unknown'}`} aria-hidden />
          <span className="font-medium">{STATUS_LABEL[node.status] ?? node.status}</span>
          <span className="text-xs text-muted-foreground">({node.status})</span>
          {node.podCount > 0 && (
            <span className="text-muted-foreground flex items-center gap-1 ml-auto">
              <Box className="w-3 h-3" /> {node.readyCount}/{node.podCount}
              {node.restartCount > 0 && <><RotateCcw className="w-3 h-3 ml-1" /> {node.restartCount}</>}
            </span>
          )}
        </div>

        {node.detail && <p className="text-xs text-muted-foreground break-all">{node.detail}</p>}

        {/* 메트릭 */}
        {(node.kind !== 'ConfigMap' && node.kind !== 'Secret' && node.kind !== 'External') && (
          <div className="space-y-2">
            <MetricBar icon={<Cpu className="w-3 h-3" />} label="CPU" ratio={cpuR}
              usage={fmtCpu(node.metrics.cpu.usage)} req={fmtCpu(node.metrics.cpu.request)} lim={fmtCpu(node.metrics.cpu.limit)} />
            <MetricBar icon={<MemoryStick className="w-3 h-3" />} label="MEM" ratio={memR}
              usage={fmtMem(node.metrics.mem.usage)} req={fmtMem(node.metrics.mem.request)} lim={fmtMem(node.metrics.mem.limit)} />
          </div>
        )}

        {/* external 삭제 */}
        {node.kind === 'External' && onDeleteExternal && (
          <button onClick={() => onDeleteExternal(node)}
            disabled={!canOperate}
            title={withHint('외부 노드 삭제')}
            className="w-full inline-flex items-center justify-center gap-1.5 px-2 py-1.5 text-xs rounded-xl border border-status-critical/30 text-status-critical hover:bg-status-critical/10 disabled:opacity-50 disabled:cursor-not-allowed">
            <Trash2 className="w-3 h-3" /> 외부 노드 삭제
          </button>
        )}

        {/* 연결된 엣지 */}
        <div>
          <p className="text-xs font-semibold text-muted-foreground mb-1.5">
            연결 · {related.length}
          </p>
          <div className="space-y-1">
            {related.map((e) => {
              const out = e.source === node.id;
              const other = out ? e.target : e.source;
              return (
                <div key={e.id} className="flex items-center gap-1.5 text-xs rounded-md bg-secondary/40 px-2 py-1">
                  <span className="text-muted-foreground">{out ? '→' : '←'}</span>
                  <span className="flex-1 min-w-0 truncate" title={nodeName(other)}>{nodeName(other)}</span>
                  <span className="text-xs px-1 py-0.5 rounded-md bg-card text-muted-foreground flex-shrink-0">
                    {EDGE_TYPE_LABEL[e.type] ?? e.type}
                  </span>
                  {e.type === 'manual' && e.manualId && onDeleteLink && (
                    <button onClick={() => onDeleteLink(e.manualId!)} disabled={!canOperate} title={withHint('링크 삭제')}
                      className="text-status-critical hover:text-status-critical flex-shrink-0 disabled:opacity-40 disabled:cursor-not-allowed" aria-label={ariaWithHint('링크 삭제')}>
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}
            {related.length === 0 && <p className="text-xs text-muted-foreground">연결 없음</p>}
          </div>
        </div>
      </div>
    </div>
  );
}

function MetricBar({ icon, label, ratio, usage, req, lim }: {
  icon: React.ReactNode; label: string; ratio: number | null; usage: string; req: string; lim: string;
}) {
  const pct = ratio == null ? 0 : ratio * 100;
  const barCls = ratio == null
    ? 'bg-status-unknown'
    : ratio > 0.9 ? 'bg-status-critical'
    : ratio > 0.7 ? 'bg-status-warning'
    : 'bg-muted-foreground/50';
  return (
    <div>
      <div className="flex items-center gap-1.5 text-xs mb-0.5">
        <span className="text-muted-foreground">{icon}</span>
        <span className="font-medium">{label}</span>
        <span className="ml-auto tabular-nums text-muted-foreground">
          {usage} <span className="opacity-50">/ req {req} · lim {lim}</span>
        </span>
      </div>
      <div className="h-1.5 rounded-full bg-secondary overflow-hidden">
        {/* 폭은 값에 따라 달라지는 유일한 인라인 스타일 */}
        <div className={`h-full w-full origin-left transition-transform duration-300 ${barCls}`} style={{ transform: `scaleX(${pct / 100})` }} />
      </div>
    </div>
  );
}
