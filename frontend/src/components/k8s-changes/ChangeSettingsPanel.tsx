import { useState } from 'react';
import { BusyLabel } from '@/components/ui/button';
import { InfoHint, LoadingState, SwitchToggle, useToast } from '@/components/common';
import { BTN, BTN_PRIMARY } from '@/components/manager/shared';
import { fieldClass } from '@/components/ui/input';
import { useK8sChangeSettings, useSaveK8sChangeSettings } from '@/hooks/useK8sChanges';
import { formatApiError, cn } from '@/lib/utils';
import type { K8sChangeSettings } from '@/types';
import { kindLabel } from './shared';

const INPUT = cn(fieldClass, 'h-8 w-full px-2 text-sm');
type Draft = Omit<K8sChangeSettings, 'availableKinds'>;

/** 변경 기록 설정(admin) — 감시 종류·제외 NS·대상 클러스터·주기·보관(UI-First, AppSetting `k8s_changes.settings`). */
export function ChangeSettingsPanel({ clusterId, onClose }: { clusterId: string; onClose: () => void }) {
  const q = useK8sChangeSettings();
  if (q.isLoading || !q.data) return <LoadingState compact />;
  return <SettingsForm initial={q.data} clusterId={clusterId} onClose={onClose} />;
}

function SettingsForm({ initial, clusterId, onClose }: { initial: K8sChangeSettings; clusterId: string; onClose: () => void }) {
  const toast = useToast();
  const save = useSaveK8sChangeSettings();
  const { availableKinds, ...rest } = initial;
  const [d, setD] = useState<Draft>(rest);
  const [nsText, setNsText] = useState(rest.excludeNamespaces.join(', '));
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((p) => ({ ...p, [k]: v }));
  const onlyThis = d.clusterIds.length > 0;
  const included = !onlyThis || d.clusterIds.includes(clusterId);

  const submit = () => {
    const body: Draft = { ...d, excludeNamespaces: nsText.split(/[\s,]+/).filter(Boolean) };
    save.mutate(body, {
      onSuccess: () => { toast.success('변경 기록 설정을 저장했습니다'); onClose(); },
      onError: (e) => toast.error('변경 기록 설정 저장 실패', formatApiError(e)),
    });
  };

  return (
    <div className="space-y-3 text-sm">
      <SwitchToggle label="기록" checked={d.enabled} onChange={(v) => set('enabled', v)} />
      <label className="block">
        <span className="mb-1 flex items-center gap-1 text-xs text-muted-foreground">주기(분)</span>
        <input type="number" min={1} max={1440} className={INPUT} value={d.intervalMin}
          onChange={(e) => set('intervalMin', Number(e.target.value))} />
      </label>
      <fieldset>
        <legend className="mb-1 flex items-center gap-1 text-xs text-muted-foreground">
          감시 종류 <InfoHint text="Pod·Endpoints 처럼 자주 바뀌는 종류는 넣지 않는다. 뺀 종류의 기준점은 지워지고 다시 켜면 새로 시작한다." />
        </legend>
        <div className="flex flex-wrap gap-1">
          {availableKinds.map((k) => {
            const on = d.kinds.includes(k);
            return (
              <button key={k} type="button" aria-pressed={on}
                onClick={() => set('kinds', on ? d.kinds.filter((x) => x !== k) : [...d.kinds, k])}
                className={cn('rounded border px-1.5 py-0.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  on ? 'border-primary text-primary' : 'border-border text-muted-foreground hover:bg-secondary')}>
                {kindLabel(k)}
              </button>
            );
          })}
        </div>
      </fieldset>
      <label className="block">
        <span className="mb-1 block text-xs text-muted-foreground">제외 네임스페이스</span>
        <input className={INPUT} value={nsText} onChange={(e) => setNsText(e.target.value)} placeholder="kube-node-lease, ..." />
      </label>
      <fieldset>
        <legend className="mb-1 flex items-center gap-1 text-xs text-muted-foreground">
          대상 클러스터 <InfoHint text="전체 = kubeconfig 가 있는 모든 클러스터. 큰 클러스터만 빼려면 지정으로 바꾼다." />
        </legend>
        <div className="flex flex-wrap items-center gap-2">
          <SwitchToggle label="지정" checked={onlyThis} onChange={(v) => set('clusterIds', v ? [clusterId] : [])} />
          {onlyThis && (
            <SwitchToggle label="이 클러스터" checked={included}
              onChange={(v) => set('clusterIds', v ? [...d.clusterIds, clusterId] : d.clusterIds.filter((x) => x !== clusterId))} />
          )}
          {onlyThis && <span className="text-xs text-muted-foreground">{d.clusterIds.length}개</span>}
        </div>
      </fieldset>
      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className="mb-1 block text-xs text-muted-foreground">보관(일)</span>
          <input type="number" min={1} max={400} className={INPUT} value={d.retentionDays}
            onChange={(e) => set('retentionDays', Number(e.target.value))} />
        </label>
        <label className="block">
          <span className="mb-1 flex items-center gap-1 text-xs text-muted-foreground">
            종류당 상한 <InfoHint text="넘으면 그 종류는 앞부분만 비교하고 삭제는 판정하지 않는다." />
          </span>
          <input type="number" min={100} max={100000} className={INPUT} value={d.maxObjectsPerKind}
            onChange={(e) => set('maxObjectsPerKind', Number(e.target.value))} />
        </label>
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" className={BTN} onClick={onClose}>취소</button>
        <button type="button" className={BTN_PRIMARY} onClick={submit} disabled={save.isPending} aria-busy={save.isPending}><BusyLabel busy={save.isPending}>저장</BusyLabel></button>
      </div>
    </div>
  );
}
