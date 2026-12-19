import { useId, useState } from 'react';
import { X, Search, Loader2, AlertTriangle } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import type { Cluster } from '@/types';
import { clustersApi } from '@/services/api';
import { useModalA11y } from '@/components/common/useModalA11y';
import { SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { formatApiError, cn } from '@/lib/utils';
import { fieldClass } from '@/components/ui/input';

interface CiliumConfigModalProps {
  cluster: Cluster;
  onClose: () => void;
}

export function CiliumConfigModal({ cluster, onClose }: CiliumConfigModalProps) {
  const [search, setSearch] = useState('');
  const titleId = useId();
  const dialogRef = useModalA11y(true, onClose);
  const { data, isLoading, error } = useQuery({
    queryKey: ['cilium-config', cluster.id],
    queryFn: () => clustersApi.getCiliumConfig(cluster.id).then(r => r.data),
    staleTime: 1000 * 60,
  });

  const rawText = data?.live ?? data?.stored ?? '';
  // 「키: 값」 한 줄 = 시트 한 행(§12.12.4). 콜론이 없는 줄은 값 없이 키 칸에 그대로 둔다.
  const rows = rawText.split('\n').filter((l) => l.trim()).map((l) => {
    const i = l.indexOf(':');
    return i === -1 ? { key: l.trim(), value: '' } : { key: l.slice(0, i).trim(), value: l.slice(i + 1).trim().replace(/^"(.*)"$/, '$1') };
  });
  const q = search.trim().toLowerCase();
  const shown = q ? rows.filter((r) => r.key.toLowerCase().includes(q) || r.value.toLowerCase().includes(q)) : rows;
  const SOURCE_LABEL: Record<string, string> = { live: '실시간', stored: '저장본', masked: '숨김' };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId}
        className="relative bg-card border border-border rounded-md w-full max-w-4xl mx-4 shadow-2xl flex flex-col max-h-[80vh]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border flex-shrink-0">
          <div>
            <h2 id={titleId} className="text-sm font-semibold">Cilium 설정 — {cluster.name}</h2>
            {data && (
              <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span title={data.source === 'live' ? 'kubectl 로 cilium-config 를 바로 읽음' : data.source === 'stored' ? '마지막으로 저장된 설정' : undefined}>
                  {SOURCE_LABEL[data.source] ?? '없음'}
                </span>
                {rows.length > 0 && <span className="tabular-nums">{rows.length}개</span>}
                {data.error && (
                  <span className="inline-flex items-center gap-1 text-status-warning">
                    <AlertTriangle className="h-3 w-3" aria-hidden /> {data.error}
                  </span>
                )}
              </p>
            )}
          </div>
          <button onClick={onClose} title="닫기" aria-label="닫기" className="p-1.5 hover:bg-secondary rounded-xl text-muted-foreground hover:text-foreground transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 py-3 border-b border-border flex-shrink-0">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="검색"
              aria-label="설정 항목 검색"
              className={cn(fieldClass, 'w-full h-8 pl-8 pr-3 text-sm')}
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {isLoading ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="w-6 h-6 animate-spin text-primary" />
              <span className="ml-2 text-sm text-muted-foreground">kubectl로 Cilium 설정 조회 중…</span>
            </div>
          ) : error ? (
            <div className="text-sm py-4 text-center space-y-1">
              <p className="text-status-critical">조회에 실패했습니다.</p>
              {/* 페이지 수준 에러(formatApiError + 사유)와 일관 — 사유 없는 실패 문구는 복구 단서를 주지 않는다 */}
              <p className="text-xs text-muted-foreground">{formatApiError(error)}</p>
            </div>
          ) : !rawText ? (
            <p className="text-sm text-muted-foreground py-4 text-center">Cilium 설정 정보가 없습니다.</p>
          ) : shown.length ? (
            <table className="w-full border-collapse text-sm">
              <thead className="sticky top-0">
                <tr>
                  <th scope="col" className={cn(SHEET_TH, 'w-[45%]')}>키</th>
                  <th scope="col" className={SHEET_TH}>값</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.key} className="hover:bg-secondary/40">
                    <td className={cn(SHEET_TD, 'font-mono text-muted-foreground')}>{r.key}</td>
                    <td className={cn(SHEET_TD, 'break-all font-mono text-foreground')}>{r.value || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-sm text-muted-foreground py-4 text-center">검색 결과 없음</p>
          )}
        </div>
      </div>
    </div>
  );
}
