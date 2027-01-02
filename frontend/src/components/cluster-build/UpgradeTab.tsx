// K8S 구축 ▸ 클러스터 ▸ 업그레이드 영향 — 목표 버전까지 올리면 제거되는 API 를 쓰는 리소스·Helm 릴리스, kubelet 버전 차이(조회 전용).
import { useState } from 'react';
import { EmptyState, ErrorState, InfoHint, LoadingState } from '@/components/common';
import { INPUT, ROW, TABLE } from '@/components/k8s-inspector/inspectorMeta';
import { LEVEL_TEXT, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { MacCard } from '@/components/ui/MacCard';
import { useK8sUpgradeImpact, usePartialErrorsToast } from '@/hooks/useK8sAudit';
import { cn, formatNumber } from '@/lib/utils';
import type { K8sUpgradeFinding } from '@/types';

const MONO = 'font-mono text-xs';

const SOURCE: Record<K8sUpgradeFinding['source'], (f: K8sUpgradeFinding) => string> = {
  live: () => '직접 적용',
  helm: (f) => `Helm · ${f.release}`,
  request: (f) => `API 호출 · ${formatNumber(f.calls?.verbs.reduce((n, v) => n + v.count, 0) ?? 0)}회`,
};

function callsHint(calls: K8sUpgradeFinding['calls']) {
  if (!calls) return undefined;
  const since = calls.window === '24h' ? '최근 24시간' : 'API 서버 시작 뒤';
  const verbs = calls.verbs.map((v) => `${v.verb} ${formatNumber(v.count)}`).join(' · ');
  return `${since}: ${verbs || '호출 없음'}\n누가 불렀는지는 감사 로그의 k8s.io/deprecated 표시로 찾습니다.`;
}

export function UpgradeTab({ clusterId }: { clusterId: string }) {
  const [target, setTarget] = useState('');
  const q = useK8sUpgradeImpact(clusterId, target);
  const data = q.data;

  usePartialErrorsToast(data?.errors);

  const picker = data && (
    <select className={cn(INPUT, 'w-28')} value={data.target} onChange={(e) => setTarget(e.target.value)} aria-label="목표 버전">
      {data.choices.map((c) => <option key={c} value={c}>{c}</option>)}
    </select>
  );
  if (q.isLoading) return <LoadingState />;
  if (q.isError || !data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const bad = data.nodes.incompatible;
  const { total, seen } = data.apiServers;

  return (
    <div className="space-y-3">
      <MacCard title="제거되는 API" bodyPadding="p-0" actions={picker}
        titleExtra={(
          <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
            <InfoHint text="managedFields·last-applied 의 apiVersion 과 Helm 최신 리비전 매니페스트, API 서버가 받은 호출에서 찾습니다. Helm 매니페스트에 남은 제거 API 는 다음 helm upgrade 를 실패시킵니다." />
            <span className="tabular-nums">{data.gitVersion} · {data.path.join(' → ')}</span>
            {total !== null && seen < total && (
              <span className={cn('inline-flex items-center gap-1.5 tabular-nums', LEVEL_TEXT.warning)}>
                호출 확인 {seen} / {total}
                <InfoHint text="API 서버마다 받은 호출을 따로 셉니다. 확인하지 못한 서버로 들어온 호출은 이 표에 없습니다. Prometheus 가 모든 API 서버를 수집하면 전부 확인합니다." />
              </span>
            )}
          </span>
        )}>
        {data.findings.length === 0 ? <EmptyState compact title="제거되는 API 사용 없음" /> : (
          <div className="overflow-x-auto">
            <table className={TABLE}>
              <thead>
                <tr>
                  <th className={SHEET_TH}>수준</th><th className={SHEET_TH}>리소스</th><th className={SHEET_TH}>현재 apiVersion</th>
                  <th className={SHEET_TH}>대체</th><th className={SHEET_TH}>제거</th><th className={SHEET_TH}>출처</th>
                </tr>
              </thead>
              <tbody>
                {data.findings.map((f, i) => (
                  <tr key={`${f.source}/${f.release}/${f.kind}/${f.namespace}/${f.name}/${i}`} className={ROW}>
                    <td className={cn(SHEET_TD, f.level === 'crit' ? LEVEL_TEXT.critical : LEVEL_TEXT.warning)}>{f.level === 'crit' ? '위험' : '주의'}</td>
                    <td className={SHEET_TD}>{[f.kind, f.namespace, f.name].filter(Boolean).join('/')}</td>
                    <td className={cn(SHEET_TD, MONO)}>{f.apiVersion}</td>
                    <td className={cn(SHEET_TD, MONO)}>{f.replacement || '없음'}</td>
                    <td className={cn(SHEET_TD, 'tabular-nums')}>{f.removedIn}</td>
                    <td className={cn(SHEET_TD, 'tabular-nums')} title={callsHint(f.calls)}>{SOURCE[f.source](f)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </MacCard>

      <MacCard title="단계" bodyPadding="p-0"
        titleExtra={(
          <span className={cn('inline-flex items-center gap-1.5 text-xs', bad.length > 0 ? LEVEL_TEXT.warning : 'text-muted-foreground')}>
            kubelet {data.nodes.total - bad.length} / {formatNumber(data.nodes.total)} 호환
            <InfoHint text={`kubelet 은 API 서버보다 최대 ${data.nodes.allowedSkew} minor 낮을 수 있습니다.${bad.length ? ` 먼저 올릴 노드: ${bad.map((n) => `${n.name}(${n.version})`).join(', ')}` : ''}`} />
          </span>
        )}>
        <div className="overflow-x-auto">
          <table className={TABLE}>
            <thead><tr><th className={SHEET_TH}>단계</th><th className={SHEET_TH}>제거 API</th><th className={SHEET_TH}>사용 중</th></tr></thead>
            <tbody>
              {data.steps.map((s) => (
                <tr key={s.to} className={ROW}>
                  <td className={cn(SHEET_TD, 'tabular-nums')}>{s.from} → {s.to}</td>
                  <td className={cn(SHEET_TD, 'text-muted-foreground')} title={s.removedApis.join('\n')}>
                    {s.removedApis.length ? `${s.removedApis.length}종` : '없음'}
                  </td>
                  <td className={cn(SHEET_TD, 'tabular-nums')}>
                    {s.found ? <span className={LEVEL_TEXT.critical}>{s.found}</span>
                      : <span className="text-muted-foreground">0</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </MacCard>
    </div>
  );
}
