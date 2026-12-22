import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, DownloadCloud, ExternalLink, FilePlus2, Loader2, MessageSquareShare, Pencil, Send, UploadCloud } from 'lucide-react';
import { MacCard } from '@/components/ui/MacCard';
import { EmptyState, ErrorState, InfoHint, LoadingState, PageShell, SegTabs, useToast } from '@/components/common';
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
        <InfoHint text={'어시스턴트 새 대화를 열고 질문과 문서 본문 첨부를 채웁니다.\n⌘/Ctrl+Enter 로도 열립니다.'} />
        <button type="button" onClick={ask} disabled={!question.trim()} className={BTN_PRIMARY}>
          <Send className="h-4 w-4" /> 묻기
        </button>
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
          <tr key={`${r.kind}-${r.id}`} className="hover:bg-secondary/50">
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
    ['상태', doc.status], ['작성자', doc.author ?? (guide?.authorHidden ? '비공개' : null)],
    ['출처', doc.source], ['수정일', (doc.updatedAt || '').slice(0, 16).replace('T', ' ')],
    ...doc.info.map((i): [string, string] => [i.label, i.value]),
  ];
  return (
    <dl className="grid grid-cols-[88px_minmax(0,1fr)] text-sm">
      {rows.filter(([, v]) => v).map(([k, v]) => (
        <div key={k} className="contents">
          <dt className={cn(SHEET_TD, 'text-xs text-muted-foreground')}>{k}</dt>
          <dd className={cn(SHEET_TD, 'break-all')}>
            {/^https?:\/\//.test(v ?? '') ? <a href={v ?? ''} target="_blank" rel="noreferrer" className="text-primary hover:underline">{v}</a> : v}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** 문서 허브 열람 (`/documents/:kind/:id`) — 가운데 본문, 오른쪽 묻기·관련·정보. 편집은 원래 화면에서 한다. */
export function DocumentReaderPage() {
  const { kind = '', id = '' } = useParams();
  const navigate = useNavigate();
  const { data: doc, isLoading, isError, error, refetch } = useDocDetail(kind, id);
  const [tab, setTab] = useState<PanelTab>('ask');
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
  if (isLoading) return <PageShell density="hub"><LoadingState /></PageShell>;
  if (isError || !doc) {
    return (
      <PageShell density="hub" className="space-y-4">
        <PageHeader title="문서" back={back} />
        <ErrorState error={error} title="문서를 열지 못했습니다" onRetry={() => { void refetch(); }} />
      </PageShell>
    );
  }
  const editUrl = EDIT_URL[doc.kind]?.(doc.id);

  return (
    <PageShell density="hub" className="space-y-4">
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

      {doc.problem && (
        <div role="status" className="flex items-center gap-2 rounded-xl border border-status-warning/40 bg-status-warning/10 px-3 py-2 text-sm text-status-warning">
          <AlertTriangle className="h-4 w-4 flex-none" aria-hidden /> {doc.problem}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px] items-start">
        <MacCard bodyPadding="px-6 py-5">
          {!doc.body.trim()
            ? <EmptyState title="본문 없음" />
            : doc.bodyFormat === 'html' ? <RichContent content={doc.body} /> : <Markdown text={doc.body} />}
        </MacCard>
        <MacCard bodyPadding="p-0" className="lg:sticky lg:top-4"
          actions={(
            <SegTabs mode="tabs" label="문서 패널" value={tab} onChange={setTab} idPrefix="doc-panel"
              options={doc.kind === 'guide'
                ? [['ask', '묻기'], ['related', '관련'], ['history', '이력'], ['comments', '댓글'], ['info', '정보']] as const
                : [['ask', '묻기'], ['related', '관련'], ['info', '정보']] as const} />
          )}>
          <div role="tabpanel" id={`doc-panel-panel-${tab}`} aria-labelledby={`doc-panel-tab-${tab}`}>
            {tab === 'ask' && <AskPanel doc={doc} />}
            {tab === 'related' && <RelatedPanel kind={doc.kind} id={doc.id} />}
            {tab === 'history' && <GuideHistoryPanel guideId={doc.id} />}
            {tab === 'comments' && <GuideCommentsPanel guideId={doc.id} />}
            {tab === 'info' && <InfoPanel doc={doc} guide={guide} />}
          </div>
        </MacCard>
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
