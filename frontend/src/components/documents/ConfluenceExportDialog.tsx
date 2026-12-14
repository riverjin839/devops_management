import { useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, Loader2, UploadCloud, X, AlertTriangle } from 'lucide-react';
import { InfoHint, RunLogPanel, useModalA11y, useToast } from '@/components/common';
import { useConfluenceDocExport, useConfluenceDocRemote, useConfluenceDocsSettings } from '@/hooks/useConfluenceDocs';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useLogPref } from '@/hooks/useLogPref';
import { runLogged, useRunLog, type RunLogEntry } from '@/hooks/useRunLog';
import type { ConfluenceDocExportResult, WorkGuide } from '@/types';
import { fieldClass } from '@/components/ui/input';
import { cn } from '@/lib/utils';

const inputCls =
  cn(fieldClass, 'w-full h-8 px-3 text-sm disabled:opacity-50');

interface RemoteAhead {
  version: number | null;
  updatedAt: string | null;
  updatedBy: string | null;
  url: string | null;
}

interface Props {
  open: boolean;
  onClose: () => void;
  guide: WorkGuide | null;
}

/**
 * 문서 → Confluence 게시 다이얼로그.
 * 이미 연결된 문서는 같은 페이지의 새 버전으로 갱신되고(스페이스 입력 불필요),
 * 미연결 문서는 스페이스(기본값 = 문서 동기화 설정)에 새 페이지로 생성된다.
 */
export function ConfluenceExportDialog({ open, onClose, guide }: Props) {
  const dialogRef = useModalA11y(open, onClose);
  const toast = useToast();
  const exportMut = useConfluenceDocExport();
  const { data: settings } = useConfluenceDocsSettings();

  const [spaceKey, setSpaceKey] = useState('');
  const [parentPageId, setParentPageId] = useState('');
  const [title, setTitle] = useState('');
  const [result, setResult] = useState<ConfluenceDocExportResult | null>(null);
  // 게시 요청이 conflict 로 돌아온 경우의 원격 정보 — 열 때 조회한 값보다 우선한다(그 사이 수정).
  const [conflict, setConflict] = useState<RemoteAhead | null>(null);
  const { canOperate, withHint, ariaWithHint } = useCanOperate();
  const linkedOpen = open && Boolean(guide?.confluencePageId);
  const remote = useConfluenceDocRemote(guide?.id, linkedOpen && !result);
  const runLog = useRunLog();
  const [showLog, setShowLog] = useLogPref('confluence-doc-export');

  useEffect(() => {
    if (!open || !guide) return;
    setSpaceKey(guide.confluenceSpaceKey || settings?.spaceKey || '');
    setParentPageId(settings?.parentPageId || '');
    setTitle(guide.title);
    setResult(null);
    setConflict(null);
    runLog.clear();
    // 설정 로드가 늦게 끝나도 사용자가 입력한 값을 덮지 않도록 open/guide 변경 시에만 초기화
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, guide?.id]);

  if (!open || !guide) return null;
  const linked = Boolean(guide.confluencePageId);
  const busy = exportMut.isPending;
  const remoteInfo = remote.data;
  // Confluence 쪽이 PEP 기준 버전보다 앞서 있음 — 게시하면 그 수정이 덮인다.
  const ahead: RemoteAhead | null = conflict ?? (
    linked && remoteInfo?.status === 'ok' && remoteInfo.remoteAhead
      ? { version: remoteInfo.version ?? null, updatedAt: remoteInfo.updatedAt ?? null,
          updatedBy: remoteInfo.updatedBy ?? null, url: remoteInfo.url ?? guide.confluenceUrl ?? null }
      : null);

  const publish = async () => {
    const force = Boolean(ahead);
    const pageTitle = title.trim() || guide.title;
    const r = await runLogged(runLog, {
      title: 'Confluence 게시',
      first: linked
        ? `"${pageTitle}" — 연결된 페이지 ${guide.confluencePageId}(v${guide.confluenceVersion ?? '?'}) 새 버전 게시 요청`
          + (force ? ` · Confluence v${ahead?.version ?? '?'} 덮어쓰기 확인됨` : '')
        : `"${pageTitle}" — 스페이스 ${spaceKey.trim()}${parentPageId.trim() ? ` · 부모 ${parentPageId.trim()}` : ' 루트'} 에 새 페이지 생성 요청`,
      fn: () => exportMut.mutateAsync({
        guideId: guide.id,
        data: {
          spaceKey: spaceKey.trim() || undefined,
          parentPageId: parentPageId.trim() || undefined,
          title: title.trim() || undefined,
          force: force || undefined,
        },
      }),
      summarize: (res) => {
        const out: RunLogEntry[] = [];
        if (res.status === 'conflict') {
          out.push(['warn', `중단 · Confluence 가 v${res.remoteVersion ?? '?'} 로 앞서 있어 게시하지 않았습니다`
            + `${res.remoteUpdatedBy ? ` (수정: ${res.remoteUpdatedBy})` : ''} — 확인 필요`]);
        } else if (res.status !== 'ok') {
          const soft = res.status === 'partial' || res.status === 'missing';
          out.push([soft ? 'warn' : 'error', `게시 실패 · 상태 ${res.status}${res.detail ? ` — ${res.detail}` : ''}`]);
        } else {
          out.push(['info', `${res.action === 'created' ? '페이지 생성' : res.action === 'updated' ? '새 버전 갱신' : `처리 ${res.action}`}`
            + `${res.pageId ? ` · 페이지 ${res.pageId}` : ''} · 버전 v${res.version ?? '?'}`]);
          if (res.pageUrl) out.push(['info', `페이지 URL — ${res.pageUrl}`]);
        }
        for (const w of res.warnings ?? []) out.push(['warn', `변환 경고 — ${w}`]);
        return out;
      },
    });
    if (!r.ok) {
      if (!r.aborted) toast.error('게시 실패', '실행 로그에서 사유를 확인하세요.');
      return;
    }
    const data = r.data;
    if (data.status === 'conflict') {
      setConflict({
        version: data.remoteVersion ?? null, updatedAt: data.remoteUpdatedAt ?? null,
        updatedBy: data.remoteUpdatedBy ?? null, url: data.pageUrl ?? guide.confluenceUrl ?? null,
      });
      return;
    }
    if (data.status !== 'ok') {
      toast.error('게시 실패', data.detail);
      return;
    }
    setResult(data);
    toast.success(
      'Confluence 게시됨',
      data.action === 'created' ? '새 페이지를 생성했습니다.' : `새 버전(v${data.version ?? '?'})으로 갱신했습니다.`,
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => !busy && onClose()} />
      <div
        ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="confluence-export-title"
        className="relative bg-card border border-border rounded-md shadow-card w-full max-w-md mx-4 max-h-[92vh] overflow-y-auto"
      >
        <div className="flex items-center gap-3 px-5 pt-5 pb-3">
          <div className="min-w-0 flex-1">
            <h2 id="confluence-export-title" className="flex items-center gap-1 text-base font-semibold leading-tight">
              Confluence 게시
              <InfoHint label="Confluence 게시" text={'붙여넣기 이미지는 페이지 첨부파일로 올라갑니다.\nCallout·토글·코드 블록은 Confluence 매크로로 변환됩니다.'} />
            </h2>
            <p className="text-xs text-muted-foreground truncate">{guide.title}</p>
          </div>
          <button
            type="button" onClick={onClose} disabled={busy} aria-label="닫기" title="닫기"
            className="p-1.5 rounded-xl text-muted-foreground hover:text-foreground hover:bg-secondary disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pb-5 space-y-3.5">
          <RunLogPanel run={runLog} show={showLog} onShowChange={setShowLog} maxHeight="max-h-48" />
          {result ? (
            <>
              <div className="rounded-xl border border-status-healthy/30 bg-status-healthy/5 p-4">
                <div className="flex items-center gap-2 font-medium text-status-healthy">
                  <CheckCircle2 className="w-4 h-4" />
                  {result.action === 'created' ? '페이지 생성 완료' : `새 버전 게시 완료 (v${result.version ?? '?'})`}
                </div>
                {result.pageUrl && (
                  <a
                    href={result.pageUrl} target="_blank" rel="noopener noreferrer"
                    className="mt-2 inline-flex items-center gap-1.5 text-sm text-primary hover:underline"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> Confluence 에서 열기
                  </a>
                )}
                {result.warnings.length > 0 && (
                  <div className="mt-2 space-y-0.5 text-xs text-status-warning">
                    {result.warnings.map((w, i) => <div key={i}><AlertTriangle className="inline w-3 h-3 mr-1 align-[-2px]" aria-hidden />{w}</div>)}
                  </div>
                )}
              </div>
              <div className="flex justify-end">
                <button
                  type="button" onClick={onClose}
                  className="inline-flex items-center h-8 px-3 rounded-xl bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90"
                >
                  닫기
                </button>
              </div>
            </>
          ) : (
            <>
              {linked && ahead ? (
                <div role="alert" className="space-y-2 rounded-xl border border-status-warning/40 bg-status-warning/10 px-3 py-2.5 text-xs text-status-warning">
                  <div className="flex items-start gap-1.5">
                    <AlertTriangle className="mt-px h-3.5 w-3.5 flex-none" aria-hidden />
                    <span>Confluence 에서 먼저 수정됐습니다. 게시하면 그 수정이 덮입니다.</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 tabular-nums text-foreground">
                    <span className="rounded border border-border bg-card px-1.5 py-0.5">기준 v{guide.confluenceVersion ?? '?'}</span>
                    <span aria-hidden>→</span>
                    <span className="rounded border border-status-warning/50 bg-card px-1.5 py-0.5">
                      Confluence v{ahead.version ?? '?'}
                      {ahead.updatedAt ? ` · ${ahead.updatedAt.replace('T', ' ').slice(0, 16)}` : ''}
                      {ahead.updatedBy ? ` · ${ahead.updatedBy}` : ''}
                    </span>
                    {ahead.url && (
                      <a
                        href={ahead.url} target="_blank" rel="noopener noreferrer"
                        className="ml-auto inline-flex items-center gap-1 text-primary hover:underline"
                      >
                        <ExternalLink className="h-3 w-3" aria-hidden /> Confluence 열기
                      </a>
                    )}
                  </div>
                </div>
              ) : linked ? (
                <div className="rounded-xl border border-border bg-secondary/60 px-3 py-2.5 text-xs text-muted-foreground">
                  연결된 페이지(v{guide.confluenceVersion ?? '?'})의 <span className="font-medium text-foreground">새 버전</span>으로 게시됩니다.
                  {remote.isFetching && <Loader2 className="ml-1.5 inline h-3 w-3 animate-spin align-[-2px]" aria-label="Confluence 버전 확인 중" />}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="text-xs font-medium text-muted-foreground">스페이스 키</span>
                    <input
                      value={spaceKey} onChange={(e) => setSpaceKey(e.target.value)}
                      placeholder={settings?.spaceKey || 'OPS'} className={`mt-1 ${inputCls}`} disabled={busy}
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs font-medium text-muted-foreground">부모 페이지 ID (선택)</span>
                    <input
                      value={parentPageId} onChange={(e) => setParentPageId(e.target.value)}
                      placeholder="비우면 스페이스 루트" className={`mt-1 ${inputCls}`} disabled={busy}
                    />
                  </label>
                </div>
              )}
              <label className="block">
                <span className="text-xs font-medium text-muted-foreground">페이지 제목</span>
                <input
                  value={title} onChange={(e) => setTitle(e.target.value)}
                  className={`mt-1 ${inputCls}`} disabled={busy}
                />
              </label>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button" onClick={onClose} disabled={busy}
                  className="inline-flex items-center h-8 px-3 rounded-xl border border-border bg-secondary text-sm hover:bg-secondary/80 disabled:opacity-50"
                >
                  취소
                </button>
                <button
                  type="button" onClick={publish}
                  disabled={!canOperate || busy || (!linked && !spaceKey.trim())}
                  title={withHint(ahead ? 'Confluence 수정을 덮어쓰고 게시' : 'Confluence 게시')}
                  aria-label={ariaWithHint(ahead ? '덮어쓰고 게시' : '게시')}
                  className={cn(
                    'inline-flex h-8 items-center gap-1.5 px-3 rounded-xl text-primary-foreground text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed',
                    ahead ? 'bg-status-critical hover:bg-status-critical/90' : 'bg-primary hover:bg-primary/90',
                  )}
                >
                  {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <UploadCloud className="w-4 h-4" />}
                  {ahead ? '덮어쓰고 게시' : '게시'}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
