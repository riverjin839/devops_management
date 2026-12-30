// 1단계 — 새 클러스터의 이름·버전과, 설치를 실행할 클러스터. 확인한 적 없는 실행 클러스터는 관리자에게 바로 확인한다.
import { useEffect, useRef, type ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { BusyLabel } from '@/components/ui/button';
import { fieldClass } from '@/components/ui/input';
import { MacCard } from '@/components/ui/MacCard';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';
import { BTN } from '@/components/manager/shared';
import { useBuildComponents, useBuildReleases } from '@/hooks/useClusterBuild';
import { useAuthStore } from '@/stores/authStore';
import { cn, formatApiError, formatNumber } from '@/lib/utils';
import type { BuildRunnerRow, BuildVersionRow } from '@/types';
import { INPUT } from '../Field';
import { ProjectField } from '../ProjectField';
import { useRunnerPrepare } from '../useRunnerPrepare';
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
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const { prepare, step, busy } = useRunnerPrepare();
  const tried = useRef(new Set<string>());
  const unchecked = isAdmin && !fixed && runner && !runner.ready ? runner : undefined;
  useEffect(() => {
    if (!unchecked || tried.current.has(unchecked.clusterId)) return;
    tried.current.add(unchecked.clusterId);
    void prepare(unchecked.clusterId, unchecked.name);
  }, [unchecked, prepare]);
  const newer = useBuildReleases(!fixed).data?.items[0];
  const parts = useBuildComponents(draft.kubespray, draft.k8s);
  const pin = (name: string, version: string) => patch({ pins: [...draft.pins.filter((p) => p.name !== name), ...(version ? [{ name, version }] : [])] });
  return (
    <div className="flex flex-col gap-3">
      <MacCard title="새 클러스터" bodyPadding="py-2"
        actions={newer && <Link className="text-sm text-primary hover:underline" to="/build?tab=settings" title="설정 ▸ 버전의 「새 릴리스」로 추가합니다">새 릴리스 {newer.kubespray}</Link>}>
        <Row label="이름"><input className={INPUT} value={draft.name} disabled={fixed} autoFocus spellCheck={false} onChange={(e) => patch({ name: e.target.value.trim() })} /></Row>
        <Row label="Kubespray" hint="이 클러스터는 이 버전으로 고정됩니다">
          <select className={INPUT} value={draft.kubespray} disabled={fixed} onChange={(e) => patch({ kubespray: e.target.value, k8s: versions.find((v) => v.kubespray === e.target.value)?.k8sMax ?? '', pins: [] })}>
            {versions.map((v) => <option key={v.kubespray}>{v.kubespray}</option>)}</select>
        </Row>
        <Row label="K8S 버전" hint={range && `${range.kubespray} 은 ${range.k8sMin}–${range.k8sMax} 를 설치합니다`}><input className={INPUT} value={draft.k8s} list="k8s-versions" spellCheck={false} onChange={(e) => patch({ k8s: e.target.value.trim(), pins: [] })} /></Row>
        <datalist id="k8s-versions">{parts.data?.k8sVersions.map((v) => <option key={v} value={v}>{v}</option>)}</datalist>
        <Row label="CNI" hint="파드 네트워크를 만드는 구성요소"><select className={INPUT} value={draft.cni} onChange={(e) => patch({ cni: e.target.value })}>{CNI.map((x) => <option key={x}>{x}</option>)}</select></Row>
        <div className="max-w-[33.5rem] px-4 py-2"><ProjectField value={draft.project} disabled={fixed} onChange={(project) => patch({ project })} /></div>
        <Row label="브랜치" hint="설정의 규칙으로 정합니다. 등록한 뒤 「등록 정보」에서 바꿀 수 있습니다"><span className="truncate text-muted-foreground">{branch || '—'}</span></Row>
      </MacCard>
      <MacCard title="실행 클러스터" bodyPadding="py-2"
        actions={isAdmin && runner && !fixed && !runner.ready?.ok && (
          <button type="button" className={BTN} disabled={busy} aria-busy={busy} onClick={() => void prepare(runner.clusterId, runner.name)}><BusyLabel busy={busy}>다시 확인</BusyLabel></button>
        )}>
        <Row label="등록된 클러스터" hint="Kubespray 이미지를 띄워 설치를 실행하는 클러스터. 여기에는 K8S 를 새로 설치하지 않습니다">
          <select className={INPUT} value={runner?.clusterId ?? ''} disabled={fixed} onChange={(e) => patch({ runner: e.target.value })}>
            {runners.map((r) => (
              <option key={r.clusterId} value={r.clusterId} disabled={!isAdmin && !r.ready?.ok}>
                {r.name}{r.ready?.ok ? ` · 작업 ${formatNumber(r.busy)} / ${formatNumber(r.maxParallel)}` : r.ready ? ' · 준비 확인 실패' : ' · 준비 확인 전'}</option>
            ))}</select>
        </Row>
        {runner && !runner.ready?.ok && (
          <p role="status" className={cn('px-4 py-2 text-sm', runner.ready && !busy ? 'truncate text-status-critical' : 'text-muted-foreground')} title={runner.ready?.error ?? undefined}>
            {busy ? `${step} 확인 중` : runner.ready ? runner.ready.error : '확인 전'}</p>
        )}
        <ol aria-label="설치 경로" className="mx-4 my-2 flex flex-wrap items-center gap-3 text-sm">
          {([['요청', 'PEP'], ['실행 클러스터 — Kubespray', runner?.name ?? '—'], ['설치할 노드 — 새 K8S', draft.name || '—']] as const).map(([role, name], i) => (
            <li key={role} className="flex items-center gap-3">
              {i > 0 && <ArrowRight className="h-4 w-4 text-muted-foreground" aria-hidden />}
              <span className="rounded-lg border border-border bg-card px-3 py-2"><span className="block text-xs text-muted-foreground">{role}</span><span className="font-semibold">{name}</span></span>
            </li>
          ))}
        </ol>
      </MacCard>
      <MacCard title="컴포넌트" bodyPadding="p-0" titleExtra={draft.pins.length > 0 && <span className="text-xs tabular-nums text-muted-foreground">고정 {formatNumber(draft.pins.length)}</span>}>
        {parts.error ? <p className="truncate px-4 py-2 text-sm text-status-critical" title={formatApiError(parts.error)}>{formatApiError(parts.error)}</p>
          : !parts.data ? <p className="px-4 py-2 text-sm text-muted-foreground">읽는 중</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr><th scope="col" className={SHEET_TH}>컴포넌트</th><th scope="col" className={SHEET_TH} title="이 Kubespray·K8S 로 설치되는 버전">버전</th>
                  <th scope="col" className={SHEET_TH} title="바꿔 설치할 버전. 그 Kubespray 에 체크섬이 있는 것만">고정</th></tr></thead>
                <tbody>{parts.data.components.filter((c) => c.version).map((c) => {
                  const options = parts.data!.pins.find((p) => p.name === c.name)?.options;
                  return (
                    <tr key={c.name}><td className={cn(SHEET_TD, 'font-semibold')}>{c.name}</td><td className={cn(SHEET_TD, 'tabular-nums')}>{c.version}</td>
                      <td className={SHEET_TD}>{options && (
                        <select className={cn(fieldClass, 'h-7 w-40 px-2 text-sm')} aria-label={`${c.name} 고정`} disabled={fixed} value={draft.pins.find((p) => p.name === c.name)?.version ?? ''} onChange={(e) => pin(c.name, e.target.value)}>
                          <option value="">기본값</option>{options.map((v) => <option key={v} value={v}>{v.replace(/^v/, '')}</option>)}</select>
                      )}</td></tr>
                  );
                })}</tbody>
              </table>
            </div>
          )}
      </MacCard>
    </div>
  );
}
