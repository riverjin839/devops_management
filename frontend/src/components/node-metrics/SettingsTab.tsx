// 노드 메트릭 ▸ 설정 — 좌 수집 여부·보고 주기·이력 보관과 에이전트 기본값 / 우 에이전트 설치 매니페스트.
import { useState } from 'react';
import { Save } from 'lucide-react';
import { BusyLabel } from '@/components/ui/button';
import type { NodeMetricSettings } from '@/types';
import { useSaveNodeMetricSettings } from '@/hooks/useNodeMetrics';
import { cn, formatApiError } from '@/lib/utils';
import { InfoHint, SwitchToggle, useToast } from '@/components/common';
import { MacCard } from '@/components/ui/MacCard';
import { BTN_PRIMARY } from '@/components/manager/shared';
import { INPUT, LABEL } from '@/components/k8s-inspector/inspectorMeta';
import { ADMIN_HINT } from './EditorBar';
import { AgentDefaultsCard } from './AgentDefaultsCard';
import { ManifestCard } from './ManifestCard';

export function SettingsTab({ clusterId, clusterName, settings, isAdmin }: { clusterId: string; clusterName: string; settings: NodeMetricSettings; isAdmin: boolean }) {
  const toast = useToast();
  const saveM = useSaveNodeMetricSettings();
  const [d, setD] = useState(settings);
  const ok = d.intervalSec >= 15 && d.intervalSec <= 3600 && d.historyHours >= 1 && d.historyHours <= 72;
  const save = () => saveM.mutate(d, {
    onSuccess: () => toast.success('설정 저장', '다음 보고부터 적용됩니다'),
    onError: (e) => toast.error('설정 저장 실패', formatApiError(e)),
  });
  return (
    <div className="grid items-start gap-3 lg:grid-cols-[22rem_minmax(0,1fr)]">
      <div className="space-y-3">
        <MacCard title="수집">
          <fieldset disabled={!isAdmin} className="space-y-3">
            <SwitchToggle checked={d.enabled} onChange={(v) => setD({ ...d, enabled: v })} label="메트릭 수집" disabled={!isAdmin} hint={ADMIN_HINT} />
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1"><span className={LABEL}>주기(초) <InfoHint text="노드 에이전트 보고 주기 — 15~3,600초. OS 파라미터·NIC 보고도 같은 주기입니다." /></span>
                <input className={INPUT} type="number" min={15} max={3600} value={d.intervalSec} onChange={(e) => setD({ ...d, intervalSec: Number(e.target.value) })} /></label>
              <label className="space-y-1"><span className={LABEL}>이력(시간) <InfoHint text="노드별 추이를 보관하는 시간 — 1~72시간. 노드 100대(디스크 8개)가 60초마다 6시간이면 DB 약 100MB, 시간과 비례해 늘어납니다." /></span>
                <input className={INPUT} type="number" min={1} max={72} value={d.historyHours} onChange={(e) => setD({ ...d, historyHours: Number(e.target.value) })} /></label>
            </div>
            <div className="flex"><button type="button" className={cn(BTN_PRIMARY, 'ml-auto')} onClick={save} disabled={!isAdmin || !ok || saveM.isPending} title={isAdmin ? undefined : ADMIN_HINT} aria-busy={saveM.isPending}>
              <BusyLabel busy={saveM.isPending}><Save className="h-4 w-4" aria-hidden />저장</BusyLabel></button></div>
          </fieldset>
        </MacCard>
        <AgentDefaultsCard isAdmin={isAdmin} />
      </div>
      {clusterId && <ManifestCard key={clusterId} clusterId={clusterId} clusterName={clusterName} />}
    </div>
  );
}
