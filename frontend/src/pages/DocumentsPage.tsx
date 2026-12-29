import { SHEET_TH } from '@/components/ui/sheet';
import { type ReactNode, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle, ChevronRight, DownloadCloud, FilePlus2, Loader2, Lock, Pencil, Search, Settings2,
  ScanSearch, UploadCloud, X } from 'lucide-react';
import { MacCard } from '@/components/ui/MacCard';
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  InfoHint,
  LoadingState,
  PageShell,
  useToast,
} from '@/components/common';
import { guideStatusCfg } from '@/components/work-guides/guideStatus';
import { PageHeader } from '@/components/common/PageHeader';
import { SegTabs } from '@/components/common/SegTabs';
import {
  ConfluenceDocsSettingsDialog, ConfluenceExportDialog, ConfluenceImportModal, ConfluencePullConfirm,
  buildServiceTree, DOC_TYPE_LABEL, DocsNav, DocTree, groupId, KIND_LABEL, KINDS, NEW_DOC_TARGETS, NO_SERVICE, serviceLabel,
} from '@/components/documents';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useGuideTree, useMoveGuide, useWorkGuides } from '@/hooks/useWorkGuide';
import { useDocIndex, useDocIndexSummary } from '@/hooks/useDocIndex';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useConfluenceDocExport, useGuideSearch } from '@/hooks/useConfluenceDocs';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useGuardedPull } from '@/hooks/useGuardedPull';
import { useUrlParams, pickParam } from '@/hooks/useUrlParams';
import { useRunLog, summarizeLines } from '@/hooks/useRunLog';
import { useAuthStore } from '@/stores/authStore';
import { cn, formatApiError, formatNumber } from '@/lib/utils';
import type { DocType, DocIndexRow, WorkGuide } from '@/types';
import { fieldClass } from '@/components/ui/input';

/** Confluence 문서는 원본 작성자를 보이고, 마지막 수정자·가져온 사람은 hover 로. */
function AuthorCell({ row }: { row: DocIndexRow }) {
  if (!row.sourceOwner) return <>{row.author || '—'}</>;
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="cursor-default" />}>{row.sourceOwner}</TooltipTrigger>
      <TooltipContent>
        원본 {row.sourceOwner}{row.sourceLastEditor ? ` · 마지막 수정 ${row.sourceLastEditor}` : ''}{row.author ? ` · 가져옴 ${row.author}` : ''}
      </TooltipContent>
    </Tooltip>
  );
}

const SOURCE_LABEL: Record<string, string> = { pep: 'PEP', confluence: 'Confluence', external: '외부' };
// 정상은 중립 글자로만 — 문제는 problem 이 따로 경고색으로 보인다.
const STATUS_LABEL: Record<string, string> = {
  healthy: '정상', ok: '정상', warning: '경고', critical: '위험', pending: '대기', partial: '일부', failed: '실패',
};

function rowStatus(row: DocIndexRow): ReactNode {
  if (row.problem) {
    return <span className="inline-flex items-center gap-1 text-status-warning"><AlertTriangle className="h-3.5 w-3.5 flex-none" aria-hidden />{row.problem}</span>;
  }
  if (row.kind === 'guide' && row.status) {
    const st = guideStatusCfg(row.status);
    return <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-xs font-medium ${st.cls}`}>{st.icon}{st.label}</span>;
  }
  return <span className="text-muted-foreground">{row.status ? STATUS_LABEL[row.status] ?? row.status : '—'}</span>;
}

/**
 * 문서 허브 (`/documents`) — 흩어진 문서 종류(문서·시트·운영 노트·명령어·위키·운영 리포트)를
 * 한 시트로 모은다(`GET /docs/index`, 설계 `docs/02-design/documents-hub`). 문제 행이 먼저, 정상은 접는다.
 * 문서(WorkGuide) 행만 Confluence 가져오기/게시/재동기화 동작을 가진다.
 */
export function DocumentsPage() {
  const navigate = useNavigate();
  const { data } = useWorkGuides();
  const isAdmin = useAuthStore((s) => s.user?.role) === 'admin';
  // 가져오기·게시·다시 가져오기는 서버가 operator 이상을 요구한다(§12.9) — viewer 는 비활성 + 사유.
  const { canOperate, withHint, ariaWithHint } = useCanOperate();
  const runLog = useRunLog();
  // 게시 안 한 PEP 수정본이 있으면 덮어쓰기 전에 확인한다(ConfluencePullConfirm).
  const pullFlow = useGuardedPull(runLog);

  // 검색어·종류·상태는 URL 쿼리에 둔다(D-029). AI 검색 토글은 서버 시맨틱 검색을
  // 호출하므로 링크로 열 때 자동 실행되지 않게 로컬 state 로 둔다.
  const [urlParams, setUrlParams] = useUrlParams({ q: '', kind: '', state: '', svc: '', type: '', tree: '' });
  const kind = pickParam(urlParams.kind, ['', ...KINDS], '');
  const state = pickParam(urlParams.state, ['', 'problem', 'ok'], '');
  const query = urlParams.q;
  // 서비스 탭에서 고른 서비스·유형 — 문서(guide) 행에만 걸린다
  const svc = urlParams.svc;
  const docType = urlParams.type;
  const treeView = pickParam(urlParams.tree, ['', 'svc'], '');
  const tree = useGuideTree();
  const moveGuide = useMoveGuide();
  const treeNodes = useMemo(() => tree.data ?? [], [tree.data]);
  const pathOf = useMemo(() => {
    const byId = new Map(treeNodes.map((n) => [n.id, n]));
    return (id: string | null) => {
      const parts: string[] = [];
      const seen = new Set<string>();
      let cur = id ? byId.get(id) : undefined;
      while (cur && !seen.has(cur.id)) { seen.add(cur.id); parts.unshift(cur.title); cur = cur.parentId ? byId.get(cur.parentId) : undefined; }
      return parts.join(' › ');
    };
  }, [treeNodes]);
  const serviceTree = useMemo(() => buildServiceTree(treeNodes), [treeNodes]);
  // 처음 열면 서비스까지만 펼친다 — 유형 묶음은 접어 둔다.
  const typeGroups = useMemo(() => [...serviceTree.groups].filter(([, g]) => g.docType).map(([id]) => id), [serviceTree]);
  const move = (patch: Parameters<typeof moveGuide.mutate>[0]) => moveGuide.mutate(patch, {
    onError: (e) => toast.error('문서를 옮기지 못했습니다', formatApiError(e)),
  });
  const onMove = (id: string, parentId: string | null) => move({ id, parentId });
  // 서비스 탭에 놓기 — 묶음이나 문서의 서비스·유형을 따른다. 빈 곳은 서비스 지우기.
  const onMoveService = (id: string, targetId: string | null) => {
    const doc = treeNodes.find((n) => n.id === id);
    if (!doc) return;
    const group = targetId ? serviceTree.groups.get(targetId) : undefined;
    const target = treeNodes.find((n) => n.id === targetId);
    const serviceKey = group ? (group.service === NO_SERVICE ? null : group.service) : target?.serviceKey ?? null;
    const nextType = group?.docType || target?.docType || doc.docType;
    if (serviceKey === doc.serviceKey && nextType === doc.docType) return;
    move({ id, serviceKey, docType: nextType });
  };
  const debouncedQuery = useDebouncedValue(query, 250);
  const [aiMode, setAiMode] = useState(false);
  const [showOk, setShowOk] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [exportTarget, setExportTarget] = useState<WorkGuide | null>(null);
  const pullingId = pullFlow.pullingId;
  const toast = useToast();
  const exportMut = useConfluenceDocExport();
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkRunning, setBulkRunning] = useState(false);

  // AI 검색은 문서(WorkGuide) 대상 — 켜면 문서 종류의 색인을 받아 시맨틱 결과 순서로 보인다.
  const aiActive = aiMode && Boolean(query.trim());
  const aiSearch = useGuideSearch(query, aiMode);
  const index = useDocIndex(aiActive ? { q: '', kind: 'guide', state: '' } : { q: debouncedQuery, kind, state });
  const summary = useDocIndexSummary();

  const guides = useMemo(() => data?.data ?? [], [data]);
  const guideById = useMemo(() => new Map(guides.map((g) => [g.id, g])), [guides]);
  // 일괄 재게시 대상 — PEP 에서 고친 뒤 아직 게시하지 않은 문서(오류 문서는 사유가 제각각이라 하나씩)
  const republishTargets = useMemo(
    () => guides.filter((g) => g.confluencePageId && g.confluenceSyncStatus === 'modified'),
    [guides],
  );

  const indexData = index.data;
  const aiData = aiSearch.data;
  const rows: Array<{ row: DocIndexRow; similarity?: number | null }> = useMemo(() => {
    const items = (indexData?.items ?? []).filter((r) => {
      if (!svc && !docType) return true;
      if (r.kind !== 'guide') return false;
      if (svc && (svc === NO_SERVICE ? Boolean(r.serviceKey) : r.serviceKey !== svc)) return false;
      return !docType || r.docType === docType;
    });
    if (!aiActive) return items.map((row) => ({ row }));
    if (!aiData) return [];
    const byId = new Map(items.map((r) => [r.id, r]));
    return aiData.items.flatMap((item) => {
      const row = byId.get(item.id);
      return row ? [{ row, similarity: item.similarity }] : [];
    });
  }, [indexData, aiActive, aiData, svc, docType]);

  const problemRows = rows.filter((r) => r.row.problem);
  const okRows = rows.filter((r) => !r.row.problem);
  // 문제가 있을 때만 정상 행을 접는다 — 문제가 없으면 정상 행이 곧 목록이다.
  const foldOk = !aiActive && state === '' && problemRows.length > 0 && !showOk;
  const visibleRows = foldOk ? problemRows : rows;
  const problemCount = indexData?.problems ?? 0;
  const truncated = indexData ? indexData.total > indexData.items.length : false;

  // 목록 상태 — 분기 순서는 로딩 → 조회 실패 → 빈 결과(D-137). 실패를 "문서가 없습니다"로 보이지 않게.
  const listLoading = index.isLoading || (aiActive && aiSearch.isLoading);
  const listError: { error: unknown; retry: () => void } | null = index.isError
    ? { error: index.error, retry: () => { void index.refetch(); } }
    : aiActive && aiSearch.isError
      ? { error: aiSearch.error, retry: () => { void aiSearch.refetch(); } }
      : null;

  // 「재게시 필요」 문서를 차례로 게시한다. Confluence 쪽이 앞선 문서는 덮지 않고(conflict) 건너뛴다.
  const republishAll = async () => {
    setBulkOpen(false);
    const targets = republishTargets;
    if (targets.length === 0) return;
    setBulkRunning(true);
    const problems: string[] = [];
    const warnings: string[] = [];
    let ok = 0; let skipped = 0; let failed = 0;
    for (const g of targets) {
      try {
        const res = await exportMut.mutateAsync({ guideId: g.id });
        if (res.status === 'ok') {
          ok += 1;
          for (const w of res.warnings ?? []) warnings.push(`「${g.title}」 변환 경고 — ${w}`);
        } else if (res.status === 'conflict') {
          skipped += 1;
          problems.push(`「${g.title}」 건너뜀 · Confluence 가 v${res.remoteVersion ?? '?'} 로 앞서 있음`
            + `${res.remoteUpdatedBy ? ` (수정: ${res.remoteUpdatedBy})` : ''} — 행의 게시로 확인 후 게시`);
        } else {
          failed += 1;
          problems.push(`「${g.title}」 실패 · 상태 ${res.status}${res.detail ? ` — ${res.detail}` : ''}`);
        }
      } catch (e) {
        failed += 1;
        problems.push(`「${g.title}」 실패 — ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    setBulkRunning(false);
    const summary = `게시 ${formatNumber(ok)} · 건너뜀 ${formatNumber(skipped)} · 실패 ${formatNumber(failed)}`;
    if (warnings.length) toast.warning(`일괄 재게시 — 변환 경고 ${formatNumber(warnings.length)}건`, summarizeLines(warnings));
    if (problems.length) toast.error('일괄 재게시 일부 미완료', `${summary}\n${summarizeLines(problems)}`);
    else toast.success('일괄 재게시 완료', `${formatNumber(ok)}건 게시`);
  };

  const kindStats = new Map(summary.data?.kinds.map((k) => [k.kind, k]));
  const chip = (active: boolean) => cn(
    'h-7 inline-flex items-center gap-1 px-2.5 rounded-xl border text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary',
    active ? 'bg-primary/10 text-primary border-primary/40' : 'bg-card border-border text-muted-foreground hover:text-foreground',
  );

  return (
    <PageShell density="console" sidebar={false} className="space-y-4">
      <PageHeader
        title="문서 관리"
        titleExtra={<InfoHint label="문서 관리" text={'흩어진 문서(문서·시트·운영 노트·명령어·위키·운영 리포트)를 한 표로 봅니다.\n문서는 Confluence 와 동기화하고, 가져온 문서는 AI 검색·LLM 학습 소스로 편입됩니다.\n트렌드는 종류에서 골랐을 때만 보입니다.'} />}
        actions={
          <>
          <Popover open={newOpen} onOpenChange={setNewOpen}>
            <PopoverTrigger className="h-8 inline-flex items-center gap-1.5 px-3 rounded-xl border border-border bg-secondary text-sm font-medium hover:bg-secondary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <FilePlus2 className="w-4 h-4" /> 새 문서
            </PopoverTrigger>
            <PopoverContent className="w-40 p-1">
              {NEW_DOC_TARGETS.map((t) => (
                <button key={t.kind} type="button" onClick={() => { setNewOpen(false); navigate(t.to); }}
                  className="flex w-full items-center rounded-xl px-2.5 py-1.5 text-left text-sm hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {KIND_LABEL[t.kind]}
                </button>
              ))}
            </PopoverContent>
          </Popover>
          <button
            type="button" onClick={() => setImportOpen(true)} disabled={!canOperate}
            title={withHint('Confluence 가져오기')}
            className="inline-flex h-8 items-center gap-1.5 px-3 rounded-xl bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <DownloadCloud className="w-4 h-4" /> Confluence 가져오기
          </button>
          {isAdmin && (
            <button
              type="button" onClick={() => setSettingsOpen(true)}
              className="p-2 rounded-xl border border-border bg-secondary text-muted-foreground hover:text-foreground"
              aria-label="문서 동기화 설정" title="문서 동기화 설정"
            >
              <Settings2 className="w-4 h-4" />
            </button>
          )}
          </>
        }
        tabs={<DocsNav />}
      />

      <div className="flex items-start gap-4">
      <MacCard title="문서 트리" rootClassName="w-64 flex-none sticky top-2" bodyPadding="p-1.5"
        titleExtra={<InfoHint label="문서 트리" text={'운영/구축: 상위·하위 위계. 끌어 놓으면 상위 문서가 바뀌고, 빈 곳에 놓으면 최상위로 올라갑니다.\n서비스: 문서의 서비스·유형으로 묶음. 끌어 놓으면 서비스·유형이 바뀌고, 묶음 이름을 누르면 목록을 거릅니다.'} />}>
        <SegTabs value={treeView} onChange={(v) => setUrlParams({ tree: v, svc: '', type: '' })} label="트리 보기" fill className="mb-1.5"
          options={[['', '운영/구축'], ['svc', '서비스']] as const} />
        <div className="max-h-[calc(100vh-14rem)] overflow-y-auto">
          {tree.isLoading ? <LoadingState /> : tree.isError ? (
            <ErrorState error={tree.error} title="트리를 불러오지 못했습니다" onRetry={() => { void tree.refetch(); }} />
          ) : treeNodes.length === 0 ? (
            <EmptyState title="문서 없음" />
          ) : treeView === 'svc' ? (
            <DocTree key="svc" nodes={serviceTree.nodes} groups={serviceTree.groups} initialCollapsed={typeGroups}
              activeId={svc ? groupId(svc, docType) : undefined}
              onGroup={(g) => setUrlParams({ svc: g.service, type: g.docType })}
              onMove={canOperate ? onMoveService : undefined} />
          ) : (
            <DocTree key="ops" nodes={treeNodes} onMove={canOperate ? onMove : undefined} />
          )}
        </div>
      </MacCard>
      <div className="min-w-0 flex-1 space-y-4">
      {/* 문제 행이 있을 때만 — 정상이면 아무것도 그리지 않는다 */}
      {problemCount > 0 && !aiActive && (
        <div role="status" className="flex flex-wrap items-center gap-2 rounded-xl border border-status-warning/40 bg-status-warning/10 px-3 py-2 text-sm">
          <AlertTriangle className="h-4 w-4 flex-none text-status-warning" aria-hidden />
          <span className="text-status-warning">확인 필요 <span className="font-semibold tabular-nums">{formatNumber(problemCount)}</span>건</span>
          <InfoHint text={'재게시 필요: PEP 에서 고친 뒤 Confluence 에 아직 게시하지 않음.\n동기화 오류·현행화 실패: 마지막 동기화 실패 — 행에 사유.\n승인 대기: 위키 초안 제안이 열려 있음.'} />
          <div className="ml-auto flex items-center gap-1.5">
            {state !== 'problem' && (
              <button
                type="button" onClick={() => setUrlParams({ state: 'problem' })}
                className="inline-flex h-7 items-center px-2.5 rounded-xl border border-border bg-card text-xs font-medium hover:bg-secondary"
              >
                보기
              </button>
            )}
            {republishTargets.length > 0 && (
              <button
                type="button" onClick={() => setBulkOpen(true)} disabled={!canOperate || bulkRunning}
                title={withHint(`재게시 필요 ${formatNumber(republishTargets.length)}건을 차례로 게시`)}
                aria-label={ariaWithHint(`재게시 ${formatNumber(republishTargets.length)}건`)}
                className="inline-flex h-7 items-center gap-1.5 px-2.5 rounded-xl bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {bulkRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UploadCloud className="h-3.5 w-3.5" />}
                재게시 {formatNumber(republishTargets.length)}건
              </button>
            )}
          </div>
        </div>
      )}

      {/* 검색 + 상태 */}
      <div className="flex items-center gap-2 flex-wrap">
        {(svc || docType) && (
          <button type="button" onClick={() => setUrlParams({ svc: '', type: '' })} title="거르기 해제" className={cn(chip(true), 'h-8')}>
            {[svc && (svc === NO_SERVICE ? '서비스 없음' : serviceLabel(svc)), docType && DOC_TYPE_LABEL[docType as DocType]].filter(Boolean).join(' · ')}
            <X className="h-3.5 w-3.5" aria-hidden />
          </button>
        )}
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input
            value={query} onChange={(e) => setUrlParams({ q: e.target.value })}
            placeholder={aiMode ? '의미 기반 검색 — 예: etcd 스냅샷 복구 방법' : '제목 검색'}
            aria-label="문서 검색"
            className={cn(fieldClass, 'w-full h-8 pl-9 pr-3 text-sm')}
          />
        </div>
        <button
          type="button" onClick={() => setAiMode((v) => !v)} aria-pressed={aiMode}
          title="문서 대상 임베딩 의미 검색 (Ollama 미기동 시 일반 검색으로 폴백)"
          className={cn(chip(aiMode), 'h-8 px-3 text-sm')}
        >
          <ScanSearch className="w-4 h-4" /> AI 검색
        </button>
        <select value={state} onChange={(e) => setUrlParams({ state: e.target.value })} aria-label="상태 필터"
          disabled={aiActive} className={cn(fieldClass, 'h-8 px-3 text-sm')}>
          <option value="">상태: 전체</option>
          <option value="problem">확인 필요</option>
          <option value="ok">정상</option>
        </select>
      </div>

      {/* 종류 — 건수는 내가 볼 수 있는 범위 기준 */}
      {!aiActive && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="종류">
          <button type="button" aria-pressed={kind === ''} onClick={() => setUrlParams({ kind: '' })} className={chip(kind === '')}>
            전체
          </button>
          {KINDS.map((k) => {
            const n = kindStats.get(k)?.total;
            const problems = kindStats.get(k)?.problems ?? 0;
            return (
              <button key={k} type="button" aria-pressed={kind === k} onClick={() => setUrlParams({ kind: k })}
                className={chip(kind === k)} title={problems ? `확인 필요 ${formatNumber(problems)}건` : undefined}>
                {KIND_LABEL[k]}
                {n != null && <span className={cn('tabular-nums', problems ? 'text-status-warning' : 'opacity-70')}>{formatNumber(n)}</span>}
              </button>
            );
          })}
        </div>
      )}

      {aiActive && aiSearch.data && !aiSearch.data.embeddingAvailable && (
        <p className="flex items-center gap-1 text-xs text-status-warning">
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden /> 의미 검색 불가 — 일반 검색 결과
          <InfoHint text="Ollama 임베딩 모델이 떠 있지 않거나 문서 임베딩이 아직 계산되지 않았습니다." />
        </p>
      )}

      <MacCard title="문서" bodyPadding="p-0"
        actions={truncated && indexData ? <span className="text-xs text-muted-foreground tabular-nums">{formatNumber(indexData.total)}건 중 {formatNumber(indexData.items.length)}건</span> : undefined}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-sm">
            <thead>
              <tr>
                <th className={cn(SHEET_TH, 'px-4')}>제목</th>
                <th className={SHEET_TH}>종류</th>
                <th className={SHEET_TH}>위치</th>
                <th className={SHEET_TH} title="문서는 유형, 그 밖의 종류는 분류">유형</th>
                <th className={SHEET_TH}>서비스</th>
                <th className={SHEET_TH}>상태</th>
                <th className={SHEET_TH}>작성자</th>
                <th className={SHEET_TH}>출처</th>
                <th className={SHEET_TH}>수정일</th>
                <th className={SHEET_TH} aria-label="행 동작" />
              </tr>
            </thead>
            <tbody>
              {visibleRows.map(({ row, similarity }) => {
                const guide = row.kind === 'guide' ? guideById.get(row.id) : undefined;
                const external = !row.openUrl.startsWith('/');
                return (
                  <tr
                    key={`${row.kind}-${row.id}`}
                    onClick={() => (external ? window.open(row.openUrl, '_blank', 'noopener') : navigate(row.openUrl))}
                    className="border-b border-border last:border-b-0 hover:bg-row-hover cursor-pointer"
                  >
                    <td className="px-4 py-2.5">
                      {/* 제목은 링크 — 키보드(Tab·Enter)·스크린리더로도 연다. 행 클릭은 마우스 편의. */}
                      {external ? (
                        <a href={row.openUrl} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}
                          className="font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary rounded">
                          {row.title}
                        </a>
                      ) : (
                        <Link to={row.openUrl} onClick={(e) => e.stopPropagation()}
                          className="font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary rounded">
                          {row.title}
                        </Link>
                      )}
                      {row.visibility === 'private' && (
                        <Lock className="ml-1 inline h-3.5 w-3.5 text-muted-foreground" aria-label="비공개" />
                      )}
                      {similarity != null && (
                        <div className="text-xs text-primary">유사도 {(similarity * 100).toFixed(0)}%</div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-muted-foreground whitespace-nowrap">{KIND_LABEL[row.kind]}</td>
                    <td className="px-3 py-2.5 max-w-[220px] truncate text-muted-foreground" title={pathOf(row.parentId) || undefined}>
                      {pathOf(row.parentId) || '—'}
                    </td>
                    <td className="px-3 py-2.5 text-muted-foreground whitespace-nowrap">
                      {row.docType ? DOC_TYPE_LABEL[row.docType] : row.category || '—'}
                    </td>
                    <td className="px-3 py-2.5 text-muted-foreground whitespace-nowrap">{serviceLabel(row.serviceKey) || '—'}</td>
                    <td className="px-3 py-2.5 max-w-[280px] truncate" title={row.problem ?? undefined}>{rowStatus(row)}</td>
                    <td className="px-3 py-2.5 text-muted-foreground" title={row.kind === 'guide' && !row.author && !row.sourceOwner ? '작성자 비공개' : undefined}>
                      <AuthorCell row={row} />
                    </td>
                    <td className="px-3 py-2.5 text-muted-foreground">
                      {SOURCE_LABEL[row.source ?? ''] ?? row.source ?? '—'}
                    </td>
                    <td className="px-3 py-2.5 text-muted-foreground tabular-nums whitespace-nowrap">
                      {(row.updatedAt || '').slice(0, 10)}
                    </td>
                    <td className="px-3 py-2.5">
                      {guide && (
                        <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button" onClick={() => setExportTarget(guide)} disabled={!canOperate}
                            className="p-1.5 rounded-xl text-muted-foreground hover:text-foreground hover:bg-secondary disabled:opacity-50 disabled:cursor-not-allowed"
                            aria-label={ariaWithHint('Confluence 게시')} title={withHint('Confluence 게시')}
                          >
                            <UploadCloud className="w-4 h-4" />
                          </button>
                          {guide.confluencePageId && (
                            <button
                              type="button" onClick={() => pullFlow.start(guide)}
                              disabled={!canOperate || pullingId === guide.id}
                              className="p-1.5 rounded-xl text-muted-foreground hover:text-foreground hover:bg-secondary disabled:opacity-50 disabled:cursor-not-allowed"
                              aria-label={ariaWithHint('Confluence 에서 다시 가져오기')}
                              title={withHint('Confluence 에서 다시 가져오기')}
                            >
                              {pullingId === guide.id
                                ? <Loader2 className="w-4 h-4 animate-spin" />
                                : <DownloadCloud className="w-4 h-4" />}
                            </button>
                          )}
                          <button
                            type="button" onClick={() => navigate(`/documents/guide/${guide.id}/edit`)}
                            className="p-1.5 rounded-xl text-muted-foreground hover:text-foreground hover:bg-secondary"
                            aria-label="편집" title="편집"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
              {foldOk && okRows.length > 0 && (
                <tr>
                  <td colSpan={10} className="p-0">
                    <button type="button" onClick={() => setShowOk(true)}
                      className="flex w-full items-center gap-1.5 px-4 py-2 text-left text-xs text-muted-foreground hover:bg-row-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary">
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden /> 정상 {formatNumber(okRows.length)}개
                    </button>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {listLoading ? (
            <LoadingState />
          ) : listError ? (
            <ErrorState
              error={listError.error}
              title={index.isError ? '문서 목록을 불러오지 못했습니다' : 'AI 검색에 실패했습니다'}
              onRetry={listError.retry}
            />
          ) : rows.length === 0 && (
            <div className="py-10">
              <EmptyState
                title={query.trim() || kind || state || svc || docType ? '검색 결과가 없습니다' : '문서가 없습니다'}
                description={query.trim() || kind || state || svc || docType ? '다른 검색어나 종류를 골라 보세요.' : '새 문서를 작성하거나 Confluence 에서 가져오세요.'}
              />
            </div>
          )}
        </div>
      </MacCard>
      </div>
      </div>

      <ConfluenceImportModal open={importOpen} onClose={() => setImportOpen(false)} />
      <ConfirmDialog
        open={bulkOpen}
        title={`재게시 ${formatNumber(republishTargets.length)}건`}
        description="PEP 수정본을 Confluence 새 버전으로 차례로 게시합니다. Confluence 에서 먼저 고친 문서는 건너뜁니다."
        confirmLabel="재게시"
        onConfirm={() => { void republishAll(); }}
        onCancel={() => setBulkOpen(false)}
      >
        <ul className="max-h-48 space-y-0.5 overflow-y-auto text-xs">
          {republishTargets.map((g) => (
            <li key={g.id} className="flex justify-between gap-3">
              <span className="truncate">{g.title}</span>
              <span className="tabular-nums text-muted-foreground">v{g.confluenceVersion ?? '?'}</span>
            </li>
          ))}
        </ul>
      </ConfirmDialog>
      <ConfluenceExportDialog open={Boolean(exportTarget)} onClose={() => setExportTarget(null)} guide={exportTarget} />
      <ConfluencePullConfirm
        guide={pullFlow.pending}
        busy={pullFlow.busy}
        onCancel={pullFlow.cancel}
        onOverwrite={pullFlow.overwrite}
        onPublishFirst={(g) => { pullFlow.cancel(); setExportTarget(g); }}
      />
      <ConfluenceDocsSettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </PageShell>
  );
}
