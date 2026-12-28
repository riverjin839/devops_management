import { AlertTriangle, Check } from 'lucide-react';
import { ErrorState } from '@/components/common';
import type { UnparsedValue } from './clusterCidr';
import { ClusterScopeNote } from './ClusterScopeNote';
import { OverlapPair, type OverlapPairProps } from './OverlapPair';

export interface ClusterPair {
  key: string;
  leftLabel: string;
  leftCidr: string;
  rightLabel: string;
  rightCidr: string;
  hue?: OverlapPairProps['hue'];
}

export interface ClusterOverlapSectionProps {
  failed: boolean;
  error: unknown;
  onRetry: () => void;
  loaded: boolean;
  visibleCount: number;
  unparsed: UnparsedValue[];
  pairs: ClusterPair[];
  conflictTitle: string;
  gridCls: string;
}

/** 등록 클러스터 대역과의 겹침 영역 — 조회 실패는 빈 결과("겹침 없음")가 아니라 ErrorState 로 보인다. */
export function ClusterOverlapSection({
  failed, error, onRetry, loaded, visibleCount, unparsed, pairs, conflictTitle, gridCls,
}: ClusterOverlapSectionProps) {
  if (failed) {
    return (
      <div className="mt-3">
        <ErrorState
          compact
          error={error}
          title="클러스터 목록을 불러오지 못해 겹침을 검사하지 못했습니다"
          onRetry={onRetry}
        />
      </div>
    );
  }
  if (!loaded || visibleCount === 0) return null;
  return (
    <div className="mt-3 space-y-2">
      {pairs.length > 0 ? (
        <div>
          <p className="text-sm font-semibold text-status-warning inline-flex items-center gap-1.5 mb-2">
            <AlertTriangle className="w-3.5 h-3.5" />
            {conflictTitle}
          </p>
          <div className={gridCls}>
            {pairs.map((p) => (
              <OverlapPair
                key={p.key}
                leftLabel={p.leftLabel}
                leftCidr={p.leftCidr}
                rightLabel={p.rightLabel}
                rightCidr={p.rightCidr}
                hue={p.hue ?? 'amber'}
              />
            ))}
          </div>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground inline-flex items-center gap-1">
          <Check className="w-3 h-3" />
          등록 클러스터 대역과 겹침 없음
        </p>
      )}
      <ClusterScopeNote visibleCount={visibleCount} unparsed={unparsed} />
    </div>
  );
}
