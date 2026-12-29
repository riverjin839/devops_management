import { useEffect, useRef, useState } from 'react';
import { DownloadCloud, FileArchive, Loader2, Save, Settings2 } from 'lucide-react';
import { BusyLabel } from '@/components/ui/button';
import { MacCard } from '@/components/ui/MacCard';
import { SHEET_TD } from '@/components/ui/sheet';
import { fieldClass } from '@/components/ui/input';
import {
  ErrorState, InfoHint, LoadingState, PageShell, SwitchToggle, useToast,
} from '@/components/common';
import { PageHeader } from '@/components/common/PageHeader';
import { BTN, BTN_PRIMARY, ConfluenceDocsSettingsDialog, DocsNav } from '@/components/documents';
import { useDocHubSettings, useImportDocs, useSaveDocHubSettings } from '@/hooks/useDocHub';
import { useGuideTree } from '@/hooks/useWorkGuide';
import { useNotificationChannels } from '@/hooks/useNotifications';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useAuthStore } from '@/stores/authStore';
import { docHubApi } from '@/services/api';
import { downloadBlob } from '@/lib/download';
import { cn, formatApiError } from '@/lib/utils';
import type { DocHubSettings } from '@/types';

const LABEL = cn(SHEET_TD, 'w-40 whitespace-nowrap font-semibold text-foreground');

/**
 * 문서 연동 (`/documents/settings`, D-294) — 묶음 내보내기·가져오기(폴더 = 문서 위계), 사내 메신저 알림 채널,
 * draw.io 편집기 주소, Confluence 동기화 설정. 설정 저장은 관리자, 가져오기는 operator 이상.
 */
export function DocHubSettingsPage() {
  const toast = useToast();
  const isAdmin = useAuthStore((s) => s.user?.role) === 'admin';
  const { canOperate, withHint } = useCanOperate();
  const settings = useDocHubSettings();
  const save = useSaveDocHubSettings();
  const channels = useNotificationChannels(canOperate);
  const tree = useGuideTree();
  const importDocs = useImportDocs();
  const fileRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState<DocHubSettings | null>(null);
  const [exportRoot, setExportRoot] = useState('');
  const [importParent, setImportParent] = useState('');
  const [exporting, setExporting] = useState(false);
  const [confluenceOpen, setConfluenceOpen] = useState(false);

  useEffect(() => { if (settings.data) setForm(settings.data); }, [settings.data]);

  const doExport = async () => {
    setExporting(true);
    try {
      const res = await docHubApi.exportZip(exportRoot || undefined);
      const name = /filename="([^"]+)"/.exec(String(res.headers['content-disposition'] ?? ''))?.[1] ?? 'pep-docs.zip';
      downloadBlob(name, res.data);
    } catch (e) {
      toast.error('내보내지 못했습니다', formatApiError(e));
    } finally {
      setExporting(false);
    }
  };

  const onFile = (file: File | undefined) => {
    if (!file) return;
    importDocs.mutate({ file, parentId: importParent || null }, {
      onSuccess: (r) => toast.success('가져왔습니다', `문서 ${r.created}건`),
      onError: (e) => toast.error('가져오지 못했습니다', formatApiError(e)),
    });
    if (fileRef.current) fileRef.current.value = '';
  };

  const onSave = () => form && save.mutate(form, {
    onSuccess: () => toast.success('연동 설정 저장됨'),
    onError: (e) => toast.error('연동 설정을 저장하지 못했습니다', formatApiError(e)),
  });

  const docOptions = (tree.data ?? []).map((n) => <option key={n.id} value={n.id}>{n.title}</option>);
  const adminHint = isAdmin ? undefined : '관리자만 바꿀 수 있습니다';

  return (
    <PageShell density="hub" className="space-y-4">
      <PageHeader
        title="문서 관리"
        titleExtra={<InfoHint label="문서 관리" text={'연동 — 폐쇄망 안에서 문서를 zip 으로 옮기고, 사내 메신저로 알리고, draw.io 를 붙입니다.'} />}
        actions={isAdmin ? (
          <button type="button" className={BTN} onClick={() => setConfluenceOpen(true)}>
            <Settings2 className="h-4 w-4" aria-hidden /> Confluence 동기화
          </button>
        ) : undefined}
        tabs={<DocsNav />}
      />

      <MacCard title="내보내기 · 가져오기" bodyPadding="p-0"
        titleExtra={<InfoHint label="내보내기 · 가져오기" text={'zip 안 폴더가 문서 위계입니다 — 하위가 있는 문서는 「제목.html」 + 「제목/」 폴더.\n가져오기는 .md·.html·.txt 를 읽고, manifest.json 이 있으면 유형·서비스도 되살립니다.'} />}>
        <table className="w-full text-sm">
          <tbody>
            <tr>
              <td className={LABEL}>내보내기</td>
              <td className={SHEET_TD}>
                <div className="flex flex-wrap items-center gap-2">
                  <select value={exportRoot} onChange={(e) => setExportRoot(e.target.value)} aria-label="내보낼 범위"
                    className={cn(fieldClass, 'h-8 max-w-[320px] px-3 text-sm')}>
                    <option value="">전체 문서</option>
                    {docOptions}
                  </select>
                  <button type="button" className={BTN} onClick={() => { void doExport(); }} disabled={exporting}>
                    {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileArchive className="h-4 w-4" />} zip 받기
                  </button>
                </div>
              </td>
            </tr>
            <tr>
              <td className={LABEL}>가져오기</td>
              <td className={SHEET_TD}>
                <div className="flex flex-wrap items-center gap-2">
                  <select value={importParent} onChange={(e) => setImportParent(e.target.value)} aria-label="가져올 위치"
                    className={cn(fieldClass, 'h-8 max-w-[320px] px-3 text-sm')}>
                    <option value="">최상위에</option>
                    {docOptions}
                  </select>
                  <input ref={fileRef} type="file" accept=".zip,application/zip" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
                  <button type="button" className={BTN} onClick={() => fileRef.current?.click()}
                    disabled={!canOperate || importDocs.isPending} title={withHint('zip 가져오기')}>
                    {importDocs.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <DownloadCloud className="h-4 w-4" />} zip 가져오기
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </MacCard>

      <MacCard title="메신저 · 편집기" bodyPadding="p-0"
        actions={(
          <button type="button" className={BTN_PRIMARY} onClick={onSave} disabled={!isAdmin || !form || save.isPending} title={adminHint ?? '저장'} aria-busy={save.isPending}>
            <BusyLabel busy={save.isPending}><Save className="h-4 w-4" aria-hidden /> 저장</BusyLabel>
          </button>
        )}>
        {settings.isLoading || !form ? (settings.isError
          ? <ErrorState error={settings.error} title="연동 설정을 불러오지 못했습니다" onRetry={() => { void settings.refetch(); }} />
          : <LoadingState />) : (
          <table className="w-full text-sm">
            <tbody>
              <tr>
                <td className={LABEL}>
                  알림 채널 <InfoHint text={'사내 메신저(CUBE 등) 웹훅을 설정 › 알림 채널에 등록하고 여기서 고릅니다.\n문서 화면 「공유」도 이 채널로 보냅니다.'} />
                </td>
                <td className={SHEET_TD}>
                  <select value={form.notifyChannelId ?? ''} disabled={!isAdmin} title={adminHint}
                    onChange={(e) => setForm({ ...form, notifyChannelId: e.target.value || null })}
                    aria-label="알림 채널" className={cn(fieldClass, 'h-8 max-w-[320px] px-3 text-sm')}>
                    <option value="">보내지 않음</option>
                    {(channels.data ?? []).map((c) => (
                      <option key={c.id} value={c.id}>{c.name}{c.enabled ? '' : ' (꺼짐)'}</option>
                    ))}
                    {form.notifyChannelId && !channels.data?.some((c) => c.id === form.notifyChannelId) && (
                      <option value={form.notifyChannelId}>{form.notifyChannelId.slice(0, 8)}</option>
                    )}
                  </select>
                </td>
              </tr>
              <tr>
                <td className={LABEL}>알림</td>
                <td className={SHEET_TD}>
                  <div className="flex flex-wrap gap-5">
                    <SwitchToggle label="AI 정리 승인" checked={form.notifyOnApprove} disabled={!isAdmin} hint={adminHint}
                      onChange={(v) => setForm({ ...form, notifyOnApprove: v })} />
                    <SwitchToggle label="장애 문서" checked={form.notifyOnIncident} disabled={!isAdmin} hint={adminHint}
                      onChange={(v) => setForm({ ...form, notifyOnIncident: v })} />
                  </div>
                </td>
              </tr>
              <tr>
                <td className={LABEL}>
                  draw.io 주소 <InfoHint text={'폐쇄망에 띄운 draw.io(jgraph/drawio) 주소. 비우면 편집기 대신 .drawio·.svg 가져오기만 됩니다.'} />
                </td>
                <td className={SHEET_TD}>
                  <input value={form.drawioUrl} disabled={!isAdmin} title={adminHint} maxLength={500}
                    onChange={(e) => setForm({ ...form, drawioUrl: e.target.value })}
                    placeholder="https://drawio.example.local" aria-label="draw.io 주소"
                    className={cn(fieldClass, 'h-8 w-full max-w-[480px] px-3 text-sm')} />
                </td>
              </tr>
            </tbody>
          </table>
        )}
      </MacCard>

      {isAdmin && <ConfluenceDocsSettingsDialog open={confluenceOpen} onClose={() => setConfluenceOpen(false)} />}
    </PageShell>
  );
}
