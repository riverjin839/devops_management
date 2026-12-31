import { CLUSTER_BASE } from '@/lib/clusterHref';
import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ScrollText, Trash2, Terminal, Search, RefreshCw } from 'lucide-react';
import { Virtuoso } from 'react-virtuoso';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { MacCard } from '@/components/ui/MacCard';
import { EmptyState } from '@/components/common';
import { RoleGate } from '@/components/auth/RoleGate';
import { k8sResourcesApi } from '@/services/api';
import { NamespaceMultiSelect } from '@/components/k8s/NamespaceMultiSelect';
import { ColumnToggle } from '@/components/k8s/ColumnToggle';
import { useColumnPrefs } from '@/hooks/useColumnPrefs';
import { metaColumnLabel, metaColumnTitle, useMetaColumns } from '@/hooks/useMetaColumns';
import type { K8sResourceCapability, K8sPodRichRow } from '@/types';
import { fieldClass } from '@/components/ui/input';
import { cn, formatNumber } from '@/lib/utils';
import { CIRCLE_ICON } from '@/components/common/StatusBadge';
import { CELL_BG, STATUS_TEXT, CELL_LABEL, age, errMsg, keepOnMetaChange, metaValue } from './k8sManageHelpers';
import { MetaColumnDialog } from './MetaColumnDialog';
import { RowsSkeleton } from './RowsSkeleton';
import { IconBtn } from './IconBtn';
import { SHEET_HEAD } from '@/components/ui/sheet';

// ── Pods 패널 (Lens 식 컬럼 + 색표현) ─────────────────────────────────────────
export interface PodsPanelProps {
  clusterId: string;
  caps?: K8sResourceCapability;
  selectedNs: Set<string>;
  setSelectedNs: (s: Set<string>) => void;
  search: string;
  setSearch: (v: string) => void;
  onOpenDetail: (row: K8sPodRichRow) => void;
  onDelete: (kind: string, ns: string, name: string) => void;
  onTerminal: (ns: string, name: string) => void;
  hideNsSelector?: boolean;
  /** 카드 제목 — 기본 "파드". */
  title?: string;
}
/** 파드 목록 페이지 크기 — 첫 화면을 빨리 띄우고 나머지는 스크롤 시 continue 토큰으로 이어 받는다. */
const POD_PAGE_SIZE = 200;

export function PodsPanel(p: PodsPanelProps) {
  const { clusterId, selectedNs, setSelectedNs, search, setSearch } = p;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const nsArr = useMemo(() => [...selectedNs], [selectedNs]);
  const serverNs = nsArr.length === 1 ? nsArr[0] : undefined;
  // 'paged' 구분자: 무한 스크롤 캐시(pages 배열)는 NamespaceDashboardPanel 의 일반 목록 캐시와
  // 모양이 달라 같은 키를 쓰면 안 된다. 'k8s-mng-list' 접두사는 유지해 쓰기 후 무효화(reloadList)는 그대로.
  const { columns: metaCols, toggle: toggleMeta } = useMetaColumns('pods');
  const [customizing, setCustomizing] = useState(false);
  const baseKey = useMemo(
    () => ['k8s-mng-list', clusterId, 'pods', 'paged', serverNs ?? (nsArr.length > 1 ? 'multi' : 'all')],
    [clusterId, serverNs, nsArr.length],
  );
  const podsKey = [...baseKey, ...metaCols];
  const forceRef = useRef(false);
  const {
    data, isLoading, isError, error, isFetching, fetchNextPage, hasNextPage, isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: podsKey,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) => {
      // 수동 새로고침은 첫 페이지만 서버 캐시를 건너뛴다(이어지는 페이지는 새 토큰으로 조회).
      const refresh = !pageParam && forceRef.current;
      if (!pageParam) forceRef.current = false;
      return (await k8sResourcesApi.richPods(clusterId, serverNs, { refresh, limit: POD_PAGE_SIZE, cont: pageParam, meta: metaCols })).data;
    },
    getNextPageParam: (last) => last.continueToken ?? undefined,
    placeholderData: keepOnMetaChange(baseKey),
    enabled: !!clusterId,
  });
  // 새로고침: 쌓인 페이지를 버리고 첫 페이지부터(옛 continue 토큰 재사용 방지 — 410 만료 복구도 이 경로)
  const forceRefetch = () => {
    forceRef.current = true;
    void queryClient.resetQueries({ queryKey: podsKey, exact: true });
  };
  const loadMore = () => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
  };
  const pages = data?.pages;
  const allItems = useMemo(() => (pages ?? []).flatMap((pg) => pg.items), [pages]);
  const lastPage = pages?.[pages.length - 1];
  const metricsAvailable = pages?.[0]?.metricsAvailable;
  const estimatedTotal = lastPage?.remainingCount != null ? allItems.length + lastPage.remainingCount : null;
  const filtered = useMemo(() => {
    let list = allItems;
    if (selectedNs.size > 1) list = list.filter((r) => r.namespace && selectedNs.has(r.namespace));
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter((r) => `${r.name} ${r.namespace ?? ''} ${r.phase} ${r.node ?? ''} ${r.controlledBy ?? ''} ${(r.meta ?? []).join(' ')}`.toLowerCase().includes(q));
  }, [allItems, search, selectedNs]);

  // 토글 가능 컬럼 (이름/상태/동작은 항상 표시)
  const PODS_TOGGLE_COLS: { key: string; label: string; width: string }[] = [
    { key: 'namespace', label: '네임스페이스', width: '110px' },
    { key: 'containers', label: '컨테이너', width: '90px' },
    { key: 'restarts', label: '재시작', width: '56px' },
    { key: 'cpu', label: 'CPU', width: '64px' },
    { key: 'mem', label: 'MEM', width: '70px' },
    { key: 'controlledBy', label: 'Controlled By', width: 'minmax(80px,1fr)' },
    { key: 'node', label: '노드', width: '110px' },
    { key: 'qos', label: 'QoS', width: '72px' },
    { key: 'age', label: 'Age', width: '50px' },
  ];
  const { hidden, toggle, isHidden } = useColumnPrefs('pods');
  const visibleCols = PODS_TOGGLE_COLS.filter((c) => !hidden.has(c.key));
  const gridStyle = {
    gridTemplateColumns: ['minmax(160px,1.6fr)', ...visibleCols.map((c) => c.width), ...metaCols.map(() => 'minmax(80px,1fr)'), '110px', '110px'].join(' '),
  };

  return (
    <MacCard
      title={p.title ?? '파드'}
      bodyPadding="p-0"
      actions={<>
        {!p.hideNsSelector && (
          <NamespaceMultiSelect clusterId={clusterId} selected={selectedNs} onChange={setSelectedNs} />
        )}
        <div className="relative">
          <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="이름/노드/소유자 검색"
            className={cn(fieldClass, 'h-7 pl-7 pr-2 text-sm w-52')} />
        </div>
        <ColumnToggle columns={PODS_TOGGLE_COLS} hidden={hidden} onToggle={toggle} onCustomize={() => setCustomizing(true)} />
        <button onClick={forceRefetch} title="새로고침" aria-label="새로고침" className="p-1.5 rounded-lg hover:bg-secondary text-muted-foreground">
          <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
        </button>
      </>}
    >
      <div className="overflow-x-auto">
      <div style={{ minWidth: 900 + metaCols.length * 88 }}>
      <div className={cn('grid gap-2 px-4 py-1.5', SHEET_HEAD)} style={gridStyle}>
        <span>이름</span>
        {visibleCols.map((c) => <span key={c.key} className={c.key === 'age' ? 'text-right' : ''}>{c.label}</span>)}
        {metaCols.map((c) => <span key={c} className="truncate" title={metaColumnTitle(c)}>{metaColumnLabel(c)}</span>)}
        <span>상태</span><span className="text-right pr-2">동작</span>
      </div>
      {isLoading ? (
        <RowsSkeleton rows={8} />
      ) : isError ? (
        <div className="p-6 text-sm text-status-critical">조회 실패: {errMsg(error)}</div>
      ) : filtered.length === 0 ? (
        <EmptyState compact title="표시할 파드가 없습니다." description="네임스페이스 필터나 검색어를 바꿔 보세요." />
      ) : (
        <Virtuoso
          style={{ height: '64vh' }}
          data={filtered}
          endReached={loadMore}
          itemContent={(_i, r) => {
            const ns = r.namespace || '-';
            return (
              <div className="grid gap-2 px-4 py-1.5 text-sm border-b border-border/40 hover:bg-row-hover items-center" style={gridStyle}>
                <button onClick={() => p.onOpenDetail(r)} className="truncate font-medium text-left hover:text-primary">{r.name}</button>
                {!isHidden('namespace') && <span className="truncate text-muted-foreground">{r.namespace ?? '—'}</span>}
                {!isHidden('containers') && (
                  <span className="flex items-center gap-0.5" title={r.containers.map((c) => `${c.name}: ${c.state}${c.reason ? ` (${c.reason})` : ''}`).join('\n')}>
                    {r.containers.slice(0, 12).map((c, j) => (
                      <span
                        key={j}
                        role="img"
                        aria-label={`${c.name}: ${CELL_LABEL[c.color]}${c.reason ? ` (${c.reason})` : ''}`}
                        className={`w-2.5 h-2.5 rounded ${CELL_BG[c.color]}`}
                      />
                    ))}
                    <span className="ml-1 text-xs text-muted-foreground tabular-nums">{r.ready}</span>
                  </span>
                )}
                {!isHidden('restarts') && <span className={`tabular-nums ${r.restarts > 0 ? 'text-status-warning font-medium' : 'text-muted-foreground'}`}>{formatNumber(r.restarts)}</span>}
                {!isHidden('cpu') && <span className="truncate text-muted-foreground tabular-nums">{r.cpuUsage ?? '—'}</span>}
                {!isHidden('mem') && <span className="truncate text-muted-foreground tabular-nums">{r.memUsage ?? '—'}</span>}
                {!isHidden('controlledBy') && <span className="truncate text-muted-foreground" title={r.controlledBy ?? ''}>{r.controlledBy ?? '—'}</span>}
                {!isHidden('node') && <span className="truncate text-muted-foreground" title={r.node ?? ''}>{r.node ?? '—'}</span>}
                {!isHidden('qos') && <span className="truncate text-muted-foreground">{r.qos ?? '—'}</span>}
                {!isHidden('age') && <span className="text-right text-muted-foreground tabular-nums">{age(r.ageSeconds)}</span>}
                {metaCols.map((c) => {
                  const v = metaValue(r, pages?.[0]?.metaColumns, c);
                  return <span key={c} className="truncate text-muted-foreground" title={v ?? ''}>{v ?? '—'}</span>;
                })}
                <span className={`truncate font-medium ${STATUS_TEXT[r.statusColor]}`} title={r.phase}>
                  <span className={`inline-block w-1.5 h-1.5 rounded-full mr-1 ${CELL_BG[r.statusColor]}`} />{r.phase}
                </span>
                <div className="flex items-center justify-end gap-1">
                  {(r.warningCount ?? 0) > 0 && (
                    <span title={`Warning 이벤트 ${formatNumber(r.warningCount)}건${r.warningReason ? ` · 최신: ${r.warningReason}` : ''}`}>
                      <CIRCLE_ICON.warning className="w-3.5 h-3.5" />
                    </span>
                  )}
                  <IconBtn
                    title="로그"
                    onClick={() => navigate(`${CLUSTER_BASE}/${clusterId}/logs?namespace=${encodeURIComponent(ns)}&pod=${encodeURIComponent(r.name)}`)}
                  >
                    <ScrollText className="w-3.5 h-3.5" />
                  </IconBtn>
                  <RoleGate allow={['admin', 'operator']}>
                    <IconBtn title="터미널" onClick={() => p.onTerminal(ns, r.name)}><Terminal className="w-3.5 h-3.5" /></IconBtn>
                    {p.caps?.deletable && (
                      <IconBtn title="삭제" danger onClick={() => p.onDelete('pods', ns, r.name)}><Trash2 className="w-3.5 h-3.5" /></IconBtn>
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
        {formatNumber(filtered.length)}개 표시 · 불러온 파드 {formatNumber(allItems.length)}개{estimatedTotal != null ? ` / 전체 약 ${formatNumber(estimatedTotal)}개` : ''}
        {hasNextPage && (
          <>
            {' · '}
            <button
              onClick={loadMore}
              disabled={isFetchingNextPage}
              className="text-primary hover:underline disabled:opacity-60 disabled:no-underline"
            >
              {isFetchingNextPage ? '불러오는 중…' : `다음 ${POD_PAGE_SIZE}개 불러오기`}
            </button>
            {' (스크롤 끝에서 자동으로 이어짐 · 검색은 불러온 파드 기준)'}
          </>
        )}
        {metricsAvailable === false ? ' · metrics-server 없음(CPU/MEM 생략)' : ''} · 컨테이너 색칸: 초록=실행/정상, 노랑=대기/준비안됨, 빨강=오류, 회색=종료/대기
      </div>
      {customizing && (
        <MetaColumnDialog clusterId={clusterId} kind="pods" namespace={serverNs} columns={metaCols} onToggle={toggleMeta} onClose={() => setCustomizing(false)} />
      )}
    </MacCard>
  );
}
