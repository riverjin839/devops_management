// 노드 메트릭 ▸ 설정 — 수집 여부·보고 주기·이력 보관과 에이전트 설치 매니페스트.
import { useState } from 'react';
import { Download, Save } from 'lucide-react';
import type { NodeMetricSettings } from '@/types';
import { nodeMetricsApi } from '@/services/api';
import { useSaveNodeMetricSettings } from '@/hooks/useNodeMetrics';
import { cn, formatApiError } from '@/lib/utils';
import { InfoHint, SwitchToggle, useToast } from '@/components/common';
import { MacCard } from '@/components/ui/MacCard';
import { BTN, BTN_PRIMARY } from '@/components/manager/shared';
import { INPUT, LABEL } from '@/components/k8s-inspector/inspectorMeta';
import { ADMIN_HINT } from './EditorBar';

export function SettingsTab({ clusterId, clusterName, settings, isAdmin }: { clusterId: string; clusterName: string; settings: NodeMetricSettings; isAdmin: boolean }) {
  const toast = useToast();
  const saveM = useSaveNodeMetricSettings();
  const [d, setD] = useState(settings);
  const [loading, setLoading] = useState(false);
  const ok = d.intervalSec >= 15 && d.intervalSec <= 3600 && d.historyHours >= 1 && d.historyHours <= 72;
  const save = () => saveM.mutate(d, {
    onSuccess: () => toast.success('설정 저장', '다음 보고부터 적용됩니다'),
    onError: (e) => toast.error('설정 저장 실패', formatApiError(e)),
  });
  const download = async () => {
    setLoading(true);
    try {
      const { yaml } = (await nodeMetricsApi.manifest(clusterId)).data;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([yaml], { type: 'application/yaml' }));
      a.download = `pep-node-agent-${clusterName || clusterId}.yaml`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      toast.error('매니페스트 받기 실패', formatApiError(e));
    } finally {
      setLoading(false);
    }
  };
  return (
    <div className="max-w-xl space-y-3">
      <MacCard title="수집">
        <fieldset disabled={!isAdmin} className="space-y-3">
          <SwitchToggle checked={d.enabled} onChange={(v) => setD({ ...d, enabled: v })} label="메트릭 수집" disabled={!isAdmin} hint={ADMIN_HINT} />
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1"><span className={LABEL}>주기(초) <InfoHint text="노드 에이전트 보고 주기 — 15~3600초. OS 파라미터·NIC 보고도 같은 주기입니다." /></span>
              <input className={INPUT} type="number" min={15} max={3600} value={d.intervalSec} onChange={(e) => setD({ ...d, intervalSec: Number(e.target.value) })} /></label>
            <label className="space-y-1"><span className={LABEL}>이력(시간) <InfoHint text="노드별 추이를 보관하는 시간 — 1~72시간. 노드 100대(디스크 8개)가 60초마다 6시간이면 DB 약 100MB, 시간과 비례해 늘어납니다." /></span>
              <input className={INPUT} type="number" min={1} max={72} value={d.historyHours} onChange={(e) => setD({ ...d, historyHours: Number(e.target.value) })} /></label>
          </div>
          <div className="flex"><button type="button" className={cn(BTN_PRIMARY, 'ml-auto')} onClick={save} disabled={!isAdmin || !ok || saveM.isPending} title={isAdmin ? undefined : ADMIN_HINT}>
            <Save className="h-4 w-4" aria-hidden />저장</button></div>
        </fieldset>
      </MacCard>
      {clusterId && (
        <MacCard title="에이전트" titleExtra={<InfoHint text={'kubectl apply 로 설치·갱신합니다. 메트릭은 에이전트 2.2.0 이상이 보냅니다.\nstat -f 명령에 새 경로를 더했으면 다시 받아 적용해야 그 경로를 읽습니다.'} />}>
          <button type="button" className={BTN} onClick={() => void download()} disabled={loading}><Download className="h-4 w-4" aria-hidden />매니페스트</button>
        </MacCard>
      )}
    </div>
  );
}
