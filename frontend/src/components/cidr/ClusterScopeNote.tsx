import type { UnparsedValue } from './clusterCidr';

/** 클러스터 비교 범위 안내 — "보이는 클러스터 N개 기준" + 해석하지 못한 값 목록(정책 ⑤). */
export function ClusterScopeNote({ visibleCount, unparsed }: { visibleCount: number; unparsed: UnparsedValue[] }) {
  return (
    <div className="text-xs text-muted-foreground">
      <p>보이는 클러스터 {visibleCount}개 기준 · 노드·파드·서비스 CIDR 비교</p>
      {unparsed.length > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer text-status-warning">
            검사하지 못한 값 {unparsed.length}개
          </summary>
          <p className="mt-1">IPv4 CIDR(예: 10.0.0.0/16)만 비교합니다. IPv6·잘못된 형식은 제외됐습니다.</p>
          <ul className="mt-1 space-y-0.5">
            {unparsed.map((u, i) => (
              <li key={i}>
                {u.clusterName} · {u.band}: <span className="font-mono tabular-nums">{u.value}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
