// LLM 위키(`/llm-wiki`) — 사내 DevOps MD 문서를 RAG 근거로 쓰는 지식층.
// 탭: 위키 페이지(LLM 이 여러 문서를 합친 주제 요약 — 관리자 승인본) / 원문 문서(소스에서 읽은 MD, 청크) /
// 소스(Git·서버 경로·업로드 + 동기화) / 변경 제안(LLM 초안·해결 이슈 환류 — 승인해야 반영) / 검색.
// 동기화·초안 작성은 SSE 실행 로그와 함께(관리자는 git clone 같은 실행 명령 줄까지 본다).
import { useMemo, useRef, useState } from 'react';
import { BookMarked, FileText, GitBranch, Library, Plus, RefreshCw, Search, Sparkles, Trash2, Upload } from 'lucide-react';
import { pickParam, useUrlParams } from '@/hooks/useUrlParams';
import { useAuthStore } from '@/stores/authStore';
import { useLogPref } from '@/hooks/useLogPref';
import { streamLogged, useRunLog } from '@/hooks/useRunLog';
import {
  useCreateLlmWikiPage, useDecideLlmWikiProposal, useDeleteLlmWikiPage, useDeleteLlmWikiSource, useInvalidateLlmOps,
  useLlmWikiChunks, useLlmWikiDocument, useLlmWikiDocuments, useLlmWikiPage, useLlmWikiPages, useLlmWikiProposals,
  useLlmWikiSearch, useLlmWikiSources, usePreviewConfluenceSource, useSaveLlmWikiSource,
} from '@/hooks/useLlmOps';
import { llmWikiApi } from '@/services/api';
import { cn, formatApiError, formatRelativeTime } from '@/lib/utils';
import {
  ConfirmDialog, EmptyState, ErrorState, InfoHint, LoadingState, PageShell, RunLogPanel, SegTabs, SwitchToggle, useToast,
} from '@/components/common';
import { PageHeader } from '@/components/common/PageHeader';
import { MacCard } from '@/components/ui/MacCard';
import { Markdown } from '@/components/llm-ops';
import type { LlmOpsRun, LlmWikiProposal, LlmWikiSource, LlmWikiSourceInput } from '@/types';

import { fieldClass } from '@/components/ui/input';
const TABS = ['pages', 'docs', 'sources', 'proposals', 'search'] as const;
type Tab = typeof TABS[number];

const INPUT = cn(fieldClass, 'w-full px-3 py-2 text-sm');
const BTN = 'inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-1.5 text-sm text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';
const BTN_PRIMARY = 'inline-flex items-center gap-1.5 rounded-xl bg-primary px-3 py-1.5 text-sm text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';
const ADMIN_ONLY = '관리자만 할 수 있습니다';

const KIND_LABEL: Record<LlmWikiSource['kind'], string> = { git: 'Git', path: '서버 경로', upload: '업로드', confluence: 'Confluence' };

function syncSummary(run: LlmOpsRun): string {
  const s = run.summary as Record<string, number>;
  if (run.status === 'failed') return `실패 — ${run.error ?? ''}`;
  return `문서 ${s.documents ?? 0} · 추가 ${s.added ?? 0} · 변경 ${s.changed ?? 0} · 삭제 ${s.removed ?? 0} · 새 청크 ${s.chunks ?? 0}`
    + ` · 임베딩 ${s.embedded ?? 0}${s.embedFailed ? ` (실패 ${s.embedFailed})` : ''}${s.proposals ? ` · 제안 ${s.proposals}` : ''}`;
}

export function LlmWikiPage() {
  const toast = useToast();
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const [params, setParams] = useUrlParams({ tab: '', page: '', doc: '', line: '', q: '' });
  const tab: Tab = pickParam(params.tab, TABS, params.doc ? 'docs' : 'pages');
  const proposalsQ = useLlmWikiProposals('open');
  const invalidate = useInvalidateLlmOps();

  const runLog = useRunLog();
  const [showLog, setShowLog] = useLogPref('llm-wiki-run');

  const openCount = proposalsQ.data?.length ?? 0;
  const tabs = [
    ['pages', '위키 페이지'], ['docs', '원문 문서'], ['sources', '소스'],
    ['proposals', openCount ? `변경 제안 ${openCount}` : '변경 제안'], ['search', '검색'],
  ] as const;

  const runStream = async (title: string, first: string, url: string, body: unknown) => {
    const res = await streamLogged<{ run: LlmOpsRun; proposal?: LlmWikiProposal | null }>(runLog, {
      title, first, url, body,
      summarize: ({ run, proposal }) => [[run.status === 'failed' ? 'error' : 'info',
        run.kind === 'wiki_compile'
          ? (proposal ? `변경 제안을 만들었습니다 — 「변경 제안」 탭에서 승인하세요` : `초안을 만들지 못했습니다${run.error ? ` — ${run.error}` : ''}`)
          : syncSummary(run)]],
    });
    await invalidate();
    if (!res.ok && !res.aborted) {
      toast.error(`${title} 실패`, res.error instanceof Error && !('response' in res.error) ? res.error.message : formatApiError(res.error));
    }
    return res;
  };

  return (
    <PageShell density="hub" className="flex flex-col gap-4">
      <PageHeader title="LLM 위키" icon={Library}
        titleExtra={<InfoHint text="사내 DevOps MD 문서를 헤딩 단위로 잘라 임베딩해 두고, AI 진단·챗봇·장애 분석이 근거로 인용한다. 위키 페이지는 LLM 이 여러 문서를 합친 주제 요약이며, LLM 은 위키를 직접 바꾸지 않고 변경 제안만 만든다 — 관리자가 승인해야 반영된다." />} />
      <SegTabs label="LLM 위키 보기" mode="tabs" value={tab} onChange={(t) => setParams({ tab: t })} options={tabs} />

      {tab === 'pages' && <PagesTab isAdmin={isAdmin} pageId={params.page} onPick={(id) => setParams({ page: id })}
        runStream={runStream} running={runLog.running} />}
      {tab === 'docs' && <DocsTab docId={params.doc} line={Number(params.line) || 0} onPick={(id) => setParams({ doc: id, line: null })} />}
      {tab === 'sources' && <SourcesTab isAdmin={isAdmin} runStream={runStream} running={runLog.running} />}
      {tab === 'proposals' && <ProposalsTab isAdmin={isAdmin} />}
      {tab === 'search' && <SearchTab q={params.q} onQ={(q) => setParams({ q })} onOpenDoc={(id, line) => setParams({ tab: 'docs', doc: id, line: String(line) })} />}

      {(tab === 'pages' || tab === 'sources') && (
        <RunLogPanel run={runLog} show={showLog} onShowChange={setShowLog}
          idleHint="동기화·초안 작성을 실행하면 읽기·변경 판정·청크·임베딩·LLM 호출 과정이 여기에 실시간으로 쌓입니다." />
      )}
    </PageShell>
  );
}

type RunStream = (title: string, first: string, url: string, body: unknown) => Promise<unknown>;

// ── 위키 페이지 ──────────────────────────────────────────────────────────────

function PagesTab({ isAdmin, pageId, onPick, runStream, running }: {
  isAdmin: boolean; pageId: string; onPick: (id: string) => void; runStream: RunStream; running: boolean;
}) {
  const toast = useToast();
  const pagesQ = useLlmWikiPages();
  const pages = useMemo(() => pagesQ.data ?? [], [pagesQ.data]);
  const current = pageId || pages[0]?.id || '';
  const pageQ = useLlmWikiPage(current || null);
  const chunksQ = useLlmWikiChunks(pageQ.data?.sourceChunkIds ?? []);
  const create = useCreateLlmWikiPage();
  const del = useDeleteLlmWikiPage();
  const [title, setTitle] = useState('');
  const [topic, setTopic] = useState('');
  const [confirmDel, setConfirmDel] = useState(false);

  const add = async () => {
    try {
      const p = await create.mutateAsync({ title: title.trim(), topic: topic.trim() || undefined });
      setTitle(''); setTopic('');
      onPick(p.id);
      toast.success('페이지를 만들었습니다', '「초안 만들기」로 관련 문서를 모아 LLM 초안을 받으세요.');
    } catch (e) {
      toast.error('페이지를 만들지 못했습니다', formatApiError(e));
    }
  };

  const page = pageQ.data;
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
      <MacCard title="페이지" bodyPadding="p-0">
        {pagesQ.isError ? <ErrorState compact error={pagesQ.error} title="페이지를 불러오지 못했습니다" onRetry={() => { void pagesQ.refetch(); }} />
          : pagesQ.isLoading ? <LoadingState /> : pages.length === 0 ? (
            <EmptyState compact icon={BookMarked} title="위키 페이지 없음" />
          ) : (
            <ul>
              {pages.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => onPick(p.id)} aria-current={p.id === current ? 'true' : undefined}
                    className={cn('flex w-full items-center justify-between gap-2 border-b border-border px-3 py-2 text-left text-sm hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      p.id === current && 'bg-secondary')}>
                    <span className="min-w-0 truncate text-foreground" title={p.topic}>{p.title}</span>
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                      {p.version ? `v${p.version}` : '초안 없음'}{p.openProposals ? ` · 제안 ${p.openProposals}` : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        <div className="space-y-2 border-t border-border p-3">
          <input aria-label="새 페이지 제목" placeholder="새 페이지 제목 (예: etcd 운영)" value={title}
            onChange={(e) => setTitle(e.target.value)} className={INPUT} />
          <input aria-label="주제 질의" placeholder="관련 문서를 찾을 질의 (비우면 제목)" value={topic}
            onChange={(e) => setTopic(e.target.value)} className={INPUT} />
          <button type="button" className={cn(BTN, 'w-full justify-center')} disabled={!isAdmin || !title.trim() || create.isPending}
            title={isAdmin ? '페이지 만들기' : ADMIN_ONLY} onClick={() => { void add(); }}>
            <Plus className="h-4 w-4" aria-hidden /> 페이지 만들기
          </button>
        </div>
      </MacCard>

      <MacCard
        title={page?.title ?? '페이지'}
        titleExtra={page ? (
          <span className="text-xs text-muted-foreground tabular-nums">
            {page.version ? `v${page.version} · ${page.approvedBy ?? ''} 승인` : '아직 승인된 본문 없음'}
            {page.updatedAt ? ` · ${formatRelativeTime(page.updatedAt)}` : ''}
          </span>
        ) : undefined}
        actions={page ? (
          <span className="flex items-center gap-1.5">
            <button type="button" className={BTN} disabled={!isAdmin || running}
              title={isAdmin ? '관련 원문 조각으로 LLM 초안을 만들어 변경 제안으로 남긴다(페이지는 바뀌지 않는다)' : ADMIN_ONLY}
              onClick={() => { void runStream(`'${page.title}' 초안`, `초안 요청 — 질의 '${page.topic || page.title}'`, llmWikiApi.draftStreamUrl(page.id), {}); }}>
              <Sparkles className="h-4 w-4" aria-hidden /> 초안 만들기
            </button>
            <button type="button" disabled={!isAdmin} onClick={() => setConfirmDel(true)}
              title={isAdmin ? '페이지 삭제' : ADMIN_ONLY} aria-label="페이지 삭제"
              className="rounded-xl p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <Trash2 className="h-4 w-4" aria-hidden />
            </button>
          </span>
        ) : undefined}
      >
        {!current ? (
          <EmptyState compact icon={BookMarked} title="페이지를 고르세요" />
        ) : pageQ.isLoading ? <LoadingState /> : !page ? null : (
          <div className="space-y-4">
            {page.bodyMd ? <Markdown text={page.bodyMd} /> : <p className="text-sm text-muted-foreground">승인된 본문이 없습니다.</p>}
            {(chunksQ.data?.length ?? 0) > 0 && (
              <details className="border-t border-border pt-2">
                <summary className="cursor-pointer text-xs text-muted-foreground">근거 원문 {chunksQ.data?.length}개</summary>
                <ol className="mt-1 space-y-0.5 text-xs">
                  {chunksQ.data?.map((c, i) => (
                    <li key={c.id} className="text-muted-foreground">
                      [{i + 1}] <a href={`/llm-wiki?tab=docs&doc=${c.documentId}&line=${c.lineFrom}`} className="text-primary hover:underline">{c.path}:{c.lineFrom}</a> · {c.headingPath}
                    </li>
                  ))}
                </ol>
              </details>
            )}
            {(page.history?.length ?? 0) > 0 && (
              <details>
                <summary className="cursor-pointer text-xs text-muted-foreground">이력 {page.history?.length}건</summary>
                <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                  {page.history?.map((h) => <li key={h.version}>v{h.version} · {h.by} · {formatRelativeTime(h.at)} · {h.reason}</li>)}
                </ul>
              </details>
            )}
          </div>
        )}
      </MacCard>
      <ConfirmDialog open={confirmDel} title="페이지를 삭제할까요?" description={`'${page?.title ?? ''}' 와 그 변경 제안이 함께 지워집니다.`}
        confirmLabel="삭제" danger onCancel={() => setConfirmDel(false)}
        onConfirm={() => {
          setConfirmDel(false);
          if (!page) return;
          del.mutate(page.id, { onSuccess: () => onPick(''), onError: (e) => toast.error('삭제하지 못했습니다', formatApiError(e)) });
        }} />
    </div>
  );
}

// ── 원문 문서 ────────────────────────────────────────────────────────────────

function DocsTab({ docId, line, onPick }: { docId: string; line: number; onPick: (id: string) => void }) {
  const [filter, setFilter] = useState('');
  const sourcesQ = useLlmWikiSources();
  const [sourceId, setSourceId] = useState('');
  const docsQ = useLlmWikiDocuments(sourceId, filter.trim());
  const docQ = useLlmWikiDocument(docId || null);
  const doc = docQ.data;
  const lines = useMemo(() => (doc?.content ?? '').split('\n'), [doc?.content]);
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
      <MacCard title="문서" bodyPadding="p-0">
        <div className="space-y-2 border-b border-border p-3">
          <select aria-label="소스" value={sourceId} onChange={(e) => setSourceId(e.target.value)} className={INPUT}>
            <option value="">모든 소스</option>
            {(sourcesQ.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <input aria-label="경로·제목 필터" placeholder="경로·제목" value={filter} onChange={(e) => setFilter(e.target.value)} className={INPUT} />
        </div>
        {docsQ.isError ? <ErrorState compact error={docsQ.error} title="문서를 불러오지 못했습니다" onRetry={() => { void docsQ.refetch(); }} />
          : docsQ.isLoading ? <LoadingState /> : (docsQ.data ?? []).length === 0 ? (
            <EmptyState compact icon={FileText} title="문서 없음" />
          ) : (
            <ul className="max-h-[640px] overflow-y-auto">
              {(docsQ.data ?? []).map((d) => (
                <li key={d.id}>
                  <button type="button" onClick={() => onPick(d.id)} aria-current={d.id === docId ? 'true' : undefined} title={d.title}
                    className={cn('block w-full truncate border-b border-border px-3 py-1.5 text-left font-mono text-xs hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      d.id === docId ? 'bg-secondary text-foreground' : 'text-muted-foreground')}>
                    {d.path}
                  </button>
                </li>
              ))}
            </ul>
          )}
      </MacCard>
      <MacCard title={doc ? doc.path : '문서'}
        titleExtra={doc ? <span className="text-xs text-muted-foreground tabular-nums">{doc.sourceName} · {doc.lineCount}줄 · 청크 {doc.chunks.length}
          {doc.sourceUrl && <> · <a href={doc.sourceUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">원문</a></>}</span> : undefined}>
        {!docId ? <EmptyState compact icon={FileText} title="문서를 고르세요" />
          : docQ.isLoading ? <LoadingState />
            : docQ.isError ? <ErrorState compact error={docQ.error} title="문서를 불러오지 못했습니다" onRetry={() => { void docQ.refetch(); }} />
              : doc ? (
                <div className="space-y-3">
                  <details>
                    <summary className="cursor-pointer text-xs text-muted-foreground">청크 {doc.chunks.length}개</summary>
                    <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                      {doc.chunks.map((c) => <li key={c.id}>#{c.ordinal} · {c.lineFrom}–{c.lineTo}행 · {c.chars}자 · {c.headingPath}</li>)}
                    </ul>
                  </details>
                  <pre className="max-h-[640px] overflow-auto rounded-md bg-muted p-3 font-mono text-xs leading-relaxed text-foreground">
                    {lines.map((l, i) => (
                      <div key={i} ref={i + 1 === line ? (el) => { el?.scrollIntoView({ block: 'center' }); } : undefined}
                        className={cn(i + 1 === line && 'bg-primary/15')}>
                        <span className="mr-3 inline-block w-10 select-none text-right text-muted-foreground">{i + 1}</span>{l}
                      </div>
                    ))}
                  </pre>
                </div>
              ) : null}
      </MacCard>
    </div>
  );
}

// ── 소스 ─────────────────────────────────────────────────────────────────────

const EMPTY_SOURCE: LlmWikiSourceInput = {
  name: '', kind: 'git', config: {}, includeGlobs: ['**/*.md'], excludeGlobs: [], credentialRef: null, scheduleCron: null, enabled: true,
};

function SourcesTab({ isAdmin, runStream, running }: { isAdmin: boolean; runStream: RunStream; running: boolean }) {
  const toast = useToast();
  const sourcesQ = useLlmWikiSources();
  const save = useSaveLlmWikiSource();
  const del = useDeleteLlmWikiSource();
  const [editing, setEditing] = useState<{ id?: string; body: LlmWikiSourceInput } | null>(null);
  const [confirmDel, setConfirmDel] = useState<LlmWikiSource | null>(null);
  const fileRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const submit = async () => {
    if (!editing) return;
    try {
      await save.mutateAsync(editing);
      setEditing(null);
      toast.success('소스를 저장했습니다');
    } catch (e) {
      toast.error('소스를 저장하지 못했습니다', formatApiError(e));
    }
  };

  const upload = (s: LlmWikiSource, file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    void runStream(`${s.name} 업로드`, `업로드 — ${file.name} (${Math.round(file.size / 1024)}KiB)`, llmWikiApi.uploadStreamUrl(s.id), fd);
  };

  const b = editing?.body;
  const setB = (patch: Partial<LlmWikiSourceInput>) => setEditing((v) => (v ? { ...v, body: { ...v.body, ...patch } } : v));
  const setCfg = (k: string, val: string) => setB({ config: { ...(b?.config ?? {}), [k]: val } });

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
      <MacCard title="문서 소스" bodyPadding="p-0"
        actions={(
          <button type="button" className={BTN} disabled={!isAdmin} title={isAdmin ? '소스 추가' : ADMIN_ONLY}
            onClick={() => setEditing({ body: { ...EMPTY_SOURCE } })}>
            <Plus className="h-4 w-4" aria-hidden /> 소스 추가
          </button>
        )}>
        {sourcesQ.isError ? <ErrorState compact error={sourcesQ.error} title="소스를 불러오지 못했습니다" onRetry={() => { void sourcesQ.refetch(); }} />
          : sourcesQ.isLoading ? <LoadingState /> : (sourcesQ.data ?? []).length === 0 ? (
            <EmptyState compact icon={GitBranch} title="등록된 소스 없음" />
          ) : (
            <ul>
              {(sourcesQ.data ?? []).map((s) => (
                <li key={s.id} className="flex items-start gap-3 border-b border-border px-3 py-2.5 last:border-b-0">
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="flex items-center gap-2">
                      <span className="font-medium text-foreground">{s.name}</span>
                      <span className="rounded-md bg-secondary px-1.5 text-xs text-muted-foreground">{KIND_LABEL[s.kind]}</span>
                      {!s.enabled && <span className="text-xs text-muted-foreground">꺼짐</span>}
                    </p>
                    <p className="truncate font-mono text-xs text-muted-foreground" title={s.config.url ?? s.config.root ?? confluenceScope(s.config)}>
                      {s.kind === 'git' ? `${s.config.url ?? ''}${s.config.branch ? ` @${s.config.branch}` : ''}${s.config.subdir ? ` /${s.config.subdir}` : ''}`
                        : s.kind === 'path' ? s.config.root
                          : s.kind === 'confluence' ? confluenceScope(s.config) : '화면 업로드(.zip · .md)'}
                    </p>
                    <p className="text-xs tabular-nums text-muted-foreground">
                      문서 {s.docCount} · 청크 {s.chunkCount}
                      {s.lastSyncAt ? ` · ${formatRelativeTime(s.lastSyncAt)} ${s.lastSyncStatus === 'failed' ? '실패' : s.lastSyncStatus === 'partial' ? '일부 임베딩 실패' : '동기화'}` : ' · 동기화 전'}
                      {s.scheduleCron ? ` · 주기 ${s.scheduleCron}` : ''}
                    </p>
                  </div>
                  <span className="flex shrink-0 items-center gap-1">
                    {s.kind === 'upload' ? (
                      <>
                        <input type="file" accept=".zip,.md,.markdown,.txt" className="hidden" aria-hidden tabIndex={-1}
                          ref={(el) => { fileRefs.current[s.id] = el; }}
                          onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(s, f); e.target.value = ''; }} />
                        <button type="button" className={BTN} disabled={!isAdmin || running} title={isAdmin ? '.zip(전체 교체) 또는 .md 하나(추가·갱신)를 올려 동기화' : ADMIN_ONLY}
                          onClick={() => fileRefs.current[s.id]?.click()}>
                          <Upload className="h-4 w-4" aria-hidden /> 업로드
                        </button>
                      </>
                    ) : (
                      <button type="button" className={BTN_PRIMARY} disabled={!isAdmin || running} title={isAdmin ? '바뀐 문서만 다시 자르고 임베딩' : ADMIN_ONLY}
                        onClick={() => { void runStream(`${s.name} 동기화`, `동기화 요청 — ${KIND_LABEL[s.kind]}`, llmWikiApi.syncStreamUrl(s.id), {}); }}>
                        <RefreshCw className="h-4 w-4" aria-hidden /> 동기화
                      </button>
                    )}
                    <button type="button" className={BTN} disabled={!isAdmin} title={isAdmin ? '편집' : ADMIN_ONLY}
                      onClick={() => setEditing({ id: s.id, body: { name: s.name, kind: s.kind, config: s.config, includeGlobs: s.includeGlobs, excludeGlobs: s.excludeGlobs, credentialRef: s.credentialRef, scheduleCron: s.scheduleCron, enabled: s.enabled } })}>
                      편집
                    </button>
                    <button type="button" disabled={!isAdmin} onClick={() => setConfirmDel(s)} title={isAdmin ? '소스 삭제' : ADMIN_ONLY} aria-label="소스 삭제"
                      className="rounded-xl p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
      </MacCard>

      <MacCard title={editing ? (editing.id ? '소스 편집' : '새 소스') : '소스 설정'}>
        {!editing || !b ? (
          <p className="text-sm text-muted-foreground">소스를 추가하거나 편집을 누르세요.</p>
        ) : (
          <form className="space-y-3 text-sm" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
            <label className="block">
              <span className="mb-1 block text-muted-foreground">이름</span>
              <input value={b.name} onChange={(e) => setB({ name: e.target.value })} className={INPUT} required />
            </label>
            <div>
              <span className="mb-1 block text-muted-foreground">종류</span>
              {editing.id ? <p className="text-foreground">{KIND_LABEL[b.kind]}</p> : (
                <SegTabs label="소스 종류" value={b.kind} onChange={(k) => setB({ kind: k, config: {}, scheduleCron: k === 'upload' ? null : b.scheduleCron })}
                  options={[['git', 'Git'], ['confluence', 'Confluence'], ['path', '서버 경로'], ['upload', '업로드']] as const} />
              )}
            </div>
            {b.kind === 'git' && (
              <>
                <label className="block"><span className="mb-1 block text-muted-foreground">URL (HTTPS)</span>
                  <input value={b.config.url ?? ''} onChange={(e) => setCfg('url', e.target.value)} placeholder="https://git.example.com/devops/docs.git" className={cn(INPUT, 'font-mono')} /></label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block"><span className="mb-1 block text-muted-foreground">브랜치</span>
                    <input value={b.config.branch ?? ''} onChange={(e) => setCfg('branch', e.target.value)} placeholder="기본 브랜치" className={INPUT} /></label>
                  <label className="block"><span className="mb-1 block text-muted-foreground">하위 폴더</span>
                    <input value={b.config.subdir ?? ''} onChange={(e) => setCfg('subdir', e.target.value)} placeholder="docs" className={INPUT} /></label>
                </div>
                <label className="block">
                  <span className="mb-1 flex items-center gap-1 text-muted-foreground">토큰 참조 <InfoHint text="토큰은 여기 저장하지 않는다. Settings ▸ AI·LLM ▸ 자격 증명에 등록한 이름을 credential:<이름> 으로, 또는 서버 환경변수를 env:<변수> 로 참조한다. 공개 저장소면 비운다." /></span>
                  <input value={b.credentialRef ?? ''} onChange={(e) => setB({ credentialRef: e.target.value || null })} placeholder="credential:git-docs" className={cn(INPUT, 'font-mono')} />
                </label>
              </>
            )}
            {b.kind === 'path' && (
              <label className="block"><span className="mb-1 flex items-center gap-1 text-muted-foreground">서버 디렉터리 <InfoHint text="백엔드 컨테이너 안의 경로(볼륨 마운트). LLM_WIKI_PATH_ROOTS 를 정하면 그 아래만 허용된다." /></span>
                <input value={b.config.root ?? ''} onChange={(e) => setCfg('root', e.target.value)} placeholder="/data/devops-docs" className={cn(INPUT, 'font-mono')} /></label>
            )}
            {b.kind === 'confluence' && <ConfluenceFields config={b.config} setCfg={setCfg} />}
            {b.kind !== 'confluence' && (
              <>
                <label className="block"><span className="mb-1 block text-muted-foreground">포함 패턴 (쉼표)</span>
                  <input value={b.includeGlobs.join(', ')} onChange={(e) => setB({ includeGlobs: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} className={cn(INPUT, 'font-mono')} /></label>
                <label className="block"><span className="mb-1 block text-muted-foreground">제외 패턴 (쉼표)</span>
                  <input value={b.excludeGlobs.join(', ')} onChange={(e) => setB({ excludeGlobs: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} placeholder="archive/**" className={cn(INPUT, 'font-mono')} /></label>
              </>
            )}
            {b.kind !== 'upload' && (
              <label className="block"><span className="mb-1 flex items-center gap-1 text-muted-foreground">주기 동기화 cron <InfoHint text="비우면 수동 동기화만. 시간대는 LLM OPS 설정의 리포트 시간대를 따른다. 첫 동기화는 수동으로 한다." /></span>
                <input value={b.scheduleCron ?? ''} onChange={(e) => setB({ scheduleCron: e.target.value || null })} placeholder="0 6 * * *" className={cn(INPUT, 'font-mono')} /></label>
            )}
            <SwitchToggle checked={b.enabled} onChange={(v) => setB({ enabled: v })} label="켜기" />
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" className={BTN} onClick={() => setEditing(null)}>취소</button>
              <button type="submit" className={BTN_PRIMARY} disabled={!b.name.trim() || save.isPending}>저장</button>
            </div>
          </form>
        )}
      </MacCard>
      <ConfirmDialog open={!!confirmDel} title="소스를 삭제할까요?" description={`'${confirmDel?.name ?? ''}' 에서 읽은 문서·청크가 함께 지워집니다.`}
        confirmLabel="삭제" danger onCancel={() => setConfirmDel(null)}
        onConfirm={() => {
          const s = confirmDel;
          setConfirmDel(null);
          if (s) del.mutate(s.id, { onError: (e) => toast.error('삭제하지 못했습니다', formatApiError(e)) });
        }} />
    </div>
  );
}

function confluenceScope(c: LlmWikiSource['config']): string {
  if (c.cql) return `CQL ${c.cql}`;
  return [c.spaceKey && `스페이스 ${c.spaceKey}`, c.parentPageId && `상위 ${c.parentPageId}`, c.labels && `라벨 ${c.labels}`]
    .filter(Boolean).join(' · ');
}

/** Confluence 범위 입력 + 「범위 확인」(저장 전 CQL·첫 쪽 페이지를 누른 사람의 세션으로 미리 본다). */
function ConfluenceFields({ config, setCfg }: { config: LlmWikiSourceInput['config']; setCfg: (k: string, v: string) => void }) {
  const preview = usePreviewConfluenceSource();
  const r = preview.data;
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <label className="block"><span className="mb-1 block text-muted-foreground">스페이스 키</span>
          <input value={config.spaceKey ?? ''} onChange={(e) => setCfg('spaceKey', e.target.value)} placeholder="DEVOPS" className={cn(INPUT, 'font-mono')} /></label>
        <label className="block"><span className="mb-1 flex items-center gap-1 text-muted-foreground">상위 페이지 ID <InfoHint text="이 페이지 아래의 모든 하위 페이지만 가져온다. 페이지 URL 의 pageId 숫자." /></span>
          <input value={config.parentPageId ?? ''} onChange={(e) => setCfg('parentPageId', e.target.value)} placeholder="123456" className={cn(INPUT, 'font-mono')} /></label>
      </div>
      <label className="block"><span className="mb-1 flex items-center gap-1 text-muted-foreground">라벨 (쉼표) <InfoHint text="라벨 중 하나라도 붙은 페이지만. 비우면 범위 안 전체." /></span>
        <input value={config.labels ?? ''} onChange={(e) => setCfg('labels', e.target.value)} placeholder="runbook, k8s" className={INPUT} /></label>
      <label className="block"><span className="mb-1 flex items-center gap-1 text-muted-foreground">CQL (고급) <InfoHint text="직접 쓰면 위 스페이스·상위 페이지·라벨 대신 이 식을 쓴다(type = page 는 자동으로 붙는다)." /></span>
        <input value={config.cql ?? ''} onChange={(e) => setCfg('cql', e.target.value)} placeholder='space = "DEVOPS" AND title ~ "장애"' className={cn(INPUT, 'font-mono')} /></label>
      <div className="grid grid-cols-2 gap-2">
        <label className="block"><span className="mb-1 flex items-center gap-1 text-muted-foreground">최대 페이지 <InfoHint text="한 번 동기화에 읽는 페이지 상한(기본 500, 최대 3000)." /></span>
          <input type="number" min={1} max={3000} value={config.maxPages ?? ''} onChange={(e) => setCfg('maxPages', e.target.value)} placeholder="500" className={cn(INPUT, 'tabular-nums')} /></label>
        <label className="block"><span className="mb-1 flex items-center gap-1 text-muted-foreground">세션 사용자 <InfoHint text="주기 동기화가 쓸 PEP 사용자의 Confluence SSO 세션. 비우면 소스 등록자. 화면에서 누른 동기화는 누른 사람의 세션을 쓴다. 그 사용자에게 보이는 페이지만 들어오고, 들어온 문서는 PEP 사용자 모두가 검색한다." /></span>
          <input value={config.runAs ?? ''} onChange={(e) => setCfg('runAs', e.target.value)} placeholder="등록자" className={INPUT} /></label>
      </div>
      <div className="space-y-1">
        <button type="button" className={BTN} disabled={preview.isPending} onClick={() => preview.mutate(config)}>
          <Search className="h-3.5 w-3.5" aria-hidden /> 범위 확인
        </button>
        {preview.isError && <p className="text-xs text-status-critical">{formatApiError(preview.error)}</p>}
        {r && (
          <div className="space-y-1 text-xs">
            <p className="break-all font-mono text-muted-foreground">{r.cql}</p>
            {r.status !== 'ok' ? <p className="text-status-critical">{r.detail ?? r.status}</p> : (
              <>
                <p className="text-muted-foreground">첫 쪽 {r.items.length}건{r.more ? ' (더 있음)' : ''} · 최대 {r.maxPages}건</p>
                <ul className="max-h-40 overflow-auto">
                  {r.items.map((it) => (
                    <li key={it.id} className="truncate">
                      <a href={it.url} target="_blank" rel="noreferrer" className="text-primary hover:underline">{it.title}</a>
                      <span className="text-muted-foreground"> · v{it.version ?? '—'}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
      </div>
    </>
  );
}

// ── 변경 제안 ────────────────────────────────────────────────────────────────

const ORIGIN_LABEL: Record<LlmWikiProposal['origin'], string> = { compile: 'LLM 초안', finding: '해결 이슈 환류', manual: '직접 작성' };

function ProposalsTab({ isAdmin }: { isAdmin: boolean }) {
  const toast = useToast();
  const [state, setState] = useState('open');
  const q = useLlmWikiProposals(state);
  const decide = useDecideLlmWikiProposal();
  const [edits, setEdits] = useState<Record<string, string>>({});
  const act = async (p: LlmWikiProposal, decision: 'approve' | 'reject') => {
    try {
      await decide.mutateAsync({ id: p.id, decision, bodyMd: decision === 'approve' ? edits[p.id] : undefined });
      toast.success(decision === 'approve' ? '승인 — 페이지에 반영했습니다' : '거절했습니다');
    } catch (e) {
      toast.error('처리하지 못했습니다', formatApiError(e));
    }
  };
  return (
    <MacCard title="변경 제안" bodyPadding="p-0"
      actions={<SegTabs label="제안 상태" value={state} onChange={setState} options={[['open', '대기'], ['approved', '승인'], ['rejected', '거절'], ['all', '전체']] as const} />}>
      {q.isError ? <ErrorState compact error={q.error} title="제안을 불러오지 못했습니다" onRetry={() => { void q.refetch(); }} />
        : q.isLoading ? <LoadingState /> : (q.data ?? []).length === 0 ? (
          <EmptyState compact icon={Sparkles} title="제안 없음" />
        ) : (
          <ul>
            {(q.data ?? []).map((p) => (
              <li key={p.id} className="space-y-2 border-b border-border px-3 py-3 last:border-b-0">
                <p className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium text-foreground">{p.pageTitle ?? '페이지'}</span>
                  <span className="rounded-md bg-secondary px-1.5 text-xs text-muted-foreground">{ORIGIN_LABEL[p.origin]}</span>
                  <span className="text-xs text-muted-foreground">{p.reason}{p.createdAt ? ` · ${formatRelativeTime(p.createdAt)}` : ''}</span>
                  {p.state !== 'open' && <span className="text-xs text-muted-foreground">· {p.state === 'approved' ? '승인' : '거절'} {p.decidedBy ?? ''}</span>}
                </p>
                <div className="grid gap-3 lg:grid-cols-2">
                  <div>
                    <p className="mb-1 text-xs text-muted-foreground">현재 본문</p>
                    <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-2 font-mono text-xs text-foreground">{p.currentBodyMd || '(없음)'}</pre>
                  </div>
                  <div>
                    <p className="mb-1 text-xs text-muted-foreground">{p.state === 'open' && isAdmin ? '제안 본문(고쳐서 승인할 수 있다)' : '제안 본문'}</p>
                    {p.state === 'open' && isAdmin ? (
                      <textarea aria-label="제안 본문" value={edits[p.id] ?? p.bodyMd} onChange={(e) => setEdits((v) => ({ ...v, [p.id]: e.target.value }))}
                        className={cn(INPUT, 'h-80 font-mono text-xs')} />
                    ) : (
                      <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-2 font-mono text-xs text-foreground">{p.bodyMd}</pre>
                    )}
                  </div>
                </div>
                {p.state === 'open' && (
                  <div className="flex justify-end gap-2">
                    <button type="button" className={BTN} disabled={!isAdmin || decide.isPending} title={isAdmin ? '거절' : ADMIN_ONLY} onClick={() => { void act(p, 'reject'); }}>거절</button>
                    <button type="button" className={BTN_PRIMARY} disabled={!isAdmin || decide.isPending} title={isAdmin ? '승인 — 페이지 본문을 바꾸고 버전을 올린다' : ADMIN_ONLY} onClick={() => { void act(p, 'approve'); }}>승인</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
    </MacCard>
  );
}

// ── 검색 ─────────────────────────────────────────────────────────────────────

function SearchTab({ q, onQ, onOpenDoc }: { q: string; onQ: (q: string) => void; onOpenDoc: (docId: string, line: number) => void }) {
  const [draft, setDraft] = useState(q);
  const s = useLlmWikiSearch(q);
  return (
    <MacCard title="원문 검색"
      titleExtra={s.data ? <span className="text-xs text-muted-foreground">{s.data.mode === 'vector' ? '의미 검색' : '키워드 검색(임베딩 없음)'}</span> : undefined}>
      <form className="mb-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); onQ(draft.trim()); }}>
        <input aria-label="검색어" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="예: etcd 조각 모음 절차" className={INPUT} />
        <button type="submit" className={cn(BTN_PRIMARY, 'shrink-0 whitespace-nowrap')} disabled={draft.trim().length < 2}><Search className="h-4 w-4" aria-hidden /> 검색</button>
      </form>
      {s.isError ? <ErrorState compact error={s.error} title="검색하지 못했습니다" />
        : s.isFetching && !s.data ? <LoadingState />
          : q && (s.data?.items.length ?? 0) === 0 ? <EmptyState compact icon={Search} title="결과 없음" /> : (
            <ul className="space-y-3">
              {(s.data?.items ?? []).map((h) => (
                <li key={h.id} className="space-y-1">
                  <button type="button" onClick={() => onOpenDoc(h.documentId, h.lineFrom)}
                    className="text-left text-sm text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded">
                    {h.headingPath}
                  </button>
                  <p className="font-mono text-xs text-muted-foreground">
                    {h.path}:{h.lineFrom}–{h.lineTo}{h.similarity != null ? ` · 유사도 ${Math.round(h.similarity * 100)}%` : ''}
                  </p>
                  <p className="line-clamp-3 whitespace-pre-wrap text-xs text-foreground">{h.text}</p>
                </li>
              ))}
            </ul>
          )}
    </MacCard>
  );
}
