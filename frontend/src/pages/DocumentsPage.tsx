import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle, DownloadCloud, FilePlus2, Loader2, Pencil, Search, Settings2,
  ScanSearch, UploadCloud,
} from 'lucide-react';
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
import {
  ConfluenceDocsSettingsDialog, ConfluenceExportDialog, ConfluenceImportModal, ConfluencePullConfirm,
  SyncStatusBadge,
} from '@/components/documents';
import { useWorkGuides } from '@/hooks/useWorkGuide';
import { useSheetList } from '@/hooks/useSheets';
import { useConfluenceDocExport, useGuideSearch } from '@/hooks/useConfluenceDocs';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useGuardedPull } from '@/hooks/useGuardedPull';
import { useUrlParams, pickParam } from '@/hooks/useUrlParams';
import { useRunLog } from '@/hooks/useRunLog';
import { useAuthStore } from '@/stores/authStore';
import { stripHtml, cn } from '@/lib/utils';
import type { GuideSearchItem, SheetDocSummary, WorkGuide } from '@/types';
import { fieldClass } from '@/components/ui/input';

const CATEGORIES = ['배포', '트러블슈팅', '모니터링', '보안', '기타'];
const STATUS_KEYS = ['draft', 'active', 'archived'] as const;

/** 동기화가 어긋난 문서 — 목록 맨 위에 모으고 알림 줄에서 센다 */
const needsSync = (g: WorkGuide) =>
  g.confluenceSyncStatus === 'modified' || g.confluenceSyncStatus === 'error';

/**
 * 문서 관리 대시보드 (`/documents`) — 파트 문서(WorkGuide)를 한 화면에서 관리하고
 * Confluence 가져오기/게시/재동기화를 실행한다. 문서 편집 자체는 기존
 * `/work-guides/:id` 화면(트리 + 에디터)을 그대로 사용한다.
 */
export function DocumentsPage() {
  const navigate = useNavigate();
  const { data, isLoading, isError, error, refetch } = useWorkGuides();
  const isAdmin = useAuthStore((s) => s.user?.role) === 'admin';
  // 가져오기·게시·다시 가져오기는 서버가 operator 이상을 요구한다(§12.9) — viewer 는 비활성 + 사유.
  const { canOperate, withHint, ariaWithHint } = useCanOperate();
  const runLog = useRunLog();
  // 게시 안 한 PEP 수정본이 있으면 덮어쓰기 전에 확인한다(ConfluencePullConfirm).
  const pullFlow = useGuardedPull(runLog);

  // 검색어·분류·상태·출처 필터는 URL 쿼리에 둔다(D-029). AI 검색 토글은 서버 시맨틱 검색을
  // 호출하므로 링크로 열 때 자동 실행되지 않게 로컬 state 로 둔다.
  const [urlParams, setUrlParams] = useUrlParams({ q: '', category: '', status: '', src: '', kind: '' });
  // 종류 — 문서(WorkGuide)·시트(/sheets). 시트는 분류·상태·출처·AI 검색 대상이 아니라 그 필터를 쓰면 빠진다.
  const kind = pickParam(urlParams.kind, ['', 'doc', 'sheet'], '');
  const setKind = (v: string) => setUrlParams({ kind: v });
  const sheetsQ = useSheetList();
  const query = urlParams.q;
  const setQuery = (v: string) => setUrlParams({ q: v });
  const [aiMode, setAiMode] = useState(false);
  const category = pickParam(urlParams.category, ['', ...CATEGORIES], '');
  const setCategory = (v: string) => setUrlParams({ category: v });
  const status = pickParam(urlParams.status, ['', 'draft', 'active', 'archived'], '');
  const setStatus = (v: string) => setUrlParams({ status: v });
  const source = pickParam(urlParams.src, ['', 'pep', 'confluence', 'needSync'], '');
  const setSource = (v: string) => setUrlParams({ src: v });
  const [importOpen, setImportOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [exportTarget, setExportTarget] = useState<WorkGuide | null>(null);
  const pullingId = pullFlow.pullingId;
  const toast = useToast();
  const exportMut = useConfluenceDocExport();
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkRunning, setBulkRunning] = useState(false);

  // AI 검색 — 토글 on + 검색어 입력 시에만 서버 시맨틱 검색을 호출한다
  const aiSearch = useGuideSearch(query, aiMode);

  const guides = useMemo(() => data?.data ?? [], [data]);
  const needSyncCount = useMemo(() => guides.filter(needsSync).length, [guides]);
  // 일괄 재게시 대상 — PEP 에서 고친 뒤 아직 게시하지 않은 문서(오류 문서는 사유가 제각각이라 하나씩)
  const republishTargets = useMemo(
    () => guides.filter((g) => g.confluencePageId && g.confluenceSyncStatus === 'modified'),
    [guides],
  );

  const filtered = useMemo(() => {
    let rows = guides;
    if (category) rows = rows.filter((g) => g.category === category);
    if (status) rows = rows.filter((g) => g.status === status);
    if (source === 'pep') rows = rows.filter((g) => !g.confluencePageId && (g.source ?? 'pep') === 'pep');
    if (source === 'confluence') rows = rows.filter((g) => Boolean(g.confluencePageId) || g.source === 'confluence');
    if (source === 'needSync') rows = rows.filter(needsSync);
    if (!aiMode && query.trim()) {
      const q = query.trim().toLowerCase();
      rows = rows.filter((g) =>
        g.title.toLowerCase().includes(q)
        || stripHtml(g.content ?? '').toLowerCase().includes(q)
        || (g.tags ?? '').toLowerCase().includes(q));
    }
    // 문제 먼저(§12.12.3) — 동기화가 어긋난 문서를 위로, 그 안에서 최근 수정 순
    return [...rows].sort((a, b) =>
      Number(needsSync(b)) - Number(needsSync(a))
      || (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  }, [guides, category, status, source, query, aiMode]);

  // AI 검색 모드에선 시맨틱 결과 순서대로, 로컬 필터(분류/상태/출처)만 덧입힌다
  const aiData = aiSearch.data;
  const aiRows = useMemo(() => {
    if (!aiMode || !aiData) return null;
    const byId = new Map(guides.map((g) => [g.id, g]));
    const localFiltered = new Set(filtered.map((g) => g.id));
    return aiData.items
      .map((item) => ({ item, guide: byId.get(item.id) }))
      .filter((r): r is { item: GuideSearchItem; guide: WorkGuide } =>
        Boolean(r.guide) && localFiltered.has(r.item.id));
  }, [aiMode, aiData, guides, filtered]);

  // 목록 상태 — 분기 순서는 로딩 → 조회 실패 → 빈 결과(D-137). 실패를 "문서가 없습니다"로 보이지 않게.
  const aiActive = aiMode && Boolean(query.trim());
  const listLoading = isLoading || (aiActive && aiSearch.isLoading);
  const listError: { error: unknown; retry: () => void } | null = isError
    ? { error, retry: () => { void refetch(); } }
    : aiActive && aiSearch.isError
      ? { error: aiSearch.error, retry: () => { void aiSearch.refetch(); } }
      : null;

  const rows: Array<{ guide: WorkGuide; similarity?: number | null }> = kind === 'sheet' ? [] :
    aiMode && query.trim()
      ? (aiRows ?? []).map((r) => ({ guide: r.guide, similarity: r.item.similarity }))
      : filtered.map((g) => ({ guide: g }));
  const sheetRows: SheetDocSummary[] = useMemo(() => {
    if (kind === 'doc' || category || status || source || aiMode) return [];
    const q = query.trim().toLowerCase();
    return (sheetsQ.data ?? []).filter((d) => !q || d.title.toLowerCase().includes(q) || (d.sourceFilename ?? '').toLowerCase().includes(q));
  }, [sheetsQ.data, kind, category, status, source, aiMode, query]);

  // 「재게시 필요」 문서를 차례로 게시한다. Confluence 쪽이 앞선 문서는 덮지 않고(conflict) 건너뛴다.
  const republishAll = async () => {
    setBulkOpen(false);
    const targets = republishTargets;
    if (targets.length === 0) return;
    setBulkRunning(true);
    const h = runLog.begin('Confluence 일괄 재게시', `재게시 필요 ${targets.length}건 — 한 건씩 게시`);
    let ok = 0; let skipped = 0; let failed = 0;
    for (const g of targets) {
      try {
        const res = await exportMut.mutateAsync({ guideId: g.id });
        if (res.status === 'ok') {
          ok += 1;
          for (const w of res.warnings ?? []) h.log('warn', `「${g.title}」 변환 경고 — ${w}`);
        } else if (res.status === 'conflict') {
          skipped += 1;
          h.log('warn', `「${g.title}」 건너뜀 · Confluence 가 v${res.remoteVersion ?? '?'} 로 앞서 있음`
            + `${res.remoteUpdatedBy ? ` (수정: ${res.remoteUpdatedBy})` : ''} — 행의 게시로 확인 후 게시`);
        } else {
          failed += 1;
          h.log('error', `「${g.title}」 실패 · 상태 ${res.status}${res.detail ? ` — ${res.detail}` : ''}`);
        }
      } catch (e) {
        failed += 1;
        h.log('error', `「${g.title}」 실패 — ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    h.log(failed ? 'error' : skipped ? 'warn' : 'info', `합계 — 게시 ${ok} · 건너뜀 ${skipped} · 실패 ${failed}`);
    h.end();
    setBulkRunning(false);
    if (failed || skipped) toast.error('일괄 재게시 일부 미완료', `게시 ${ok} · 건너뜀 ${skipped} · 실패 ${failed}`);
    else toast.success('일괄 재게시 완료', `${ok}건 게시`);
  };

  return (
    <PageShell density="hub" className="space-y-4">
      {/* 헤더 + 툴바 */}
      <PageHeader
        title="문서 관리"
        titleExtra={<InfoHint label="문서 관리" text={'파트 문서를 한곳에서 관리하고 Confluence 와 동기화합니다.\n가져온 문서는 AI 검색·LLM 학습 소스로 자동 편입됩니다.'} />}
        actions={
          <>
          <button
            type="button" onClick={() => navigate('/work-guides/new')}
            className="h-8 inline-flex items-center gap-1.5 px-3 rounded-xl border border-border bg-secondary text-sm font-medium hover:bg-secondary/80"
          >
            <FilePlus2 className="w-4 h-4" /> 새 문서
          </button>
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
      />

      {/* 동기화가 어긋난 문서가 있을 때만 — 정상이면 아무것도 그리지 않는다 */}
      {needSyncCount > 0 && (
        <div role="status" className="flex flex-wrap items-center gap-2 rounded-xl border border-status-warning/40 bg-status-warning/10 px-3 py-2 text-sm">
          <AlertTriangle className="h-4 w-4 flex-none text-status-warning" aria-hidden />
          <span className="text-status-warning">동기화 필요 <span className="font-semibold tabular-nums">{needSyncCount}</span>건</span>
          <InfoHint text={'재게시 필요: PEP 에서 고친 뒤 Confluence 에 아직 게시하지 않음.\n동기화 오류: 마지막 게시·가져오기 실패 — 행의 배지에 사유.'} />
          <div className="ml-auto flex items-center gap-1.5">
            {source !== 'needSync' && (
              <button
                type="button" onClick={() => setSource('needSync')}
                className="inline-flex h-7 items-center px-2.5 rounded-xl border border-border bg-card text-xs font-medium hover:bg-secondary"
              >
                보기
              </button>
            )}
            {republishTargets.length > 0 && (
              <button
                type="button" onClick={() => setBulkOpen(true)} disabled={!canOperate || bulkRunning}
                title={withHint(`재게시 필요 ${republishTargets.length}건을 차례로 게시`)}
                aria-label={ariaWithHint(`재게시 ${republishTargets.length}건`)}
                className="inline-flex h-7 items-center gap-1.5 px-2.5 rounded-xl bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {bulkRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UploadCloud className="h-3.5 w-3.5" />}
                재게시 {republishTargets.length}건
              </button>
            )}
          </div>
        </div>
      )}

      {/* 검색 + 필터 */}
      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input
            value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder={aiMode ? '의미 기반 검색 — 예: etcd 스냅샷 복구 방법' : '제목·내용·태그 검색'}
            className={cn(fieldClass, 'w-full h-8 pl-9 pr-3 text-sm')}
          />
        </div>
        <button
          type="button" onClick={() => setAiMode((v) => !v)} aria-pressed={aiMode}
          title="임베딩 기반 의미 검색 (Ollama 미기동 시 일반 검색으로 폴백)"
          className={`h-8 inline-flex items-center gap-1.5 px-3 rounded-xl border text-sm font-medium transition-colors ${
            aiMode ? 'bg-primary/10 text-primary border-primary/40'
              : 'bg-card border-border text-muted-foreground hover:text-foreground'
          }`}
        >
          <ScanSearch className="w-4 h-4" /> AI 검색
        </button>
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="종류 필터"
          className={cn(fieldClass, 'h-8 px-3 text-sm')}>
          <option value="">종류: 전체</option>
          <option value="doc">문서</option>
          <option value="sheet">시트</option>
        </select>
        <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="분류 필터"
          className={cn(fieldClass, 'h-8 px-3 text-sm')}>
          <option value="">분류: 전체</option>
          {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="상태 필터"
          className={cn(fieldClass, 'h-8 px-3 text-sm')}>
          <option value="">상태: 전체</option>
          {STATUS_KEYS.map((k) => <option key={k} value={k}>{guideStatusCfg(k).label}</option>)}
        </select>
        <select value={source} onChange={(e) => setSource(e.target.value)} aria-label="출처 필터"
          className={cn(fieldClass, 'h-8 px-3 text-sm')}>
          <option value="">출처: 전체</option>
          <option value="pep">PEP 작성</option>
          <option value="confluence">Confluence 연동</option>
          <option value="needSync">동기화 필요</option>
        </select>
      </div>

      {aiMode && query.trim() && aiSearch.data && !aiSearch.data.embeddingAvailable && (
        <p className="flex items-center gap-1 text-xs text-status-warning">
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden /> 의미 검색 불가 — 일반 검색 결과
          <InfoHint text="Ollama 임베딩 모델이 떠 있지 않거나 문서 임베딩이 아직 계산되지 않았습니다." />
        </p>
      )}

      {/* 문서 테이블 */}


      <MacCard title="문서" bodyPadding="p-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground border-b border-border">
                <th className="px-4 py-2.5 font-medium">제목</th>
                <th className="px-3 py-2.5 font-medium">종류</th>
                <th className="px-3 py-2.5 font-medium">분류</th>
                <th className="px-3 py-2.5 font-medium">상태</th>
                <th className="px-3 py-2.5 font-medium">작성자</th>
                <th className="px-3 py-2.5 font-medium">출처</th>
                <th className="px-3 py-2.5 font-medium">동기화</th>
                <th className="px-3 py-2.5 font-medium">수정일</th>
                <th className="px-3 py-2.5" aria-label="행 동작" />
              </tr>
            </thead>
            <tbody>
              {rows.map(({ guide, similarity }) => {
                const st = guideStatusCfg(guide.status);
                return (
                  <tr
                    key={guide.id}
                    onClick={() => navigate(`/work-guides/${guide.id}`)}
                    className="border-b border-border last:border-b-0 hover:bg-secondary/50 cursor-pointer group"
                  >
                    <td className="px-4 py-2.5">
                      {/* 제목은 링크 — 키보드(Tab·Enter)·스크린리더로도 읽기 화면을 연다. 행 클릭은 마우스 편의. */}
                      <Link
                        to={`/work-guides/${guide.id}`} onClick={(e) => e.stopPropagation()}
                        className="font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary rounded"
                      >
                        {guide.title}
                      </Link>
                      {similarity != null && (
                        <div className="text-xs text-primary">유사도 {(similarity * 100).toFixed(0)}%</div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-muted-foreground">문서</td>
                    <td className="px-3 py-2.5 text-muted-foreground">{guide.category || '—'}</td>
                    <td className="px-3 py-2.5">
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-xs font-medium ${st.cls}`}>{st.icon}{st.label}</span>
                    </td>
                    <td className="px-3 py-2.5 text-muted-foreground">{guide.author || '—'}</td>
                    <td className="px-3 py-2.5">
                      <span className={`px-2 py-0.5 rounded text-xs font-medium ${
                        guide.confluencePageId || guide.source === 'confluence'
                          ? 'bg-chart-1/15 text-chart-1-text' : 'bg-secondary text-muted-foreground'
                      }`}>
                        {guide.confluencePageId || guide.source === 'confluence' ? 'Confluence' : 'PEP'}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      {guide.confluencePageId
                        ? <SyncStatusBadge guide={guide} showVersion />
                        : <span className="text-muted-foreground">—</span>}
                    </td>
                    <td className="px-3 py-2.5 text-muted-foreground tabular-nums whitespace-nowrap">
                      {(guide.updatedAt || '').slice(0, 10)}
                    </td>
                    <td className="px-3 py-2.5">
                      <div
                        className="flex items-center justify-end gap-1"
                        onClick={(e) => e.stopPropagation()}
                      >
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
                          type="button" onClick={() => navigate(`/work-guides/${guide.id}/edit`)}
                          className="p-1.5 rounded-xl text-muted-foreground hover:text-foreground hover:bg-secondary"
                          aria-label="편집" title="편집"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {sheetRows.map((d) => (
                <tr key={`sheet-${d.id}`} onClick={() => navigate(`/sheets/${d.id}`)}
                  className="border-b border-border last:border-b-0 hover:bg-secondary/50 cursor-pointer">
                  <td className="px-4 py-2.5">
                    <Link to={`/sheets/${d.id}`} onClick={(e) => e.stopPropagation()}
                      className="font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary rounded"
                      title={`${d.tabCount}개 시트 · ${d.cellCount.toLocaleString()}칸`}>
                      {d.title}
                    </Link>
                  </td>
                  <td className="px-3 py-2.5 text-muted-foreground">시트</td>
                  <td className="px-3 py-2.5 text-muted-foreground">—</td>
                  <td className="px-3 py-2.5 text-muted-foreground">—</td>
                  <td className="px-3 py-2.5 text-muted-foreground">{d.owner || '—'}</td>
                  <td className="px-3 py-2.5">
                    <span className="px-2 py-0.5 rounded text-xs font-medium bg-secondary text-muted-foreground" title={d.sourceFilename ?? undefined}>
                      {d.source === 'pep' ? 'PEP' : d.source.toUpperCase()}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-muted-foreground">—</td>
                  <td className="px-3 py-2.5 text-muted-foreground tabular-nums whitespace-nowrap">{(d.updatedAt || '').slice(0, 10)}</td>
                  <td className="px-3 py-2.5" aria-label="행 동작 없음" />
                </tr>
              ))}
            </tbody>
          </table>
          {listLoading ? (
            <LoadingState />
          ) : listError ? (
            <ErrorState
              error={listError.error}
              title={isError ? '문서 목록을 불러오지 못했습니다' : 'AI 검색에 실패했습니다'}
              onRetry={listError.retry}
            />
          ) : rows.length === 0 && sheetRows.length === 0 && (
            <div className="py-10">
              <EmptyState
                title={query.trim() ? '검색 결과가 없습니다' : '문서가 없습니다'}
                description={query.trim() ? '다른 검색어나 필터를 시도해 보세요.' : '새 문서를 작성하거나 Confluence 에서 가져오세요.'}
              />
            </div>
          )}
        </div>
      </MacCard>

      <ConfluenceImportModal open={importOpen} onClose={() => setImportOpen(false)} />
      <ConfirmDialog
        open={bulkOpen}
        title={`재게시 ${republishTargets.length}건`}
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
