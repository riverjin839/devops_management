import { SearchableSelect } from '@/components/common/SearchableSelect';
import { useAnalyzeNamespaces } from '@/hooks/useIncidentAnalysis';
import { NsRecentChips } from '@/components/k8s/NsRecentChips';
import { formatNumber } from '@/lib/utils';

interface Props {
  clusterId: string;
  value: string;
  onChange: (ns: string) => void;
  placeholder?: string;
  className?: string;
  clearable?: boolean;
  /** 바깥 <label htmlFor> 와 연결할 입력 id. */
  id?: string;
  /** true 면 선택 아래에 최근 선택 NS 칩을 보인다(`useNsSelection` 으로 저장되는 화면에서만 의미가 있다). */
  showRecent?: boolean;
}

/** 네임스페이스 단일 선택 — 텍스트 검색 + 리스트(콤보박스). analyzeApi 로 NS 목록 fetch.
 *  SearchableSelect 재사용. 여러 페이지에서 NS 선택 UI 통일용. */
export function NamespaceSingleSelect({ clusterId, value, onChange, placeholder = '네임스페이스 검색…', className, clearable, id, showRecent = false }: Props) {
  const nsQ = useAnalyzeNamespaces(clusterId);
  const select = (
    <SearchableSelect
      value={value}
      onChange={onChange}
      options={nsQ.data?.namespaces ?? []}
      getKey={(n) => n.name}
      getLabel={(n) => n.name + (typeof n.podCount === 'number' ? ` (${formatNumber(n.podCount)})` : '')}
      placeholder={placeholder}
      disabled={!clusterId || nsQ.isLoading}
      loading={nsQ.isLoading || (nsQ.isError && nsQ.isFetching)}
      // 조회 실패(kubeconfig·RBAC·타임아웃 502/504)를 "네임스페이스 없음"으로 보이지 않게 — D-188
      error={nsQ.isError ? nsQ.error : undefined}
      onRetry={() => { void nsQ.refetch(); }}
      emptyText="네임스페이스 없음"
      clearable={clearable}
      className={className}
      id={id}
    />
  );
  if (!showRecent) return select;
  return (
    <div className="flex flex-col gap-1">
      {select}
      <NsRecentChips clusterId={clusterId} selected={new Set(value ? [value] : [])} onPick={onChange} />
    </div>
  );
}
