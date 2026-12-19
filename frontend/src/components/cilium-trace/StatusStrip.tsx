import { ErrorState, Skeleton } from '@/components/common';
import type { CiliumStatus } from './api';

// ── Status strip ────────────────────────────────────────────────────────────

interface StatusStripProps {
  status?: CiliumStatus;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  agentCount: number;
}

/**
 * 상태 줄 — 콘솔 화면이라 KPI 타일 행이 아니라 한 줄 정의 목록(§12.12-2, D-179 ④).
 * 정상 값은 중립색, 미설치·미가용만 `status-warning`. 조회 실패는 줄을 숨기지 않고 사유를 보여준다(D-173).
 */
export function StatusStrip({ status, loading, error, onRetry, agentCount }: StatusStripProps) {
  if (loading) {
    return <Skeleton className="block w-full h-6 rounded-md" />;
  }
  if (error) {
    return <ErrorState compact error={error} title="Cilium 상태를 불러오지 못했습니다" onRetry={onRetry} />;
  }
  if (!status) return null;
  if (status.error) {
    return (
      <ErrorState
        compact
        error={new Error(status.error)}
        title="Cilium 상태 점검 중 문제가 발생했습니다"
        onRetry={onRetry}
      />
    );
  }
  const warn = 'text-status-warning';
  const items: { label: string; value: string; hint?: string; bad?: boolean }[] = [
    {
      label: 'Cilium',
      value: status.ciliumInstalled ? '설치됨' : '미설치',
      hint: status.ciliumVersion ?? undefined,
      bad: !status.ciliumInstalled,
    },
    { label: '에이전트 파드', value: String(agentCount), hint: status.namespace },
    {
      label: 'Hubble Relay',
      value: status.hubbleRelayError ? '확인 실패' : status.hubbleRelayInstalled ? '활성' : '없음 (설치 필요)',
      hint: status.hubbleRelayError ? status.hubbleRelayError : status.hubbleRelayInstalled ? 'svc/hubble-relay' : undefined,
      bad: !status.hubbleRelayInstalled,
    },
    {
      label: '추적 가용성',
      value: status.ciliumInstalled ? (status.hubbleRelayInstalled ? 'BPF + Hubble' : 'BPF 만') : '미가용',
      bad: !status.ciliumInstalled,
    },
  ];
  return (
    <dl className="flex flex-wrap items-baseline gap-x-6 gap-y-1 text-sm">
      {items.map((it) => (
        <div key={it.label} className="flex items-baseline gap-1.5 min-w-0">
          <dt className="text-muted-foreground">{it.label}</dt>
          <dd className={`font-medium ${it.bad ? warn : 'text-foreground'}`}>
            {it.value}
            {it.hint && <span className="ml-1 text-xs font-normal text-muted-foreground font-mono">{it.hint}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}
