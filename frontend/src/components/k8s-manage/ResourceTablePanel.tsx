import { useMemo, useRef, useState } from 'react';
import { Trash2, RotateCw, Scaling, Pencil, Search, RefreshCw, ArrowDownWideNarrow } from 'lucide-react';
import { Virtuoso } from 'react-virtuoso';
import { useQuery } from '@tanstack/react-query';
import { MacCard } from '@/components/ui/MacCard';
import { EmptyState } from '@/components/common';
import { MiddleTruncate } from '@/components/common/MiddleTruncate';
import { RoleGate } from '@/components/auth/RoleGate';
import { k8sResourcesApi } from '@/services/api';
import { NamespaceMultiSelect } from '@/components/k8s/NamespaceMultiSelect';
import { ColumnToggle } from '@/components/k8s/ColumnToggle';
import { NsQuotaCell } from './NsQuotaCell';
import { useColumnPrefs } from '@/hooks/useColumnPrefs';
import type { K8sResourceRow, K8sResourceCapability, K8sNamespaceQuotaRow } from '@/types';
import { fieldClass } from '@/components/ui/input';
import { cn, formatNumber } from '@/lib/utils';
import { age, errMsg } from './k8sManageHelpers';
import { RowsSkeleton } from './RowsSkeleton';
import { IconBtn } from './IconBtn';
import { SHEET_HEAD } from '@/components/ui/sheet';

// ── 리소스 테이블 패널 ────────────────────────────────────────────────────────
export interface ResourceTablePanelProps {
  clusterId: string;
  kind: string;
  caps?: K8sResourceCapability;
  selectedNs: Set<string>;
  setSelectedNs: (s: Set<string>) => void;
  search: string;
  setSearch: (v: string) => void;
  onOpenDetail: (row: K8sResourceRow, editable: boolean) => void;
  onScale: (kind: string, ns: string, name: string) => void;
  onRestart: (kind: string, ns: string, name: string) => void;
  onDelete: (kind: string, ns: string, name: string) => void;
  onCordon: (name: string, unschedulable: boolean) => void;
  onDrain: (name: string) => void;
  onTerminal: (ns: string, name: string) => void;
  /** NS 대시보드처럼 네임스페이스가 이미 상위에서 고정된 곳에 임베드할 때 내장 선택기를 숨긴다. */
  hideNsSelector?: boolean;
  /** 카드 제목 — 기본은 kind 그대로. NS 대시보드가 한국어 종류명을 넘긴다. */
  title?: string;
}

export function ResourceTablePanel(p: ResourceTablePanelProps) {
  const { clusterId, kind, caps, selectedNs, setSelectedNs, search, setSearch } = p;
  const isNamespaced = caps?.namespaced ?? true;
  // 단일 선택이면 서버에서 정확히 필터, 다중/전체면 전체 조회 후 클라이언트 필터
  const nsArr = useMemo(() => [...selectedNs], [selectedNs]);
  const serverNs = isNamespaced && nsArr.length === 1 ? nsArr[0] : undefined;

  // 수동 새로고침만 서버 목록 캐시를 건너뛴다(자동 재조회·탭 전환은 캐시 사용).
  const forceRef = useRef(false);
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['k8s-mng-list', clusterId, kind, serverNs ?? (nsArr.length > 1 ? 'multi' : 'all')],
    queryFn: async () => {
      const refresh = forceRef.current;
      forceRef.current = false;
      return (await k8sResourcesApi.list(clusterId, kind, serverNs, refresh)).data;
    },
    enabled: !!clusterId,
  });
  // Namespaces 목록 전용 — NS 별 ResourceQuota 사용/한도(전 NS quota 1회 조회). 실패해도 목록은 그대로 보인다.
  const isNsList = kind === 'namespaces';
  const quotaForceRef = useRef(false);
  const quotaQ = useQuery({
    queryKey: ['k8s-mng-ns-quotas', clusterId],
    queryFn: async () => {
      const refresh = quotaForceRef.current;
      quotaForceRef.current = false;
      return (await k8sResourcesApi.namespaceQuotas(clusterId, refresh)).data;
    },
    enabled: !!clusterId && isNsList,
  });
  const quotaByNs = useMemo(() => {
    const m = new Map<string, K8sNamespaceQuotaRow>();
    for (const r of quotaQ.data?.items ?? []) m.set(r.namespace, r);
    return m;
  }, [quotaQ.data]);
  const [sortByQuota, setSortByQuota] = useState(false);

  const forceRefetch = () => {
    forceRef.current = true;
    void refetch();
    if (isNsList) {
      quotaForceRef.current = true;
      void quotaQ.refetch();
    }
  };

  const filtered = useMemo(() => {
    let list = data?.items ?? [];
    if (isNamespaced && selectedNs.size > 1) list = list.filter((r) => r.namespace && selectedNs.has(r.namespace));
    const q = search.trim().toLowerCase();
    if (q) list = list.filter((r) => `${r.name} ${r.namespace ?? ''} ${r.summary} ${Object.values(r.cols ?? {}).join(' ')}`.toLowerCase().includes(q));
    if (isNsList && sortByQuota) {
      list = [...list].sort((a, b) => (quotaByNs.get(b.name)?.maxRatio ?? -1) - (quotaByNs.get(a.name)?.maxRatio ?? -1));
    }
    return list;
  }, [data, search, selectedNs, isNamespaced, isNsList, sortByQuota, quotaByNs]);

  // Quota 열은 `quota:<자원>` 키로 일반 열 뒤에 붙인다 — 같은 ColumnToggle 로 숨길 수 있다.
  const quotaColumns = useMemo(
    () => (isNsList ? (quotaQ.data?.resources ?? []).map((c) => ({ key: `quota:${c.key}`, label: c.label, res: c.key })) : []),
    [isNsList, quotaQ.data],
  );
  const allColumns = useMemo(
    () => [...(data?.columns ?? []), ...quotaColumns.map(({ key, label }) => ({ key, label }))],
    [data, quotaColumns],
  );
  const { hidden, toggle } = useColumnPrefs(kind);
  const columns = allColumns.filter((c) => !hidden.has(c.key) && !c.key.startsWith('quota:'));
  const visibleQuotaCols = quotaColumns.filter((c) => !hidden.has(c.key));
  const useSummary = (data?.columns ?? []).length === 0;
  const gridTemplate = [
    'minmax(160px,1.6fr)',
    isNamespaced ? '130px' : '',
    ...(useSummary ? ['minmax(120px,1.5fr)'] : columns.map(() => 'minmax(70px,1fr)')),
    ...visibleQuotaCols.map(() => 'minmax(118px,1fr)'),
    '60px',
    '170px',
  ].filter(Boolean).join(' ');

  return (
    <MacCard
      title={p.title ?? kind}
      bodyPadding="p-0"
      actions={<>
        {isNamespaced && !p.hideNsSelector && (
          <NamespaceMultiSelect clusterId={clusterId} selected={selectedNs} onChange={setSelectedNs} />
        )}
        <div className="relative">
          <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="이름/요약 검색"
            className={cn(fieldClass, 'h-7 pl-7 pr-2 text-sm w-48')}
          />
        </div>
        {isNsList && (
          <button
            onClick={() => setSortByQuota((v) => !v)}
            title={sortByQuota ? 'Quota 사용률 정렬 해제(이름순)' : 'Quota 사용률 높은 순으로 정렬'}
            aria-label="Quota 사용률 높은 순으로 정렬"
            aria-pressed={sortByQuota}
            className={`p-1.5 rounded-lg hover:bg-secondary ${sortByQuota ? 'text-primary bg-secondary' : 'text-muted-foreground'}`}
          >
            <ArrowDownWideNarrow className="w-3.5 h-3.5" />
          </button>
        )}
        <ColumnToggle columns={allColumns} hidden={hidden} onToggle={toggle} />
        <button onClick={forceRefetch} title="새로고침" aria-label="새로고침" className="p-1.5 rounded-lg hover:bg-secondary text-muted-foreground">
          <RefreshCw className={`w-3.5 h-3.5 ${isFetching || quotaQ.isFetching ? 'animate-spin' : ''}`} />
        </button>
      </>}
    >

      <div className="overflow-x-auto">
      <div className="min-w-[760px]">
      <div className={cn('grid gap-2 px-4 py-1.5', SHEET_HEAD)} style={{ gridTemplateColumns: gridTemplate }}>
        <span>이름</span>
        {isNamespaced && <span>네임스페이스</span>}
        {useSummary ? <span>요약</span> : columns.map((c) => <span key={c.key} className="truncate">{c.label}</span>)}
        {visibleQuotaCols.map((c) => <span key={c.key} className="truncate" title={`ResourceQuota ${c.label} — 사용 / 한도`}>{c.label}</span>)}
        <span className="text-right">Age</span>
        <span className="text-right pr-2">동작</span>
      </div>

      {isLoading ? (
        <RowsSkeleton rows={8} />
      ) : isError ? (
        <div className="p-6 text-sm text-status-critical">조회 실패: {errMsg(error)}</div>
      ) : filtered.length === 0 ? (
        <EmptyState compact title="표시할 리소스가 없습니다." description="네임스페이스 필터나 검색어를 바꿔 보세요." />
      ) : (
        <Virtuoso
          style={{ height: '64vh' }}
          data={filtered}
          itemContent={(_i, r) => {
            const ns = r.namespace || '-';
            return (
              <div className="grid gap-2 px-4 py-1.5 text-sm border-b border-border/40 hover:bg-row-hover items-center" style={{ gridTemplateColumns: gridTemplate }}>
                <button onClick={() => p.onOpenDetail(r, !!caps?.editable)} className="min-w-0 font-medium text-left hover:text-primary"><MiddleTruncate text={r.name} /></button>
                {isNamespaced && <span className="truncate text-muted-foreground">{r.namespace ?? '—'}</span>}
                {useSummary ? (
                  <span className="truncate text-muted-foreground">{r.summary}</span>
                ) : (
                  columns.map((c) => (
                    <span key={c.key} className="truncate text-muted-foreground" title={r.cols?.[c.key] ?? ''}>{r.cols?.[c.key] ?? '—'}</span>
                  ))
                )}
                {visibleQuotaCols.map((c) => (
                  <NsQuotaCell key={c.key} label={c.label} cell={quotaByNs.get(r.name)?.cells[c.res]} />
                ))}
                <span className="text-right text-muted-foreground tabular-nums">{age(r.ageSeconds)}</span>
                <div className="flex items-center justify-end gap-1">
                  <RoleGate allow={['admin', 'operator']}>
                    {caps?.scalable && (
                      <IconBtn title="scale" onClick={() => p.onScale(kind, ns, r.name)}><Scaling className="w-3.5 h-3.5" /></IconBtn>
                    )}
                    {caps?.restartable && (
                      <IconBtn title="restart" onClick={() => p.onRestart(kind, ns, r.name)}><RotateCw className="w-3.5 h-3.5" /></IconBtn>
                    )}
                    {caps?.editable && (
                      <IconBtn title="YAML 편집" onClick={() => p.onOpenDetail(r, true)}><Pencil className="w-3.5 h-3.5" /></IconBtn>
                    )}
                    {caps?.deletable && (
                      <IconBtn title="삭제" danger onClick={() => p.onDelete(kind, ns, r.name)}><Trash2 className="w-3.5 h-3.5" /></IconBtn>
                    )}
                  </RoleGate>
                </div>
              </div>
            );
          }}
        />
      )}
      </div>
      </div>
      <div className="px-4 py-1.5 text-xs text-muted-foreground border-t border-border">
        {formatNumber(filtered.length)}개 표시{data?.truncated ? ' · 1,000개 초과(잘림) — 네임스페이스 필터 권장' : ''} · 이름 클릭 시 상세/YAML
        {isNsList && (
          quotaQ.isError ? <span className="text-status-warning"> · Quota 조회 실패: {errMsg(quotaQ.error)}</span>
          : quotaQ.data ? <> · Quota 있는 NS {formatNumber(quotaQ.data.items.length)}개 (사용 / 한도, 80% 이상 경고 · 100% 이상 위험){quotaQ.data.truncated ? ' · quota 목록 잘림' : ''}</>
          : quotaQ.isLoading ? ' · Quota 불러오는 중…' : null
        )}
      </div>
    </MacCard>
  );
}
