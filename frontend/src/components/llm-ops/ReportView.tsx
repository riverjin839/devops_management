// 운영 점검 리포트 본문 — 요약(LLM)·권장 조치(LLM)·집계 표(코드 집계)·MD 내보내기.
import { Download } from 'lucide-react';
import { downloadBlob } from '@/lib/download';
import { cn, formatApiError } from '@/lib/utils';
import { InfoHint, useToast } from '@/components/common';
import { llmOpsApi } from '@/services/api';
import type { LlmOpsReport } from '@/types';
import { STATUS_LABEL } from './labels';


export function StatusText({ status }: { status: string }) {
  return (
    <span className={cn('font-semibold', status === 'critical' ? 'text-status-critical'
      : status === 'warning' ? 'text-status-warning' : 'text-foreground')}>{STATUS_LABEL[status] ?? status}</span>
  );
}

export function ReportView({ report }: { report: LlmOpsReport }) {
  const toast = useToast();
  const st = report.stats;
  const exportMd = async () => {
    try {
      const r = await llmOpsApi.reportMarkdown(report.id);
      downloadBlob(`ops-report-${report.reportDate}.md`, r.data);
    } catch (e) {
      toast.error('내보내지 못했습니다', formatApiError(e));
    }
  };
  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span>종합 <StatusText status={report.overallStatus} /></span>
        {st && (
          <span className="text-muted-foreground tabular-nums">
            열린 이슈 {st.issues.open} (심각 {st.issues.critical} · 경고 {st.issues.warning}) · 신규 {st.issues.new} · 해결 {st.issues.resolved} · 이월 {st.issues.carryover}
          </span>
        )}
        {report.degraded && <span className="rounded-md bg-secondary px-1.5 text-xs text-muted-foreground" title="LLM 을 쓸 수 없어 집계만 실었다">집계만</span>}
        <button type="button" onClick={() => { void exportMd(); }}
          className="ml-auto inline-flex items-center gap-1 rounded-xl border border-border px-2 py-1 text-xs hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Download className="h-3.5 w-3.5" aria-hidden /> MD 내보내기
        </button>
      </div>
      {report.narrative?.summary && (
        <section>
          <h3 className="mb-1 flex items-center gap-1 text-xs text-muted-foreground">요약 <InfoHint text="LLM 이 집계 숫자를 바탕으로 쓴 문장. 숫자는 아래 집계 표가 원본이다." /></h3>
          <p className="whitespace-pre-wrap text-foreground">{report.narrative.summary}</p>
        </section>
      )}
      {(report.narrative?.recommendations?.length ?? 0) > 0 && (
        <section>
          <h3 className="mb-1 text-xs text-muted-foreground">권장 조치</h3>
          <ol className="list-decimal space-y-0.5 pl-5 text-foreground">
            {report.narrative?.recommendations?.map((r, i) => <li key={i}>{r}</li>)}
          </ol>
        </section>
      )}
      {st && st.perCluster.length > 0 && (
        <section>
          <h3 className="mb-1 flex items-center gap-1 text-xs text-muted-foreground">집계 <InfoHint text="코드가 결정적으로 센 값(LLM 아님). 알람은 그날 수신 / 지금 발생 중." /></h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="py-1 pr-2 font-normal">클러스터</th><th className="py-1 pr-2 font-normal">상태</th>
                  <th className="py-1 pr-2 text-right font-normal">심각</th><th className="py-1 pr-2 text-right font-normal">경고</th>
                  <th className="py-1 pr-2 text-right font-normal">신규</th><th className="py-1 pr-2 text-right font-normal">해결</th>
                  <th className="py-1 pr-2 text-right font-normal">이월</th><th className="py-1 text-right font-normal">알람</th>
                </tr>
              </thead>
              <tbody>
                {st.perCluster.map((p) => (
                  <tr key={p.clusterId} className="border-b border-border last:border-b-0">
                    <td className="py-1 pr-2 text-foreground">{p.clusterName}</td>
                    <td className="py-1 pr-2"><StatusText status={p.status} /></td>
                    <td className="py-1 pr-2 text-right">{p.issues.critical}</td>
                    <td className="py-1 pr-2 text-right">{p.issues.warning}</td>
                    <td className="py-1 pr-2 text-right">{p.issues.new}</td>
                    <td className="py-1 pr-2 text-right">{p.issues.resolved}</td>
                    <td className="py-1 pr-2 text-right">{p.issues.carryover}</td>
                    <td className="py-1 text-right">{p.alerts.received}/{p.alerts.firing}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
