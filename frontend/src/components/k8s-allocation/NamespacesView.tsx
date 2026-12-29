// 네임스페이스별 자원 — 워크로드 → 파드/컨테이너 드릴다운.
import { Fragment, memo, useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, RefreshCw } from 'lucide-react';
import { MacCard } from '@/components/ui/MacCard';
import { EmptyState, ErrorState, Skeleton, SnapshotProgressCard } from '@/components/common';
import { useAllocNamespaces, useRefreshAllocNamespace } from '@/hooks/useK8sAllocation';
import { buildCsv, downloadCsv } from '@/lib/csv';
import type { AllocNamespaceRow } from '@/types';
import { csvCluster, csvQty, fmtN, today, utilPct } from './format';
import {
  CsvButton, PageSizeSelect, Pager, ReqUseCell, SearchInput, SortableTh, StatTooltip, UtilPct,
} from './primitives';
import { nextSort, paginate, useTableSort } from './tableSort';
import type { SortState } from './tableSort';
import { WorkloadsDrill } from './drilldown';
import type { AllocDetailTarget } from './AllocDetailDialog';
import { SHEET_HEAD } from '@/components/ui/sheet';
import { allocPhaseText } from './effUtils';
import { formatNumber } from '@/lib/utils';

const NS_ACCESSORS: Record<string, (r: AllocNamespaceRow) => number | string | null> = {
  namespace: (r) => r.namespace,
  podCount: (r) => r.podCount,
  workloadCount: (r) => r.workloadCount,
  cpuReqM: (r) => r.cpuReqM,
  memReqB: (r) => r.memReqB,
};
const NS_PAGE_SIZES = [10, 20, 50, 100];

export function NamespacesView({ clusterId, clusterName, onOpenDetail }: {
  clusterId: string; clusterName?: string; onOpenDetail: (t: AllocDetailTarget) => void;
}) {
  const { data, isLoading, isError, error, refetch, isFetching } = useAllocNamespaces(clusterId);
  const refreshNs = useRefreshAllocNamespace(clusterId);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [sort, setSort] = useState<SortState>({ key: 'cpuReqM', dir: 'desc' });
  const [q, setQ] = useState('');
  const [pageSize, setPageSize] = useState(20);
  const [page, setPage] = useState(1);
  const onSort = (k: string) => setSort((p) => nextSort(p, k, k !== 'namespace'));
  const computing = data?.status === 'computing';

  const toggle = useCallback((ns: string) => setExpanded((prev) => {
    const next = new Set(prev);
    if (next.has(ns)) next.delete(ns); else next.add(ns);
    return next;
  }), []);

  const allItems = useMemo(() => data?.items ?? [], [data]);
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? allItems.filter((n) => n.namespace.toLowerCase().includes(s)) : allItems;
  }, [allItems, q]);
  const rows = useTableSort(filtered, NS_ACCESSORS, sort, computing);
  const { totalPages, safePage, start, pageRows } = paginate(rows, page, pageSize);
  // 검색/정렬/페이지당 변경 시 1페이지로 리셋.
  useEffect(() => { setPage(1); }, [q, sort, pageSize]);

  const onRefreshNs = useCallback((ns: string) => { refreshNs.mutate(ns); }, [refreshNs]);
  const openNsDetail = useCallback((ns: string) => onOpenDetail({ scope: 'namespace', name: ns }), [onOpenDetail]);
  const refreshingNs = refreshNs.isPending ? refreshNs.variables : undefined;

  const exportCsv = useCallback(() => {
    const headers = ['Namespace', 'Pods', 'Workloads', 'req미설정',
      'CPU 요청', 'CPU 사용', 'CPU 사용률(req)', 'CPU 사용률(lim)',
      'MEM 요청', 'MEM 사용', 'MEM 사용률(req)', 'MEM 사용률(lim)'];
    const pct = (v: number | null) => (v == null ? '' : `${v}%`);
    const data2 = rows.map((ns) => [
      ns.namespace, ns.podCount, ns.workloadCount, ns.noRequestPods,
      csvQty(ns.cpuReqDisplay), csvQty(ns.cpuUsageDisplay), pct(utilPct(ns.cpuUsageM, ns.cpuReqM)), pct(utilPct(ns.cpuUsageM, ns.cpuLimM)),
      ns.memReqDisplay, ns.memUsageDisplay ?? '', pct(utilPct(ns.memUsageB, ns.memReqB)), pct(utilPct(ns.memUsageB, ns.memLimB)),
    ]);
    downloadCsv(`k8s-alloc-namespaces-${csvCluster(clusterName)}-${today()}.csv`, buildCsv(headers, data2));
  }, [rows, clusterName]);

  let body: React.ReactNode;
  if (isLoading && !data) {
    body = <div className="p-3"><Skeleton className="h-40 w-full" /></div>;
  } else if (isError && !data) {
    body = <div className="p-3"><ErrorState error={error} title="네임스페이스 자원을 불러오지 못했습니다" onRetry={() => void refetch()} /></div>;
  } else if (computing && !allItems.length) {
    body = (
      <div className="p-3">
        <SnapshotProgressCard processed={data?.processed ?? 0} total={data?.total ?? null}
          progress={data?.progress ?? null} label="자원 집계 중" unit="파드"
          detail={allocPhaseText(data?.phase, data?.processed)} />
      </div>
    );
  } else if (!allItems.length) {
    body = <div className="p-3"><EmptyState title="네임스페이스 없음" description="집계된 네임스페이스가 없습니다. 상단의 '다시 집계'로 집계를 시작하세요." /></div>;
  } else {
    body = (
      <>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr>
                <th className={`w-7 border px-1.5 py-0.5 ${SHEET_HEAD}`}><span className="sr-only">펼치기</span></th>
                <SortableTh label="네임스페이스" k="namespace" sort={sort} onSort={onSort} />
                <SortableTh label="파드" k="podCount" sort={sort} onSort={onSort} align="right" />
                <SortableTh label="워크로드" k="workloadCount" sort={sort} onSort={onSort} align="right" />
                <SortableTh label="CPU 요청/사용" k="cpuReqM" sort={sort} onSort={onSort} title="CPU 요청량 기준 정렬" />
                <SortableTh label="MEM 요청/사용" k="memReqB" sort={sort} onSort={onSort} title="MEM 요청량 기준 정렬" />
              </tr>
            </thead>
            <tbody>
              {!rows.length && (
                <tr className="border-t border-border">
                  <td colSpan={6}>
                    <EmptyState compact title={`'${q}' 와 일치하는 네임스페이스가 없습니다.`} description="검색어를 줄이거나 지우면 전체 목록이 다시 보입니다."
                      action={{ label: '검색 지우기', onClick: () => setQ(''), variant: 'secondary' }} />
                  </td>
                </tr>
              )}
              {pageRows.map((ns) => (
                <NsRow key={ns.namespace} ns={ns} clusterId={clusterId} open={expanded.has(ns.namespace)}
                  onToggle={toggle} onRefresh={onRefreshNs} refreshing={refreshingNs === ns.namespace}
                  onOpenDetail={openNsDetail} />
              ))}
            </tbody>
          </table>
        </div>
        {rows.length > 0 && (
          <div className="flex items-center justify-between gap-2 px-3 py-2 border-t border-border flex-wrap">
            <span className="text-xs text-muted-foreground tabular-nums">
              {fmtN(start + 1)}–{fmtN(start + pageRows.length)} / {fmtN(rows.length)}
            </span>
            <Pager page={safePage} totalPages={totalPages} onPage={setPage} />
          </div>
        )}
      </>
    );
  }

  return (
    <MacCard
      title="네임스페이스별 자원"
      titleExtra={allItems.length ? (
        <span className="text-xs text-muted-foreground tabular-nums">{fmtN(rows.length)}/{fmtN(allItems.length)}개</span>
      ) : undefined}
      bodyPadding="p-0"
      actions={<>
        <CsvButton onClick={exportCsv} disabled={!rows.length} />
        <button type="button" onClick={() => refetch()} title="저장된 집계 결과를 다시 불러옵니다(클러스터를 다시 집계하지 않음)"
          className="text-sm text-muted-foreground hover:text-foreground flex items-center gap-1">
          <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} aria-hidden="true" /> 다시 읽기
        </button>
      </>}
    >
      <div className="flex items-center gap-3 flex-wrap px-3 py-2 border-b border-border">
        <SearchInput value={q} onChange={setQ} placeholder="네임스페이스 찾기" width="w-52" />
        <span className="text-xs text-muted-foreground inline-flex items-center">
          NS 명을 누르면 상세 · 왼쪽 화살표로 워크로드 펼치기 · 열 머리글로 정렬
          <StatTooltip>
            <p><b>R</b> = 사용 ÷ 요청(request) 비율 · <b>L</b> = 사용 ÷ 제한(limit) 비율</p>
            <p className="text-muted-foreground mt-1">네임스페이스/워크로드/파드 표 전반에서 공통으로 쓰이는 표기입니다.</p>
          </StatTooltip>
        </span>
        <PageSizeSelect value={pageSize} onChange={setPageSize} options={NS_PAGE_SIZES} />
      </div>
      <div className="min-h-40">{body}</div>
    </MacCard>
  );
}

const NsRow = memo(function NsRow({ ns, clusterId, open, onToggle, onRefresh, refreshing, onOpenDetail }: {
  ns: AllocNamespaceRow; clusterId: string; open: boolean;
  onToggle: (ns: string) => void; onRefresh: (ns: string) => void; refreshing: boolean;
  onOpenDetail: (ns: string) => void;
}) {
  return (
    <Fragment>
      {/* 행 클릭(마우스 편의) = 펼치기. 키보드·스크린리더는 첫 칸의 펼치기 버튼을 쓴다 — 행 자체를 버튼으로 만들면
          안에 든 상세·다시 집계 버튼과 대화형 요소가 중첩된다. */}
      <tr className="border-t border-border hover:bg-row-hover cursor-pointer" onClick={() => onToggle(ns.namespace)}>
        <td className="px-1.5 py-0.5 border border-border text-muted-foreground">
          <button type="button" onClick={(e) => { e.stopPropagation(); onToggle(ns.namespace); }}
            aria-expanded={open} aria-label={`${ns.namespace} 워크로드 ${open ? '접기' : '펼치기'}`}
            title={open ? '워크로드 접기' : '워크로드 펼치기'}
            className="p-0.5 rounded-xl hover:bg-secondary hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {open ? <ChevronDown className="w-4 h-4" aria-hidden="true" /> : <ChevronRight className="w-4 h-4" aria-hidden="true" />}
          </button>
        </td>
        <td className="px-1.5 py-0.5 border border-border font-medium">
          <span className="inline-flex items-center gap-1.5">
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onOpenDetail(ns.namespace); }}
              title={`${ns.namespace} — 이 네임스페이스의 리소스(워크로드/파드) 할당·사용 상세 보기`}
              className="text-left hover:text-primary hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
            >
              {ns.namespace}
            </button>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onRefresh(ns.namespace); }}
              title="이 네임스페이스만 다시 집계"
              aria-label={`${ns.namespace} 다시 집계`}
              className="p-0.5 rounded-xl text-muted-foreground hover:text-primary shrink-0"
            >
              <RefreshCw className={`w-3 h-3 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>
          </span>
          {ns.noRequestPods > 0 && (
            <span className="ml-2 inline-flex items-center gap-0.5 text-xs text-status-warning" title="request 가 없는 파드는 스케줄러가 자원을 계산하지 못합니다">
              <AlertTriangle className="w-3 h-3" aria-hidden="true" /> request 미설정 {formatNumber(ns.noRequestPods)}
            </span>
          )}
        </td>
        <td className="px-1.5 py-0.5 border border-border text-right tabular-nums">{formatNumber(ns.podCount)}</td>
        <td className="px-1.5 py-0.5 border border-border text-right tabular-nums">{formatNumber(ns.workloadCount)}</td>
        <td className="px-1.5 py-0.5 border border-border">
          <ReqUseCell req={ns.cpuReqDisplay} usage={ns.cpuUsageDisplay} icon="cpu" />
          <UtilPct usage={ns.cpuUsageM} req={ns.cpuReqM} lim={ns.cpuLimM} unit="cpu" className="mt-0.5" />
        </td>
        <td className="px-1.5 py-0.5 border border-border">
          <ReqUseCell req={ns.memReqDisplay} usage={ns.memUsageDisplay} icon="mem" />
          <UtilPct usage={ns.memUsageB} req={ns.memReqB} lim={ns.memLimB} unit="mem" className="mt-0.5" />
        </td>
      </tr>
      {open && (
        <tr className="bg-muted/5">
          <td aria-hidden="true" />
          <td colSpan={5} className="px-1.5 py-0.5 border border-border">
            <WorkloadsDrill clusterId={clusterId} namespace={ns.namespace} />
          </td>
        </tr>
      )}
    </Fragment>
  );
});
