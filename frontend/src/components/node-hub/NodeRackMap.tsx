// 랙 지도(B안) — DC 사이트·홀 → 랙 → U 위치. 노드 1대 = 칸 1개. 위치는 DC 인벤토리(`dc_devices.k8s_node_name`)가 원본이다.
// 칸 색 = 상태(정상은 중립), 파란 테두리 = 유지보수 중, 점선 = 알 수 없음, 사선 = cordon.
import { Link } from 'react-router-dom';
import type { NodeHubRow } from '@/types';
import { STATUS_LABEL } from './nodeHubShared';
import { formatNumber } from '@/lib/utils';

interface Rack { name: string; nodes: NodeHubRow[]; worst: number }
interface Hall { key: string; label: string; racks: Rack[] }

const RANK: Record<NodeHubRow['status'], number> = { critical: 0, warning: 1, unknown: 2, healthy: 3 };

function cellClass(n: NodeHubRow, selected: boolean): string {
  const base = 'relative h-5 w-8 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-ring';
  const tone = n.inMaintenance
    ? 'bg-secondary border-2 border-primary'
    : n.status === 'critical'
      ? 'bg-status-critical'
      : n.status === 'warning'
        ? 'bg-status-warning'
        : n.status === 'unknown'
          ? 'bg-card border-2 border-dashed border-status-unknown'
          : 'bg-muted-foreground/30';
  const sel = selected ? 'ring-2 ring-foreground ring-offset-2 ring-offset-card' : 'hover:ring-1 hover:ring-foreground/40';
  return `${base} ${tone} ${sel}`;
}

function group(rows: NodeHubRow[]): { halls: Hall[]; unplaced: NodeHubRow[] } {
  const halls = new Map<string, Hall>();
  const unplaced: NodeHubRow[] = [];
  for (const n of rows) {
    const l = n.location;
    if (!l || !l.rack) { unplaced.push(n); continue; }
    const key = `${l.site ?? '—'}/${l.hall ?? '—'}`;
    const hall = halls.get(key) ?? { key, label: [l.site, l.hall].filter(Boolean).join(' · ') || '위치 미상', racks: [] };
    halls.set(key, hall);
    let rack = hall.racks.find((r) => r.name === l.rack);
    if (!rack) { rack = { name: l.rack, nodes: [], worst: 3 }; hall.racks.push(rack); }
    rack.nodes.push(n);
    rack.worst = Math.min(rack.worst, RANK[n.status]);
  }
  const out = [...halls.values()].sort((a, b) => a.label.localeCompare(b.label));
  for (const h of out) {
    h.racks.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    // 랙 안에서는 위쪽 U 가 위로 — 실제 랙을 앞에서 보는 순서.
    for (const r of h.racks) r.nodes.sort((a, b) => (b.location?.u ?? 0) - (a.location?.u ?? 0));
  }
  return { halls: out, unplaced };
}

export function NodeRackMap({ rows, selected, onSelect }: {
  rows: NodeHubRow[];
  selected: string;
  onSelect: (name: string) => void;
}) {
  const { halls, unplaced } = group(rows);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-4 rounded bg-muted-foreground/30" />정상</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-4 rounded bg-status-warning" />경고</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-4 rounded bg-status-critical" />비정상</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-4 rounded border-2 border-dashed border-status-unknown bg-card" />알 수 없음</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-4 rounded border-2 border-primary bg-secondary" />유지보수 중</span>
        <span className="inline-flex items-center gap-1.5"><span className="relative h-3 w-4 rounded bg-muted-foreground/30"><span className="absolute -right-1 -top-1 h-2 w-2 rounded-full border border-card bg-foreground" /></span>cordon</span>
        <span className="ml-auto">칸 = 노드 1대 · 위가 높은 U · 칸을 누르면 오른쪽에 상세</span>
      </div>

      {halls.map((h) => (
        <section key={h.key} aria-label={h.label} className="space-y-2">
          <div className="flex items-baseline gap-2">
            <span className="text-sm font-semibold text-foreground">{h.label}</span>
            <span className="text-xs text-muted-foreground">랙 {formatNumber(h.racks.length)}개 · 노드 {formatNumber(h.racks.reduce((s, r) => s + r.nodes.length, 0))}대</span>
          </div>
          <div className="flex flex-wrap gap-4">
            {h.racks.map((r) => (
              <div key={r.name} className="flex flex-col items-center gap-1.5">
                <span className={`text-xs font-semibold ${r.worst === 0 ? 'text-status-critical' : r.worst === 1 ? 'text-status-warning' : 'text-muted-foreground'}`}>{r.name}</span>
                <div className="grid grid-cols-2 gap-1 rounded-xl bg-secondary/70 p-1.5">
                  {r.nodes.map((n) => {
                    const label = `${n.name} · ${STATUS_LABEL[n.status]}${n.inMaintenance ? ' · 유지보수 중' : ''}${n.unschedulable ? ' · cordon' : ''}${n.location?.u ? ` · U${n.location.u}` : ''}`;
                    return (
                      <button key={n.name} type="button" title={label} aria-label={label} aria-pressed={n.name === selected}
                        onClick={() => onSelect(n.name)} className={cellClass(n, n.name === selected)}>
                        {n.unschedulable && <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full border border-card bg-foreground" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}

      {unplaced.length > 0 && (
        <section aria-label="위치 미연결 노드" className="space-y-2 border-t border-border pt-4">
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="text-sm font-semibold text-foreground">위치 미연결 {formatNumber(unplaced.length)}대</span>
            <span className="text-xs text-muted-foreground">
              DC 인벤토리 장비에 K8S 노드 이름을 연결하면 랙에 놓인다 — <Link to="/dc-inventory" className="text-primary hover:underline">DC 인벤토리</Link>
            </span>
          </div>
          <div className="flex flex-wrap gap-1">
            {unplaced.map((n) => {
              const label = `${n.name} · ${STATUS_LABEL[n.status]}${n.inMaintenance ? ' · 유지보수 중' : ''}`;
              return (
                <button key={n.name} type="button" title={label} aria-label={label} aria-pressed={n.name === selected}
                  onClick={() => onSelect(n.name)} className={cellClass(n, n.name === selected)} />
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
