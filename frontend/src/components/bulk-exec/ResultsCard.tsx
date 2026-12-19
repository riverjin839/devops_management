import { Download, FileText, LayoutList, Rows, X } from 'lucide-react';
import { DoubleScrollX, ResizeGrip } from '@/components/common';
import { MacCard } from '@/components/ui/MacCard';
import { fieldClass } from '@/components/ui/input';
import type { useColumnWidths } from '@/hooks/useColumnWidths';
import type { BulkExecResponse } from '@/services/api';
import { cn } from '@/lib/utils';
import { ResultRow } from './ResultRow';
import { SummaryResultsTable } from './SummaryResultsTable';
import { copyToClipboard, downloadBlob, exportTs, resultsToCsv, resultsToTxt } from './resultExport';
import type { Action } from './types';

/** 실행/업로드 결과 — 요약·상세 보기, 공통 필터, CSV·TXT 내보내기·복사. */
export function ResultsCard({
  action, runResponse, current, resultView, setResultView,
  globalFilter, setGlobalFilter, copyToast, setCopyToast, detailColW,
}: {
  action: Action;
  runResponse: BulkExecResponse;
  current: { response: BulkExecResponse; label: string } | null;
  resultView: 'summary' | 'detail';
  setResultView: (v: 'summary' | 'detail') => void;
  globalFilter: string;
  setGlobalFilter: (v: string) => void;
  copyToast: string | null;
  setCopyToast: (v: string | null) => void;
  detailColW: ReturnType<typeof useColumnWidths>;
}) {
  return (
    <MacCard
      title={action === 'ssh' ? '실행 결과' : '업로드 결과'}
      rootClassName="min-w-0 flex flex-col flex-1 min-h-0"
      bodyPadding="p-0"
      className="flex-1 min-h-0 flex flex-col"
      titleExtra={
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-xs px-2 py-0.5 rounded bg-secondary text-muted-foreground border border-border">
            성공 {runResponse.okCount}
          </span>
          {/* 0 은 중립(§12.12-2) — 실패가 있을 때만 상태색. */}
          <span className={`text-xs px-2 py-0.5 rounded border ${
            runResponse.errorCount > 0
              ? 'bg-status-critical/10 text-status-critical border-status-critical/30'
              : 'bg-secondary text-muted-foreground border-border'
          }`}>
            실패 {runResponse.errorCount}
          </span>
          <span className="text-xs text-muted-foreground whitespace-nowrap tabular-nums">
            {runResponse.totalDurationMs}ms · {runResponse.mode}
          </span>
        </span>
      }
      actions={<>
          {/* 뷰 모드 토글 */}
          <div className="flex items-center bg-secondary/60 rounded-xl p-[2px] gap-px" role="group" aria-label="결과 보기 방식">
            <button type="button" onClick={() => setResultView('summary')}
              aria-pressed={resultView === 'summary'}
              className={`flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md transition-colors ${
                resultView === 'summary' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              }`}
              title="모든 노드 한 줄 요약">
              <LayoutList className="w-3 h-3" aria-hidden /> 요약
            </button>
            <button type="button" onClick={() => setResultView('detail')}
              aria-pressed={resultView === 'detail'}
              className={`flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md transition-colors ${
                resultView === 'detail' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              }`}
              title="호스트별 stdout/stderr 전체">
              <Rows className="w-3 h-3" aria-hidden /> 상세
            </button>
          </div>

          {/* 공통 필터 */}
          <div className="relative">
            <input
              value={globalFilter}
              onChange={(e) => setGlobalFilter(e.target.value)}
              placeholder="공통 필터…"
              aria-label="실행 결과 공통 필터"
              className={cn(fieldClass, 'h-7 pl-2 pr-6 text-sm w-36')}
            />
            {globalFilter && (
              <button
                type="button"
                onClick={() => setGlobalFilter('')}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                title="필터 지우기"
                aria-label="필터 지우기"
              ><X className="w-3.5 h-3.5" aria-hidden /></button>
            )}
          </div>

          {/* 내보내기 */}
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => downloadBlob(
                resultsToCsv(runResponse.results, globalFilter, current?.label ?? ''),
                `bulk-exec-${exportTs()}.csv`,
                'text/csv',
              )}
              className="h-7 flex items-center gap-1 px-2 text-xs font-medium bg-secondary hover:bg-secondary/80 border border-border rounded-xl"
              title="필터 반영 CSV 내보내기">
              <Download className="w-3 h-3" aria-hidden /> CSV
            </button>
            <button type="button" onClick={() => downloadBlob(
                resultsToTxt(runResponse.results, globalFilter, current?.label ?? ''),
                `bulk-exec-${exportTs()}.txt`,
                'text/plain',
              )}
              className="h-7 flex items-center gap-1 px-2 text-xs font-medium bg-secondary hover:bg-secondary/80 border border-border rounded-xl"
              title="필터 반영 텍스트 내보내기">
              <Download className="w-3 h-3" aria-hidden /> TXT
            </button>
            <button type="button" onClick={async () => {
                const ok = await copyToClipboard(resultsToTxt(runResponse.results, globalFilter, current?.label ?? ''));
                setCopyToast(ok ? '클립보드에 복사됨' : '복사 실패');
                setTimeout(() => setCopyToast(null), 1500);
              }}
              className="h-7 flex items-center gap-1 px-2 text-xs font-medium bg-secondary hover:bg-secondary/80 border border-border rounded-xl"
              title="필터 반영 결과 클립보드 복사">
              <FileText className="w-3 h-3" aria-hidden /> 복사
            </button>
          </div>
      </>}
    >
      {copyToast && (
        <div role="status" className="px-3 py-1.5 text-xs bg-primary/5 text-primary border-b border-primary/20">
          {copyToast}
        </div>
      )}

      {/* 스크롤은 여기 한 겹뿐 — 행 안의 ExecOutputTabs 는 max-h-none. */}
      <div className="flex-1 overflow-auto min-h-0">
        {resultView === 'summary' ? (
          <SummaryResultsTable results={runResponse.results} globalFilter={globalFilter} />
        ) : (
          <DoubleScrollX>
            <table className="text-sm" style={{ tableLayout: 'fixed', width: 'max-content', minWidth: '100%' }}>
              <colgroup>
                {(['expand', 'host', 'status', 'exit', 'dur', 'summary'] as const).map((k) => (
                  <col key={k} style={{ width: `${detailColW.getWidth(k)}px` }} />
                ))}
              </colgroup>
              <thead>
                <tr className="border-b border-border bg-muted/30 text-left">
                  <th><span className="sr-only">펼치기</span></th>
                  <th className="relative px-3 py-2 text-sm font-medium text-muted-foreground">호스트
                    <ResizeGrip onMouseDown={(e) => detailColW.beginResize('host', e)} onDoubleClick={() => detailColW.autoFit('host')} />
                  </th>
                  <th className="relative px-3 py-2 text-sm font-medium text-muted-foreground">상태
                    <ResizeGrip onMouseDown={(e) => detailColW.beginResize('status', e)} onDoubleClick={() => detailColW.autoFit('status')} />
                  </th>
                  <th className="relative px-3 py-2 text-sm font-medium text-muted-foreground">exit
                    <ResizeGrip onMouseDown={(e) => detailColW.beginResize('exit', e)} onDoubleClick={() => detailColW.autoFit('exit')} />
                  </th>
                  <th className="relative px-3 py-2 text-sm font-medium text-muted-foreground">소요
                    <ResizeGrip onMouseDown={(e) => detailColW.beginResize('dur', e)} onDoubleClick={() => detailColW.autoFit('dur')} />
                  </th>
                  <th className="relative px-3 py-2 text-sm font-medium text-muted-foreground">요약
                    <ResizeGrip onMouseDown={(e) => detailColW.beginResize('summary', e)} onDoubleClick={() => detailColW.autoFit('summary')} />
                  </th>
                </tr>
              </thead>
              <tbody>
                {runResponse.results.map((r, idx) => (
                  <ResultRow
                    key={`${r.clusterId ?? ''}|${r.host}|${idx}`}
                    result={r}
                    globalFilter={globalFilter}
                  />
                ))}
              </tbody>
            </table>
          </DoubleScrollX>
        )}
      </div>
    </MacCard>
  );
}
