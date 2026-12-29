// 1단계 — 새 클러스터의 이름·버전과, 설치를 실행할 클러스터.
import type { ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { MacCard } from '@/components/ui/MacCard';
import { formatNumber } from '@/lib/utils';
import type { BuildRunnerRow, BuildVersionRow } from '@/types';
import { INPUT } from '../Field';
import { ProjectField } from '../ProjectField';
import type { Draft } from './draft';

const CNI = ['calico', 'cilium', 'flannel', 'kube-ovn'];

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="grid grid-cols-[8rem_minmax(0,24rem)] items-center gap-3 px-4 py-2 text-sm">
      <span className="font-semibold" title={hint}>{label}</span>{children}
    </label>
  );
}

export function StepCluster({ draft, patch, versions, runners, branch }: {
  draft: Draft; patch: (p: Partial<Draft>) => void; versions: BuildVersionRow[]; runners: BuildRunnerRow[]; branch: string;
}) {
  const fixed = !!draft.clusterId;
  const runner = runners.find((r) => (draft.runner === null ? r.preferred : r.clusterId === draft.runner));
  const range = versions.find((v) => v.kubespray === draft.kubespray);
  return (
    <div className="flex flex-col gap-3">
      <MacCard title="새 클러스터" bodyPadding="py-2">
        <Row label="이름"><input className={INPUT} value={draft.name} disabled={fixed} autoFocus spellCheck={false} onChange={(e) => patch({ name: e.target.value.trim() })} /></Row>
        <Row label="Kubespray" hint="이 클러스터는 이 버전으로 고정됩니다">
          <select className={INPUT} value={draft.kubespray} disabled={fixed} onChange={(e) => patch({ kubespray: e.target.value, k8s: versions.find((v) => v.kubespray === e.target.value)?.k8sMax ?? '' })}>
            {versions.map((v) => <option key={v.kubespray}>{v.kubespray}</option>)}</select>
        </Row>
        <Row label="K8S 버전" hint={range && `${range.kubespray} 은 ${range.k8sMin}–${range.k8sMax} 를 설치합니다`}><input className={INPUT} value={draft.k8s} spellCheck={false} onChange={(e) => patch({ k8s: e.target.value.trim() })} /></Row>
        <Row label="CNI" hint="파드 네트워크를 만드는 구성요소"><select className={INPUT} value={draft.cni} onChange={(e) => patch({ cni: e.target.value })}>{CNI.map((x) => <option key={x}>{x}</option>)}</select></Row>
        <div className="max-w-[33.5rem] px-4 py-2"><ProjectField value={draft.project} disabled={fixed} onChange={(project) => patch({ project })} /></div>
        <Row label="브랜치" hint="설정의 규칙으로 정합니다. 등록한 뒤 「등록 정보」에서 바꿀 수 있습니다"><span className="truncate text-muted-foreground">{branch || '—'}</span></Row>
      </MacCard>
      <MacCard title="실행 클러스터" bodyPadding="py-2">
        <Row label="등록된 클러스터" hint="Kubespray 이미지를 띄워 설치를 실행하는 클러스터. 여기에는 K8S 를 새로 설치하지 않습니다">
          <select className={INPUT} value={runner?.clusterId ?? ''} disabled={fixed} onChange={(e) => patch({ runner: e.target.value })}>
            {runners.map((r) => (
              <option key={r.clusterId} value={r.clusterId} disabled={!r.ready?.ok}>
                {r.name}{r.ready?.ok ? ` · 작업 ${formatNumber(r.busy)} / ${formatNumber(r.maxParallel)}` : r.ready ? ' · 준비 확인 실패' : ' · 준비 확인 전'}</option>
            ))}</select>
        </Row>
        <ol aria-label="설치 경로" className="mx-4 my-2 flex flex-wrap items-center gap-3 text-sm">
          {([['요청', 'PEP'], ['실행 클러스터 — Kubespray', runner?.name ?? '—'], ['설치할 노드 — 새 K8S', draft.name || '—']] as const).map(([role, name], i) => (
            <li key={role} className="flex items-center gap-3">
              {i > 0 && <ArrowRight className="h-4 w-4 text-muted-foreground" aria-hidden />}
              <span className="rounded-lg border border-border bg-card px-3 py-2"><span className="block text-xs text-muted-foreground">{role}</span><span className="font-semibold">{name}</span></span>
            </li>
          ))}
        </ol>
      </MacCard>
    </div>
  );
}
