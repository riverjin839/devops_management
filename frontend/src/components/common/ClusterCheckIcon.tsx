/* eslint-disable react-refresh/only-export-components */
import { clusterHref } from '@/lib/clusterHref';
import { Link } from 'react-router-dom';
import type { ClusterCheckLevel, ClusterCheckSummary } from '@/types';
import { StatusCircle, type StatusVariant } from './StatusBadge';

/**
 * 클러스터 상태 아이콘 — K8S 인스펙터 정기 실행 그룹의 최근 결과가 원천이다
 * (`GET /inspector/summary`, `useClusterCheckSummaries`). 글자 라벨 없이 같은 원을 색으로만 구분하고
 * (정상만 무채색 — DESIGN_SYSTEM §12.12), 누르면 그 클러스터의 정기 실행으로 간다.
 * 어떤 항목이 문제인지는 툴팁·스크린리더 이름에 담는다.
 */
const VARIANT: Record<ClusterCheckLevel, StatusVariant> = {
  healthy: 'healthy', warning: 'warning', critical: 'critical', none: 'neutral',
};

/** 툴팁·aria-label 문구 — 문제 항목 이름을 앞에서부터 3개까지. */
export function clusterCheckDescription(summary: ClusterCheckSummary | undefined): string {
  if (!summary || summary.status === 'none') return '점검 결과 없음 — 누르면 점검 탭';
  const { counts, problems } = summary;
  if (summary.status === 'healthy') return `점검 정상 (${counts.healthy}개 항목) — 누르면 점검 탭`;
  const names = problems.slice(0, 3).map((p) => p.name).join(', ');
  const more = problems.length > 3 ? ` 외 ${problems.length - 3}건` : '';
  const parts = [counts.critical ? `실패 ${counts.critical}` : '', counts.warning ? `경고 ${counts.warning}` : '']
    .filter(Boolean).join(' · ');
  return `점검 문제 ${problems.length}건(${parts}): ${names}${more} — 누르면 점검 탭에서 확인`;
}

export function clusterCheckHref(clusterId: string): string {
  return clusterHref(clusterId, 'inspector', '?scope=schedule');
}

export function ClusterCheckIcon({
  clusterId, summary, size = 'sm', onNavigate, className = '', role,
}: {
  clusterId: string;
  summary: ClusterCheckSummary | undefined;
  size?: 'sm' | 'md';
  /** 링크로 이동할 때(flyout 닫기 등). */
  onNavigate?: () => void;
  className?: string;
  /** flyout 메뉴 안에서는 `menuitem` — 키보드 내비게이션 대상이 되게(DESIGN_SYSTEM §12.8). */
  role?: 'menuitem';
}) {
  const level: ClusterCheckLevel = summary?.status ?? 'none';
  const label = clusterCheckDescription(summary);
  const box = size === 'md' ? 'w-7 h-7' : 'w-6 h-6';
  return (
    <Link
      to={clusterCheckHref(clusterId)}
      onClick={(e) => { e.stopPropagation(); onNavigate?.(); }}
      title={label}
      aria-label={label}
      role={role}
      className={`inline-flex items-center justify-center flex-shrink-0 rounded-xl ${box} hover:bg-secondary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${className}`}
    >
      <StatusCircle variant={VARIANT[level]} className={size === 'md' ? 'h-5 w-5' : undefined} />
    </Link>
  );
}
