import { AlertTriangle, Check, ExternalLink, X } from 'lucide-react';
import { ErrorState } from '@/components/common';
import { MacCard } from '@/components/ui/MacCard';
import { fieldClass } from '@/components/ui/input';
import type { useCanOperate } from '@/hooks/useCanOperate';
import { cn } from '@/lib/utils';
import type { Cluster } from '@/types';
import type { CidrInfo } from './cidrMath';
import { CLUSTER_CIDR_FIELDS, type ClusterCidrField, type ClusterRange, type UnparsedValue } from './clusterCidr';
import { ClusterScopeNote } from './ClusterScopeNote';
import { OverlapPair } from './OverlapPair';

/** 클러스터에 적용 — DB 메타 저장(폼 저장)이라 §12.9.1 실행 로그 대상이 아니다 */
export function ApplyToClusterCard({
  info, curCidr, clusters, clustersFailed, clustersQ, retryClusters, clusterUnparsed,
  applyClusterId, setApplyClusterId, applyFieldKey, setApplyFieldKey, applyField, applyCurrentValue,
  applyConflicts, applyDone, setApplyDone, applyError, setApplyError, handleApplyClick, updateCluster,
  canOperate, operateHint, withHint, ariaWithHint,
}: {
  info: CidrInfo;
  curCidr: string;
  clusters: Cluster[];
  clustersFailed: boolean;
  clustersQ: { error: unknown };
  retryClusters: () => void;
  clusterUnparsed: UnparsedValue[];
  applyClusterId: string;
  setApplyClusterId: (v: string) => void;
  applyFieldKey: ClusterCidrField;
  setApplyFieldKey: (v: ClusterCidrField) => void;
  applyField: (typeof CLUSTER_CIDR_FIELDS)[number];
  applyCurrentValue: string;
  applyConflicts: ClusterRange[];
  applyDone: string | null;
  setApplyDone: (v: string | null) => void;
  applyError: string | null;
  setApplyError: (v: string | null) => void;
  handleApplyClick: () => void;
  updateCluster: { isPending: boolean };
  canOperate: boolean;
  operateHint: string | undefined;
  withHint: ReturnType<typeof useCanOperate>['withHint'];
  ariaWithHint: ReturnType<typeof useCanOperate>['ariaWithHint'];
}) {
  return (
    <MacCard title="클러스터에 적용">
      {clustersFailed ? (
        <ErrorState
          compact
          error={clustersQ.error}
          title="클러스터 목록을 불러오지 못했습니다"
          onRetry={retryClusters}
        />
      ) : (
        <>
          <p className="text-xs text-muted-foreground mb-3 inline-flex items-center gap-1.5">
            <ExternalLink className="w-3 h-3" />
            계산된 네트워크 CIDR을 클러스터 메타정보에 저장
          </p>

          <div className="space-y-2">
            <label
              htmlFor="cidr-apply-cluster-select"
              className="block text-xs font-medium text-muted-foreground"
            >
              대상 클러스터
            </label>
            {/* 정책 ⑥: 계산 도구의 "적용 대상" 폼 필드 — ClusterSidebar 규칙 예외 */}
            <select
              id="cidr-apply-cluster-select"
              value={applyClusterId}
              onChange={(e) => { setApplyClusterId(e.target.value); setApplyDone(null); }}
              className={cn(fieldClass, 'w-full h-8 px-3 text-sm')}
            >
              <option value="">— 클러스터 선택 —</option>
              {clusters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}{c[applyFieldKey] ? ` (현재: ${c[applyFieldKey]})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="mt-3 space-y-2">
            <span id="cidr-apply-field-label" className="block text-xs font-medium text-muted-foreground">
              대상 필드
            </span>
            <div role="group" aria-labelledby="cidr-apply-field-label" className="grid grid-cols-3 gap-1.5">
              {CLUSTER_CIDR_FIELDS.map((f) => {
                const active = f.key === applyFieldKey;
                return (
                  <button
                    key={f.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => { setApplyFieldKey(f.key); setApplyDone(null); }}
                    className={`inline-flex items-center h-7 px-2 text-xs font-medium rounded-xl border transition-colors ${
                      active
                        ? 'bg-primary/10 border-primary/40 text-foreground'
                        : 'bg-secondary border-border text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Preview of what will be saved */}
          {applyClusterId && (
            <div className="mt-3 p-3 bg-secondary/40 border border-border rounded-md">
              <div className="text-xs font-medium text-muted-foreground mb-2">
                저장될 값
              </div>
              <dl className="space-y-1 text-sm">
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">{applyField.label}</dt>
                  <dd className="font-mono tabular-nums text-foreground truncate">{curCidr}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">첫 호스트</dt>
                  <dd className="font-mono tabular-nums text-foreground truncate">{info.firstHost}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">마지막 호스트</dt>
                  <dd className="font-mono tabular-nums text-foreground truncate">{info.lastHost}</dd>
                </div>
                <div className="flex justify-between gap-2 pt-1 border-t border-border/60">
                  <dt className="text-muted-foreground">현재 값</dt>
                  <dd className="font-mono tabular-nums text-muted-foreground truncate">
                    {applyCurrentValue || '없음'}
                  </dd>
                </div>
              </dl>
            </div>
          )}

          <button
            type="button"
            onClick={handleApplyClick}
            disabled={!applyClusterId || updateCluster.isPending || !canOperate}
            title={withHint(applyClusterId ? `${applyField.label}에 적용` : '대상 클러스터를 먼저 고르세요')}
            aria-label={ariaWithHint('클러스터에 적용')}
            className="mt-3 w-full px-4 py-2 text-sm font-medium bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-1.5"
          >
            {updateCluster.isPending ? '적용 중…' : '클러스터에 적용'}
          </button>
          {applyClusterId && operateHint && (
            <p className="mt-1.5 text-xs text-muted-foreground">{operateHint}</p>
          )}

          {applyDone && (
            <p className="mt-2 text-sm text-status-healthy inline-flex items-center gap-1" role="status">
              <Check className="w-3 h-3" /> {applyDone}
            </p>
          )}
          {applyError && (
            <div
              role="alert"
              className="mt-2 flex items-start gap-1.5 px-2.5 py-2 text-sm text-status-critical bg-status-critical/10 border border-status-critical/30 rounded-md"
            >
              <AlertTriangle className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
              <span className="flex-1 min-w-0 whitespace-pre-line break-words">
                저장 실패: {applyError}
              </span>
              <button
                type="button"
                onClick={() => setApplyError(null)}
                className="p-0.5 rounded-xl hover:bg-status-critical/10 flex-shrink-0"
                title="닫기"
                aria-label="오류 닫기"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {applyClusterId && applyConflicts.length > 0 && (
            <div className="mt-3">
              <p className="text-xs font-semibold text-status-warning inline-flex items-center gap-1.5 mb-1.5">
                <AlertTriangle className="w-3 h-3" />
                기존 대역과 겹침 — {applyConflicts.length}건
              </p>
              <div className="space-y-1.5">
                {applyConflicts.map((r, i) => (
                  <OverlapPair
                    key={`${r.clusterId}-${r.field}-${i}`}
                    leftLabel="저장 예정"
                    leftCidr={curCidr}
                    rightLabel={`${r.clusterName} · ${r.band}`}
                    rightCidr={r.cidr}
                    hue="amber"
                  />
                ))}
              </div>
            </div>
          )}

          <div className="mt-3">
            <ClusterScopeNote visibleCount={clusters.length} unparsed={clusterUnparsed} />
          </div>
        </>
      )}
    </MacCard>
  );
}
