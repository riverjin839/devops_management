import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useNodeOverview } from '@/hooks/useNodeHub';
import { CIRCLE_ICON } from '@/components/common/StatusBadge';

interface ClusterProblem {
  key: string;
  text: string;
  action?: { to: string; label: string };
}

/** 클러스터 전체에 걸린 문제 — 지금은 K8S 연결 실패(kubeconfig 미등록·API 도달 불가)만. 노드 화면과 같은 조회(캐시 공유). */
function useClusterProblems(clusterId: string): ClusterProblem[] {
  const { data } = useNodeOverview(clusterId);
  const err = data?.k8sError;
  if (!err) return [];
  const noKubeconfig = /kubeconfig/i.test(err);
  return [{
    key: 'k8s',
    text: noKubeconfig ? 'kubeconfig 미등록 — K8S 노드 조회 불가' : `K8S 조회 실패 — ${err}`,
    action: noKubeconfig ? { to: '/cluster-manage', label: '등록' } : undefined,
  }];
}

/**
 * 허브 헤더의 클러스터 문제 배지(`⚠ N`) — 화면 가운데 띠 대신 클러스터 이름 옆에 작게 두고,
 * 마우스를 올리거나 누르면 문제 목록과 바로 가는 버튼이 열린다. 문제가 없으면 아무것도 그리지 않는다.
 */
export function HubClusterProblems({ clusterId }: { clusterId: string }) {
  const problems = useClusterProblems(clusterId);
  const [pinned, setPinned] = useState(false);
  const ref = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    if (!pinned) return;
    const onDown = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setPinned(false); };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [pinned]);
  if (problems.length === 0) return null;
  const label = `클러스터 문제 ${problems.length}건`;
  return (
    <span ref={ref} className="group relative inline-flex">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={pinned}
        aria-label={label}
        title={label}
        onClick={() => setPinned((v) => !v)}
        className="inline-flex h-6 items-center gap-1 rounded-full border border-status-warning/40 bg-status-warning/15 px-2 text-xs font-semibold text-status-warning focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <CIRCLE_ICON.warning className="h-3.5 w-3.5" />
        {problems.length}
      </button>
      <span
        role="dialog"
        aria-label="클러스터 문제"
        className={cn(
          'absolute left-0 top-full z-40 mt-1.5 w-max max-w-[min(440px,calc(100vw-2rem))] rounded-xl border border-border bg-popover p-2 text-popover-foreground shadow-lg',
          'invisible opacity-0 transition-opacity group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100',
          pinned && 'visible opacity-100',
        )}
      >
        <span className="absolute inset-x-0 -top-2 h-2" aria-hidden="true" />
        {problems.map((p) => (
          <span key={p.key} className="flex items-center gap-2.5 px-1 py-0.5 text-sm">
            <AlertTriangle className="h-4 w-4 shrink-0 text-status-warning" aria-hidden="true" />
            <span className="min-w-0 flex-1">{p.text}</span>
            {p.action && (
              <Link to={p.action.to} className="inline-flex h-7 shrink-0 items-center rounded-xl border border-border bg-card px-3 text-xs text-foreground hover:bg-secondary">
                {p.action.label}
              </Link>
            )}
          </span>
        ))}
      </span>
    </span>
  );
}
