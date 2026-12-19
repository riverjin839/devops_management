import { AlertTriangle, Check, GitCompare, Plus, Trash2 } from 'lucide-react';
import { DoubleScrollX, ResizeGrip } from '@/components/common';
import { MacCard } from '@/components/ui/MacCard';
import { fieldClass } from '@/components/ui/input';
import type { useColumnWidths } from '@/hooks/useColumnWidths';
import { cn } from '@/lib/utils';
import type { Cluster } from '@/types';
import { cidrsOverlap, computeOverlap, formatHosts, parseCidr } from './cidrMath';
import { HUE_TOKENS } from './cidrStyles';
import type { UnparsedValue } from './clusterCidr';
import { ClusterOverlapSection, type ClusterPair } from './ClusterOverlapSection';

export interface SubnetEntry {
  id: string;
  cidr: string;
  label: string;
}

/** 멀티 CIDR 겹침 비교 — 같은 충돌 그룹은 같은 색으로 묶어 표시 */
export function CidrCompareCard({
  entries, entryHueMap, addEntry, updateEntry, removeEntry, inputBaseCls, compareColW,
  clustersFailed, clustersQ, retryClusters, clustersLoaded, clusters, clusterUnparsed, entryPairs,
}: {
  entries: SubnetEntry[];
  entryHueMap: Record<string, keyof typeof HUE_TOKENS>;
  addEntry: () => void;
  updateEntry: (id: string, field: keyof SubnetEntry, value: string) => void;
  removeEntry: (id: string) => void;
  inputBaseCls: string;
  compareColW: ReturnType<typeof useColumnWidths>;
  clustersFailed: boolean;
  clustersQ: { error: unknown };
  retryClusters: () => void;
  clustersLoaded: boolean;
  clusters: Cluster[];
  clusterUnparsed: UnparsedValue[];
  entryPairs: ClusterPair[];
}) {
  return (
    <MacCard
      title="멀티 CIDR 겹침 비교"
      icon={GitCompare}
      actions={
        <button
          type="button"
          onClick={addEntry}
          className="px-2.5 text-xs font-medium bg-primary/10 hover:bg-primary/20 text-primary border border-primary/20 rounded-xl transition-colors inline-flex h-7 items-center gap-1"
        >
          <Plus className="w-3 h-3" />
          추가
        </button>
      }
    >
      <p className="mb-3 text-xs text-muted-foreground">
        여러 CIDR 블록의 주소 충돌을 한눈에 확인합니다 — 같은 색은 서로 겹치는 그룹
      </p>

      <div className="space-y-2 mb-4">
        {entries.map((entry) => {
          const hue = entryHueMap[entry.id];
          const dot = hue ? HUE_TOKENS[hue].dot : 'bg-muted-foreground/30';
          return (
            <div key={entry.id} className="flex items-center gap-2">
              <span
                className={`w-1.5 h-6 rounded-full flex-shrink-0 ${dot}`}
                title={hue ? '겹치는 그룹의 색상' : '충돌 없음'}
              />
              <input
                type="text"
                value={entry.label}
                onChange={(e) => updateEntry(entry.id, 'label', e.target.value)}
                placeholder="이름"
                aria-label="이름"
                className={cn(fieldClass, 'h-8 px-2 text-sm w-32')}
              />
              <input
                type="text"
                value={entry.cidr}
                onChange={(e) => updateEntry(entry.id, 'cidr', e.target.value)}
                placeholder="10.0.0.0/24"
                aria-label="CIDR"
                spellCheck={false}
                className={`${inputBaseCls} flex-1 text-sm py-1.5`}
              />
              <button
                type="button"
                onClick={() => removeEntry(entry.id)}
                className="p-1.5 hover:bg-status-critical/10 rounded-xl text-muted-foreground hover:text-status-critical flex-shrink-0 transition-colors"
                title="항목 삭제"
                aria-label={`${entry.label || entry.cidr} 항목 삭제`}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>

      {/* Comparison table */}
      <DoubleScrollX className="border border-border rounded-md">
        <table
          className="text-sm"
          style={{ tableLayout: 'fixed', width: 'max-content', minWidth: '100%' }}
        >
          <colgroup>
            {(['label', 'network', 'mask', 'hosts', 'overlap'] as const).map((k) => (
              <col key={k} style={{ width: `${compareColW.getWidth(k)}px` }} />
            ))}
          </colgroup>
          <thead>
            <tr className="bg-muted/40 border-b border-border">
              <th className="relative text-left py-2 px-3 text-muted-foreground font-medium text-xs">
                이름
                <ResizeGrip onMouseDown={(e) => compareColW.beginResize('label', e)} onDoubleClick={() => compareColW.autoFit('label')} />
              </th>
              <th className="relative text-left py-2 px-3 text-muted-foreground font-medium text-xs">
                네트워크
                <ResizeGrip onMouseDown={(e) => compareColW.beginResize('network', e)} onDoubleClick={() => compareColW.autoFit('network')} />
              </th>
              <th className="relative text-left py-2 px-3 text-muted-foreground font-medium text-xs">
                마스크
                <ResizeGrip onMouseDown={(e) => compareColW.beginResize('mask', e)} onDoubleClick={() => compareColW.autoFit('mask')} />
              </th>
              <th className="relative text-right py-2 px-3 text-muted-foreground font-medium text-xs">
                사용 가능
                <ResizeGrip onMouseDown={(e) => compareColW.beginResize('hosts', e)} onDoubleClick={() => compareColW.autoFit('hosts')} />
              </th>
              <th className="relative text-left py-2 px-3 text-muted-foreground font-medium text-xs">
                겹침 상대
                <ResizeGrip onMouseDown={(e) => compareColW.beginResize('overlap', e)} onDoubleClick={() => compareColW.autoFit('overlap')} />
              </th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => {
              const ei = parseCidr(entry.cidr);
              const overlappingEntries = entries.filter(
                (e) => e.id !== entry.id && cidrsOverlap(entry.cidr, e.cidr),
              );
              const hue = entryHueMap[entry.id];
              const hueTone = hue ? HUE_TOKENS[hue] : null;
              return (
                <tr
                  key={entry.id}
                  className={`border-b border-border/60 last:border-b-0 transition-colors ${
                    hueTone ? `${hueTone.bg} hover:brightness-95` : 'hover:bg-muted/30'
                  }`}
                >
                  <td className="py-2 px-3 font-medium truncate">
                    <span className="inline-flex items-center gap-1.5">
                      {hueTone && (
                        <span
                          className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${hueTone.dot}`}
                          aria-hidden
                        />
                      )}
                      {entry.label || '—'}
                    </span>
                  </td>
                  <td className="py-2 px-3 font-mono tabular-nums text-muted-foreground truncate">
                    {ei ? `${ei.network}/${ei.prefix}` : <span className="text-status-critical">형식 오류</span>}
                  </td>
                  <td className="py-2 px-3 font-mono tabular-nums text-muted-foreground truncate">
                    {ei ? ei.mask : '—'}
                  </td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums text-foreground font-medium">
                    {ei ? formatHosts(ei.usableHosts) : '—'}
                  </td>
                  <td className="py-2 px-3">
                    {overlappingEntries.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {overlappingEntries.map((e) => {
                          const ov = computeOverlap(entry.cidr, e.cidr);
                          const tone = hueTone ?? HUE_TOKENS.amber;
                          return (
                            <span
                              key={e.id}
                              className={`inline-flex items-center gap-1 text-xs px-1.5 py-0.5 rounded-md border ${tone.bg} ${tone.border} ${tone.text}`}
                              title={ov ? `겹침 구간: ${ov.start} – ${ov.end} (${formatHosts(ov.size)} 주소)` : undefined}
                            >
                              <AlertTriangle className="w-2.5 h-2.5" />
                              <span className="font-medium">{e.label || e.cidr}</span>
                              {ov && (
                                <span className="font-mono tabular-nums text-muted-foreground">
                                  ({formatHosts(ov.size)})
                                </span>
                              )}
                            </span>
                          );
                        })}
                      </div>
                    ) : ei ? (
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                        <Check className="w-2.5 h-2.5" />
                        겹침 없음
                      </span>
                    ) : (
                      <span className="text-faint">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </DoubleScrollX>

      {/* Registered cluster overlap check — entry ↔ 클러스터 · 대역 페어로 표시 */}
      <ClusterOverlapSection
        failed={clustersFailed}
        error={clustersQ.error}
        onRetry={retryClusters}
        loaded={clustersLoaded}
        visibleCount={clusters.length}
        unparsed={clusterUnparsed}
        pairs={entryPairs}
        conflictTitle={`등록 클러스터 대역과 겹침 — ${entryPairs.length}건`}
        gridCls="grid grid-cols-1 md:grid-cols-2 gap-1.5"
      />
    </MacCard>
  );
}
