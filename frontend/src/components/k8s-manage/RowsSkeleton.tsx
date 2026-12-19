import { Skeleton } from '@/components/common';

/** 테이블 패널 로딩 자리표시 — 헤더 그리드 아래 행 skeleton (px-4 정렬 일치, 레이아웃 시프트 최소화). */
export function RowsSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div aria-busy="true" aria-label="불러오는 중">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="px-4 py-1.5 border-b border-border/40">
          <Skeleton height={12} width={`${55 + ((i * 13) % 35)}%`} />
        </div>
      ))}
    </div>
  );
}
