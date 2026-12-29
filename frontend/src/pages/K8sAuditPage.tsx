// K8s 클러스터 허브 ▸ 구성 ▸ 권장 설정 점검(`/manager/clusters/:clusterId/audit`) — 워크로드 파드 템플릿을 규칙으로 판정(조회 전용). 문제(위험·주의)만 시트로 보이고 정상은 접는다.
import { useMemo, useState } from 'react';
import { RefreshCw, SlidersHorizontal } from 'lucide-react';
import { EmptyState, ErrorState, InfoHint, LoadingState, PageShell } from '@/components/common';
import { AuditRulesDialog } from '@/components/k8s-audit/AuditRulesDialog';
import { INPUT, ROW, TABLE } from '@/components/k8s-inspector/inspectorMeta';
import { BTN, LEVEL_TEXT, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { MacCard } from '@/components/ui/MacCard';
import { useK8sBestPractices, usePartialErrorsToast } from '@/hooks/useK8sAudit';
import { useK8sHub } from '@/lib/k8sHub';
import { cn, formatRelativeTime } from '@/lib/utils';
import type { K8sAuditFinding } from '@/types';

const AUDIT_LEVEL = { crit: { level: 'critical', label: '위험' }, warn: { level: 'warning', label: '주의' } } as const;

export function K8sAuditPage() {
  const clusterId = useK8sHub()?.clusterId ?? '';
  const q = useK8sBestPractices(clusterId);
  const [ns, setNs] = useState('');
  const [category, setCategory] = useState('');
  const [text, setText] = useState('');
  const [showPassed, setShowPassed] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const data = q.data;

  usePartialErrorsToast(data?.errors);

  const namespaces = useMemo(() => [...new Set([...(data?.findings ?? []), ...(data?.passed ?? [])].map((f) => f.namespace))].sort(), [data]);
  const categories = useMemo(() => [...new Set((data?.rules ?? []).map((r) => r.category))], [data]);
  const help = useMemo(() => Object.fromEntries((data?.rules ?? []).map((r) => [r.key, r.help])), [data]);
  const match = (f: { namespace: string; name: string }) => (!ns || f.namespace === ns) && (!text || f.name.includes(text));
  const findings = (data?.findings ?? []).filter((f) => match(f) && (!category || f.category === category));
  const passed = (data?.passed ?? []).filter(match);
  const crit = findings.filter((f) => f.level === 'crit').length;

  const actions = (
    <span className="flex items-center gap-2">
      <button type="button" className={BTN} onClick={() => setRulesOpen(true)}><SlidersHorizontal className="h-4 w-4" aria-hidden />규칙</button>
      <button type="button" className={BTN} onClick={() => void q.refetch()} disabled={q.isFetching}>
        <RefreshCw className={cn('h-4 w-4', q.isFetching && 'animate-spin')} aria-hidden />다시 검사
      </button>
    </span>
  );

  return (
    <PageShell density="console">
      <MacCard title="권장 설정 점검" bodyPadding="p-0" actions={actions}
        titleExtra={(
          <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
            <InfoHint text="Deployment·StatefulSet·DaemonSet·CronJob 의 파드 템플릿을 보안·안정성·자원 규칙으로 판정합니다. 클러스터에 쓰지 않습니다. 규칙 끄기·제외 네임스페이스는 「규칙」에서." />
            {data && <span>{formatRelativeTime(data.scannedAt)} · 규칙 {data.activeRules}개</span>}
          </span>
        )}>
        {q.isLoading ? <LoadingState />
          : q.isError || !data ? <ErrorState error={q.error} onRetry={() => void q.refetch()} />
          : (
            <>
              <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
                <select className={cn(INPUT, 'w-44')} value={ns} onChange={(e) => setNs(e.target.value)} aria-label="네임스페이스">
                  <option value="">네임스페이스 전체</option>
                  {namespaces.map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
                <select className={cn(INPUT, 'w-32')} value={category} onChange={(e) => setCategory(e.target.value)} aria-label="분류">
                  <option value="">분류 전체</option>
                  {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <input className={cn(INPUT, 'w-52')} value={text} onChange={(e) => setText(e.target.value)} placeholder="이름 검색" aria-label="이름 검색" />
                <span className="ml-auto text-sm tabular-nums text-muted-foreground">
                  위험 {crit} · 주의 {findings.length - crit} · 정상 {passed.length}
                </span>
              </div>
              {findings.length === 0 ? <EmptyState compact title="문제 없음" />
                : <FindingsTable rows={findings} help={help} />}
              {passed.length > 0 && (
                <div className="border-t border-border">
                  <button type="button" aria-expanded={showPassed} onClick={() => setShowPassed((v) => !v)}
                    className="w-full px-3 py-2 text-left text-sm text-muted-foreground hover:bg-row-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                    {showPassed ? `정상 ${passed.length}개 접기` : `정상 ${passed.length}개`}
                  </button>
                  {showPassed && (
                    <div className="overflow-x-auto">
                      <table className={TABLE}>
                        <thead><tr><th className={SHEET_TH}>대상</th><th className={SHEET_TH}>네임스페이스</th><th className={SHEET_TH}>통과 규칙</th></tr></thead>
                        <tbody>
                          {passed.map((p) => (
                            <tr key={`${p.kind}/${p.namespace}/${p.name}`} className={ROW}>
                              <td className={SHEET_TD}>{p.kindLabel}/{p.name}</td>
                              <td className={SHEET_TD}>{p.namespace}</td>
                              <td className={cn(SHEET_TD, 'tabular-nums text-muted-foreground')}>{p.rules} / {p.rules}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        {rulesOpen && <AuditRulesDialog onClose={() => setRulesOpen(false)} />}
      </MacCard>
    </PageShell>
  );
}

function FindingsTable({ rows, help }: { rows: K8sAuditFinding[]; help: Record<string, string> }) {
  return (
    <div className="overflow-x-auto">
      <table className={TABLE}>
        <thead>
          <tr>
            <th className={SHEET_TH}>수준</th><th className={SHEET_TH}>대상</th><th className={SHEET_TH}>네임스페이스</th>
            <th className={SHEET_TH}>규칙</th><th className={SHEET_TH}>근거</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((f) => (
            <tr key={`${f.kind}/${f.namespace}/${f.name}/${f.rule}`} className={ROW}>
              <td className={SHEET_TD}>
                <span className={LEVEL_TEXT[AUDIT_LEVEL[f.level].level]}>{AUDIT_LEVEL[f.level].label}</span>
              </td>
              <td className={SHEET_TD}>{f.kindLabel}/{f.name}</td>
              <td className={SHEET_TD}>{f.namespace}</td>
              <td className={SHEET_TD} title={help[f.rule]}>{f.label}</td>
              <td className={cn(SHEET_TD, 'max-w-[28rem] truncate font-mono text-xs')} title={f.evidence}>{f.evidence}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
