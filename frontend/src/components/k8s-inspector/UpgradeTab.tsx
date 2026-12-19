// K8S 인스펙터 「업그레이드 영향」 — 목표 버전까지 올리면 제거되는 API 를 쓰는 리소스·Helm 릴리스, kubelet 버전 차이(조회 전용).
import { useEffect, useState } from 'react';
import { EmptyState, ErrorState, InfoHint, LoadingState, useToast } from '@/components/common';
import { LevelIcon } from '@/components/manager/badges';
import { SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { MacCard } from '@/components/ui/MacCard';
import { useK8sUpgradeImpact } from '@/hooks/useK8sAudit';
import { cn } from '@/lib/utils';
import { INPUT, ROW, TABLE } from './inspectorMeta';

const MONO = 'font-mono text-xs';

export function UpgradeTab({ clusterId }: { clusterId: string }) {
  const [target, setTarget] = useState('');
  const q = useK8sUpgradeImpact(clusterId, target);
  const toast = useToast();
  const data = q.data;

  useEffect(() => {
    if (data?.errors.length) toast.error('일부 리소스를 읽지 못했습니다', data.errors.join(' · '));
  }, [data, toast]);

  const picker = data && (
    <select className={cn(INPUT, 'w-28')} value={data.target} onChange={(e) => setTarget(e.target.value)} aria-label="목표 버전">
      {data.choices.map((c) => <option key={c} value={c}>{c}</option>)}
    </select>
  );
  if (q.isLoading) return <LoadingState />;
  if (q.isError || !data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const bad = data.nodes.incompatible;

  return (
    <div className="space-y-3">
      <MacCard title="제거되는 API" bodyPadding="p-0" actions={picker}
        titleExtra={(
          <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
            <InfoHint text="managedFields·last-applied 의 apiVersion 과 Helm 최신 리비전 매니페스트에서 찾습니다. Helm 매니페스트에 남은 제거 API 는 다음 helm upgrade 를 실패시킵니다." />
            <span className="tabular-nums">{data.gitVersion} → {data.target} · {data.path.join(' → ')}</span>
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
                    <td className={SHEET_TD}><span className="inline-flex items-center gap-1.5"><LevelIcon level="critical" />위험</span></td>
                    <td className={SHEET_TD}>{f.kind}/{f.namespace ? `${f.namespace}/` : ''}{f.name}</td>
                    <td className={cn(SHEET_TD, MONO)}>{f.apiVersion}</td>
                    <td className={cn(SHEET_TD, MONO)}>{f.replacement || '없음'}</td>
                    <td className={cn(SHEET_TD, 'tabular-nums')}>{f.removedIn}</td>
                    <td className={SHEET_TD}>{f.source === 'helm' ? `Helm · ${f.release}` : '직접 적용'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </MacCard>

      <MacCard title="단계" bodyPadding="p-0"
        titleExtra={(
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            {bad.length > 0 && <LevelIcon level="warning" />}
            kubelet {data.nodes.total - bad.length} / {data.nodes.total} 호환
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
                    {s.found ? <span className="inline-flex items-center gap-1.5"><LevelIcon level="critical" />{s.found}</span>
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
