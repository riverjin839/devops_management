import { Link, useNavigate } from 'react-router-dom';
import { FileText, Loader2, Plus } from 'lucide-react';
import { MacCard } from '@/components/ui/MacCard';
import { SHEET_TD_TOP, SHEET_TH } from '@/components/ui/sheet';
import { fieldClass } from '@/components/ui/input';
import {
  EmptyState, ErrorState, InfoHint, LoadingState, PageShell, SegTabs, useToast,
} from '@/components/common';
import { PageHeader } from '@/components/common/PageHeader';
import { BTN, BTN_PRIMARY, DOC_SERVICES, DocsNav, serviceLabel } from '@/components/documents';
import { KANBAN_STATUS_LABEL } from '@/components/work-items';
import { useWorkRecords, useWorkToGuide } from '@/hooks/useDocHub';
import { useUrlParams, pickParam } from '@/hooks/useUrlParams';
import { cn, formatApiError, formatNumber } from '@/lib/utils';
import type { KanbanStatus, WorkRecordType } from '@/types';

const TYPES = [
  ['task', '작업 이력', '업무 관리의 작업(task) — 최근 90일'],
  ['issue', '장애 대응', '업무 관리의 이슈(issue) — 최근 90일'],
] as const;

const day = (iso: string | null) => (iso ? iso.slice(0, 16).replace('T', ' ') : '—');

/**
 * 작업·장애 기록 (`/documents/work`, D-292) — 업무 관리의 작업·이슈를 서비스별로 보고, 한 건을 문서 한 장으로 정리한다.
 * 기록(시작·경과·종료)은 업무 관리 화면이 원본이고, 여기서는 「문서로 정리」만 한다 — 같은 업무는 한 번만 문서가 된다.
 */
export function DocWorkPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [params, setParams] = useUrlParams({ type: 'task', svc: '' });
  const type = pickParam(params.type, ['task', 'issue'], 'task') as WorkRecordType;
  const list = useWorkRecords(type, params.svc);
  const toGuide = useWorkToGuide();
  const rows = list.data ?? [];

  const makeDoc = (itemId: string) => toGuide.mutate(itemId, {
    onSuccess: (r) => {
      if (r.notify && type === 'issue') toast.error('문서는 만들었지만 메신저 알림을 보내지 못했습니다', r.notify);
      navigate(`/documents/guide/${r.id}`);
    },
    onError: (e) => toast.error('문서로 정리하지 못했습니다', formatApiError(e)),
  });

  return (
    <PageShell density="hub" className="space-y-4">
      <PageHeader
        title="문서 관리"
        titleExtra={<InfoHint label="문서 관리" text={'작업·장애 — 기록은 업무 관리 화면에서 남기고, 여기서 한 건을 문서로 정리합니다.\n장애 문서는 메신저 알림 설정을 따릅니다.'} />}
        actions={
          <button type="button" className={BTN_PRIMARY} onClick={() => navigate(`/tasks-mgmt/new?type=${type}`)}>
            <Plus className="h-4 w-4" aria-hidden /> {type === 'issue' ? '장애 기록' : '작업 기록'}
          </button>
        }
        tabs={<DocsNav />}
      />

      <div className="flex flex-wrap items-center gap-2">
        <SegTabs<WorkRecordType> label="기록 종류" size="md" value={type} options={TYPES}
          onChange={(v) => setParams({ type: v })} />
        <select value={params.svc} onChange={(e) => setParams({ svc: e.target.value })} aria-label="서비스"
          className={cn(fieldClass, 'h-8 px-3 text-sm')}>
          <option value="">서비스: 전체</option>
          {DOC_SERVICES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
      </div>

      <MacCard title={type === 'issue' ? '장애 대응' : '작업 이력'} bodyPadding="p-0"
        actions={<span className="text-xs tabular-nums text-muted-foreground">{formatNumber(rows.length)}건</span>}>
        {list.isLoading ? <LoadingState /> : list.isError ? (
          <ErrorState error={list.error} title="기록을 불러오지 못했습니다" onRetry={() => { void list.refetch(); }} />
        ) : rows.length === 0 ? (
          <EmptyState title="기록 없음" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead>
                <tr>
                  <th className={SHEET_TH}>시작</th>
                  <th className={SHEET_TH}>제목</th>
                  <th className={SHEET_TH}>서비스</th>
                  <th className={SHEET_TH}>담당</th>
                  <th className={SHEET_TH}>상태</th>
                  <th className={SHEET_TH}>종료</th>
                  <th className={cn(SHEET_TH, 'text-right')}>경과 <InfoHint text="업무 댓글 수 — 문서의 「경과」 절이 된다" /></th>
                  <th className={SHEET_TH}>문서</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-row-hover">
                    <td className={cn(SHEET_TD_TOP, 'whitespace-nowrap tabular-nums text-muted-foreground')}>{day(r.startedAt)}</td>
                    <td className={SHEET_TD_TOP}>
                      <Link to={`/tasks-mgmt/${r.id}`} className="font-medium text-primary hover:underline">{r.title || '(제목 없음)'}</Link>
                    </td>
                    <td className={cn(SHEET_TD_TOP, 'whitespace-nowrap text-muted-foreground')}>{serviceLabel(r.service) || '—'}</td>
                    <td className={cn(SHEET_TD_TOP, 'whitespace-nowrap')}>{r.assignee}</td>
                    <td className={cn(SHEET_TD_TOP, 'whitespace-nowrap text-muted-foreground')}>
                      {KANBAN_STATUS_LABEL[r.status as KanbanStatus] ?? r.status}
                    </td>
                    <td className={cn(SHEET_TD_TOP, 'whitespace-nowrap tabular-nums text-muted-foreground')}>{day(r.closedAt)}</td>
                    <td className={cn(SHEET_TD_TOP, 'text-right tabular-nums text-muted-foreground')}>{formatNumber(r.commentCount)}</td>
                    <td className={cn(SHEET_TD_TOP, 'whitespace-nowrap')}>
                      {r.guideId ? (
                        <Link to={`/documents/guide/${r.guideId}`} className="inline-flex items-center gap-1 text-primary hover:underline">
                          <FileText className="h-3.5 w-3.5" aria-hidden /> 문서
                        </Link>
                      ) : (
                        <button type="button" className={cn(BTN, 'h-7 px-2.5 text-xs')} disabled={toGuide.isPending}
                          onClick={() => makeDoc(r.id)}>
                          {toGuide.isPending && toGuide.variables === r.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                          문서로 정리
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </MacCard>
    </PageShell>
  );
}
