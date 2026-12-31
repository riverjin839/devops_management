import { useState, type CSSProperties, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, DownloadCloud, ExternalLink, FilePlus2, Loader2, MessageSquareShare, Pencil, Send, UploadCloud } from 'lucide-react';
import { MacCard } from '@/components/ui/MacCard';
import { EmptyState, ErrorState, InfoHint, LoadingState, MorphChevron, PageShell, ResizeHandle, SegTabs, useToast } from '@/components/common';
import { PageHeader } from '@/components/common/PageHeader';
import { RichContent } from '@/components/editor';
import { Markdown } from '@/components/llm-ops';
import {
  ConfluenceExportDialog, ConfluencePullConfirm, DOC_TYPE_LABEL, KIND_LABEL, serviceLabel,
} from '@/components/documents';
import { GuideCommentsPanel, GuideHistoryPanel } from '@/components/documents/GuidePanels';
import { BTN, BTN_PRIMARY, SHEET_TD } from '@/components/manager/shared';
import { useDocDetail, useDocRelated } from '@/hooks/useDocIndex';
import { useWorkGuides } from '@/hooks/useWorkGuide';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useGuardedPull } from '@/hooks/useGuardedPull';
import { useRunLog } from '@/hooks/useRunLog';
import { useSidebarStore } from '@/stores/sidebarStore';
import { cn, formatApiError, stripHtml } from '@/lib/utils';
import { docHubApi } from '@/services/api';
import { fieldClass } from '@/components/ui/input';
import type { DocDetail, DocKind, WorkGuide } from '@/types';

type PanelTab = 'ask' | 'related' | 'info' | 'history' | 'comments';

/** 편집 화면이 따로 있는 종류 — 나머지(위키·아키텍처·리포트)는 원래 화면에서만 바꾼다. */
const EDIT_URL: Partial<Record<DocKind, (id: string) => string>> = {
  guide: (id) => `/documents/guide/${id}/edit`,
};

/** 어시스턴트 첨부 한도(60,000자) 안에 들어가게 본문을 자른다. */
const ASK_MAX_CHARS = 50000;

function AskPanel({ doc }: { doc: DocDetail }) {
  const navigate = useNavigate();
  const [question, setQuestion] = useState('');
  const ask = () => {
    const q = question.trim();
    if (!q) return;
    const text = doc.bodyFormat === 'html' ? stripHtml(doc.body) : doc.body;
    navigate('/assistant', {
      state: { docAsk: { question: q, name: `${doc.title}.md`, text: text.slice(0, ASK_MAX_CHARS) } },
    });
  };
  return (
    <div className="space-y-2 p-3">
      <textarea
        value={question} onChange={(e) => setQuestion(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) ask(); }}
        rows={4} placeholder="이 문서에 대해 질문" aria-label="질문"
        className={cn(fieldClass, 'w-full resize-y px-3 py-2 text-sm')}
      />
      <div className="flex items-center justify-end gap-1.5">
        <button type="button" onClick={ask} disabled={!question.trim()} className={BTN_PRIMARY}>
          <Send className="h-4 w-4" /> 묻기
        </button>
        <InfoHint side="bottom" text={'어시스턴트 새 대화를 열고 질문과 문서 본문 첨부를 채웁니다.\n⌘/Ctrl+Enter 로도 열립니다.'} />
      </div>
    </div>
  );
}

function RelatedPanel({ kind, id }: { kind: string; id: string }) {
  const { data, isLoading, isError, error, refetch } = useDocRelated(kind, id, true);
  if (isLoading) return <LoadingState />;
  if (isError) return <ErrorState error={error} title="관련 문서를 불러오지 못했습니다" onRetry={() => { void refetch(); }} />;
  if (!data?.length) return <div className="py-6"><EmptyState title="관련 문서 없음" /></div>;
  return (
    <table className="w-full text-sm">
      <tbody>
        {data.map((r) => (
          <tr key={`${r.kind}-${r.id}`} className="hover:bg-row-hover">
            <td className={SHEET_TD}>
              {r.openUrl.startsWith('/')
                ? <Link to={r.openUrl} className="text-primary hover:underline">{r.title}</Link>
                : <a href={r.openUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">{r.title}</a>}
            </td>
            <td className={cn(SHEET_TD, 'whitespace-nowrap text-xs text-muted-foreground')}>{KIND_LABEL[r.kind]}</td>
            <td className={cn(SHEET_TD, 'text-right text-xs tabular-nums text-muted-foreground')}>
              {r.similarity != null ? `${Math.round(r.similarity * 100)}%` : ''}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function InfoPanel({ doc, guide }: { doc: DocDetail; guide?: WorkGuide }) {
  const rows: Array<[string, string | null]> = [
    ['종류', KIND_LABEL[doc.kind]],
    ...(guide ? [
      ['유형', guide.docType ? DOC_TYPE_LABEL[guide.docType] : null],
      ['서비스', serviceLabel(guide.serviceKey) || null],
      ['공개 범위', guide.visibility === 'private' ? '나만 보기' : '파트 공유'],
    ] as Array<[string, string | null]> : [['분류', doc.category]] as Array<[string, string | null]>),
    ['상태', doc.status], ['작성자', doc.sourceOwner || (doc.author ?? (guide?.authorHidden ? '비공개' : null))],
    ['출처', doc.source], ['수정일', (doc.updatedAt || '').slice(0, 16).replace('T', ' ')],
    ...doc.info.map((i): [string, string] => [i.label, i.value]),
  ];
  return (
    <dl className="detail-section m-4">
      {rows.filter(([, v]) => v).map(([k, v]) => (
        <div key={k} className="contents">
          <dt>{k}</dt>
          <dd>
            {/^https?:\/\//.test(v ?? '') ? <a href={v ?? ''} target="_blank" rel="noreferrer" className="text-primary hover:underline">{v}</a> : v}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** 오른쪽 끝에 붙는 접는 사이드바 — 폭 상태를 여기서만 구독해, 끄는 동안 문서 본문을 다시 그리지 않는다. */
function DocAssistant({ open, onToggle, children }: { open: boolean; onToggle: () => void; children: ReactNode }) {
  const saved = useSidebarStore((s) => s.docAssistantWidth);
  const setWidth = useSidebarStore((s) => s.setDocAssistantWidth);
  const resetWidth = useSidebarStore((s) => s.resetDocAssistantWidth);
  const label = open ? '어시스턴트 접기' : '어시스턴트 펼치기';
  return (
    <aside
      aria-label="어시스턴트"
      style={{ '--doc-assistant-w': `${saved}px` } as CSSProperties}
      className={cn(
        'flex shrink-0 flex-col border border-border bg-card',
        'lg:sticky lg:top-[var(--topbar-h)] lg:h-[calc(100vh-var(--topbar-h))] lg:border-y-0 lg:border-r-0',
        open ? 'lg:w-[var(--doc-assistant-w)] lg:max-w-[50vw]' : 'lg:w-10',
      )}
    >
      {open && (
        <ResizeHandle side="left" width={Math.min(saved, window.innerWidth / 2)} onResize={(w) => setWidth(Math.min(w, window.innerWidth / 2))}
          onReset={resetWidth} ariaLabel="어시스턴트 폭 조절" className="hidden lg:block" />
      )}
      {/* 접히면 띠 전체, 펼치면 머리 줄 전체가 같은 버튼이다 — 여닫아도 키보드 포커스가 남는다. */}
      <button
        type="button"
        onClick={onToggle}
        title={label}
        aria-label={label}
        aria-expanded={open}
        aria-controls="doc-assistant"
        className={cn(
          'flex shrink-0 items-center justify-between gap-2 px-3 py-2.5 text-sm font-semibold text-foreground hover:bg-row-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary',
          open ? 'border-b border-border bg-surface-container-high' : 'lg:flex-1 lg:flex-col lg:justify-start lg:px-0 lg:py-3',
        )}
      >
        <span className={cn(!open && 'lg:order-last lg:[writing-mode:vertical-rl]')}>어시스턴트</span>
        <MorphChevron kind="chevrons" on={!open} className="h-4 w-4 text-muted-foreground" />
      </button>
      {/* 접어도 언마운트하지 않는다 — 쓰던 질문·댓글이 남는다. */}
      <div id="doc-assistant" className={cn('mi-step-next min-h-0 flex-1 flex-col', open ? 'flex' : 'hidden')}>
        {children}
      </div>
    </aside>
  );
}

/** 문서 허브 열람 (`/documents/:kind/:id`) — 가운데 본문, 오른쪽 접는 어시스턴트 사이드바(묻기·관련·정보, 처음엔 접힘). 편집은 원래 화면에서 한다. */
export function DocumentReaderPage() {
  const { kind = '', id = '' } = useParams();
  const navigate = useNavigate();
  const { data: doc, isLoading, isError, error, refetch } = useDocDetail(kind, id);
  const [tab, setTab] = useState<PanelTab>('ask');
  const [assistantOpen, setAssistantOpen] = useState(false);
  const { canOperate, withHint, ariaWithHint } = useCanOperate();
  const runLog = useRunLog();
  const pullFlow = useGuardedPull(runLog);
  const [exportTarget, setExportTarget] = useState<WorkGuide | null>(null);
  const { data: guides } = useWorkGuides();
  const guide = kind === 'guide' ? guides?.data.find((g) => g.id === id) : undefined;
  const toast = useToast();
  const [sharing, setSharing] = useState(false);
  const share = async () => {
    setSharing(true);
    try {
      const { data } = await docHubApi.share(id);
      if (data.sent) toast.success('메신저로 보냈습니다', doc?.title);
      else toast.error('메신저로 보내지 못했습니다', data.reason ?? '알림 채널 응답 없음');
    } catch (e) {
      toast.error('메신저로 보내지 못했습니다', formatApiError(e));
    } finally {
      setSharing(false);
    }
  };

  const back = { to: '/documents', label: '문서 관리' };
  if (isLoading) return <PageShell density="console" sidebar={false}><LoadingState /></PageShell>;
  if (isError || !doc) {
    return (
      <PageShell density="console" sidebar={false} className="space-y-4">
        <PageHeader title="문서" back={back} />
        <ErrorState error={error} title="문서를 열지 못했습니다" onRetry={() => { void refetch(); }} />
      </PageShell>
    );
  }
  const editUrl = EDIT_URL[doc.kind]?.(doc.id);

  return (
    <PageShell density="console" sidebar={false} className="space-y-4 overflow-x-clip lg:py-0 lg:pr-0">
      <PageHeader
        title={doc.title}
        back={back}
        titleExtra={<span className="rounded border border-border px-1.5 py-0.5 text-xs text-muted-foreground">{KIND_LABEL[doc.kind]}</span>}
        actions={
          <>
            {guide && (
              <>
                <button type="button" onClick={() => setExportTarget(guide)} disabled={!canOperate}
                  title={withHint('Confluence 게시')} aria-label={ariaWithHint('Confluence 게시')} className={BTN}>
                  <UploadCloud className="h-4 w-4" /> 게시
                </button>
                {guide.confluencePageId && (
                  <button type="button" onClick={() => pullFlow.start(guide)} disabled={!canOperate || pullFlow.pullingId === guide.id}
                    title={withHint('Confluence 에서 다시 가져오기')} aria-label={ariaWithHint('Confluence 에서 다시 가져오기')} className={BTN}>
                    {pullFlow.pullingId === guide.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <DownloadCloud className="h-4 w-4" />} 다시 가져오기
                  </button>
                )}
              </>
            )}
            {guide && (
              <button type="button" onClick={() => { void share(); }} disabled={!canOperate || sharing}
                title={withHint('사내 메신저 채널로 문서 링크 보내기')} aria-label={ariaWithHint('메신저 공유')} className={BTN}>
                {sharing ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageSquareShare className="h-4 w-4" />} 공유
              </button>
            )}
            {guide && (
              <button type="button" onClick={() => navigate(`/documents/guide/new?parentId=${guide.id}`)} disabled={!canOperate}
                title={withHint('이 문서 아래에 새 문서')} aria-label={ariaWithHint('하위 문서 추가')} className={BTN}>
                <FilePlus2 className="h-4 w-4" /> 하위 문서
              </button>
            )}
            {editUrl && (
              <button type="button" onClick={() => navigate(editUrl)} className={BTN}>
                <Pencil className="h-4 w-4" /> 편집
              </button>
            )}
            {doc.kind !== 'guide' && (
              <Link to={doc.originUrl} className={BTN} title="원래 화면에서 열기">
                <ExternalLink className="h-4 w-4" /> 원래 화면
              </Link>
            )}
          </>
        }
      />

      <div className="flex flex-col gap-3 lg:flex-row">
        <div className="min-w-0 flex-1 space-y-3 lg:py-3">
          {doc.problem && (
            <div role="status" className="flex items-center gap-2 rounded-xl border border-status-warning/40 bg-status-warning/10 px-3 py-2 text-sm text-status-warning">
              <AlertTriangle className="h-4 w-4 flex-none" aria-hidden /> {doc.problem}
            </div>
          )}
          <MacCard bodyPadding="px-4 py-3">
            {!doc.body.trim()
              ? <EmptyState title="본문 없음" />
              : doc.bodyFormat === 'html' ? <RichContent content={doc.body} /> : <Markdown text={doc.body} />}
          </MacCard>
        </div>
        <DocAssistant open={assistantOpen} onToggle={() => setAssistantOpen((o) => !o)}>
          <div className="border-b border-border p-2">
            <SegTabs mode="tabs" fill label="문서 패널" value={tab} onChange={setTab} idPrefix="doc-panel"
              options={doc.kind === 'guide'
                ? [['ask', '묻기'], ['related', '관련'], ['history', '이력'], ['comments', '댓글'], ['info', '정보']] as const
                : [['ask', '묻기'], ['related', '관련'], ['info', '정보']] as const} />
          </div>
          <div role="tabpanel" id={`doc-panel-panel-${tab}`} aria-labelledby={`doc-panel-tab-${tab}`} className="min-h-0 flex-1 overflow-y-auto">
            {tab === 'ask' && <AskPanel doc={doc} />}
            {tab === 'related' && <RelatedPanel kind={doc.kind} id={doc.id} />}
            {tab === 'history' && <GuideHistoryPanel guideId={doc.id} />}
            {tab === 'comments' && <GuideCommentsPanel guideId={doc.id} />}
            {tab === 'info' && <InfoPanel doc={doc} guide={guide} />}
          </div>
        </DocAssistant>
      </div>

      <ConfluenceExportDialog open={Boolean(exportTarget)} onClose={() => setExportTarget(null)} guide={exportTarget} />
      <ConfluencePullConfirm
        guide={pullFlow.pending}
        busy={pullFlow.busy}
        onCancel={pullFlow.cancel}
        onOverwrite={pullFlow.overwrite}
        onPublishFirst={(g) => { pullFlow.cancel(); setExportTarget(g); }}
      />
    </PageShell>
  );
}
