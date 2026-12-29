// 설정 ▸ 실행 클러스터 — Kubespray 이미지를 Job 으로 띄울, 이미 있는 K8S. 준비 확인을 통과한 것만 구축할 때 고를 수 있다.
import { useRef, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useToast } from '@/components/common';
import { BusyLabel } from '@/components/ui/button';
import { MacCard } from '@/components/ui/MacCard';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';
import { BTN, BTN_ICON } from '@/components/manager/shared';
import { useClusters } from '@/hooks/useCluster';
import { useBuildRunners, useProbe } from '@/hooks/useClusterBuild';
import { cn, formatApiError, formatNumber, formatRelativeTime } from '@/lib/utils';
import type { BuildRunner } from '@/types';
import { Field, FormDialog, INPUT } from './Field';

const OWN = 'PEP 가 있는 클러스터';
/** 권한이 없을 때 관리자가 실행 클러스터에 적용할 것. */
const APPLY = 'kubectl apply -k deploy/k8s/cluster-build';
type TextKey = { [K in keyof BuildRunner]: BuildRunner[K] extends string ? K : never }[keyof BuildRunner];
const TEXTS: [TextKey, string, string][] = [
  ['namespace', '네임스페이스', '설치 Job 만 도는 네임스페이스'],
  ['image', 'Kubespray 이미지', '{version} 은 클러스터마다 고정한 버전. 폐쇄망이면 사내 저장소 주소로 바꿉니다'],
  ['reporterImage', '보고기 이미지', '진행과 로그를 PEP 로 보내는 작은 실행 파일(build-reporter-rs)'],
  ['imagePullSecret', '이미지 Secret', '이미지 저장소 인증이 필요할 때 — 위 네임스페이스에 있는 Secret 이름'],
  ['reportUrl', '보고 주소', '설치 Job 이 PEP 백엔드로 접속하는 주소. 비우면 지금 접속한 주소를 씁니다'],
  ['cpuRequest', 'CPU 요청', '예: 1'], ['memoryRequest', '메모리 요청', '예: 2Gi'], ['memoryLimit', '메모리 한도', '예: 4Gi. 모자라면 동시 작업 수를 줄여 실행합니다'],
  ['nodeSelector', '노드 선택', '키=값, 쉼표로 여러 개. 특정 노드에서만 Job 을 돌릴 때'],
];

function RunnerDialog({ value, taken, onSave, onClose }: { value: BuildRunner; taken: string[]; onSave: (r: BuildRunner) => void; onClose: () => void }) {
  const { data: clusters = [] } = useClusters();
  const [d, setD] = useState(value);
  return (
    <FormDialog wide title="실행 클러스터" ok="확인" busy={false} disabled={taken.includes(d.clusterId) || !d.namespace || !d.image} onSubmit={() => onSave(d)} onClose={onClose}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="클러스터" hint="이 클러스터 자신은 PEP 로 구축 작업을 할 수 없습니다">
          <select className={INPUT} value={d.clusterId} onChange={(e) => setD({ ...d, clusterId: e.target.value })}>
            <option value="" disabled={taken.includes('')}>{OWN}</option>{clusters.map((c) => <option key={c.id} value={c.id} disabled={taken.includes(c.id)}>{c.name}</option>)}</select>
        </Field>
        <Field label="동시에 돌릴 작업" hint="이 클러스터에서 한꺼번에 실행할 수 있는 설치 Job 수">
          <input className={INPUT} type="number" min={1} max={10} value={d.maxParallel} onChange={(e) => setD({ ...d, maxParallel: Math.min(10, Math.max(1, Number(e.target.value) || 1)) })} /></Field>
        {TEXTS.map(([k, label, hint]) => <Field key={k} label={label} hint={hint}><input className={INPUT} value={d[k]} spellCheck={false} onChange={(e) => setD({ ...d, [k]: e.target.value.trim() })} /></Field>)}
      </div>
      {taken.includes(d.clusterId) && <p className="text-sm text-status-critical">이미 추가한 클러스터입니다</p>}
    </FormDialog>
  );
}

export function RunnersCard({ runners, preferred, dirty, disabled, why, onChange }: {
  runners: BuildRunner[]; preferred: string; dirty: boolean; disabled: boolean; why?: string; onChange: (runners: BuildRunner[], preferred: string) => void;
}) {
  const [edit, setEdit] = useState<number | 'new' | null>(null);
  const [step, setStep] = useState('');
  const failToast = useRef('');
  const { data: clusters = [] } = useClusters();
  const live = useBuildRunners().data;
  const probe = useProbe();
  const toast = useToast();
  const name = (id: string) => (id ? clusters.find((c) => c.id === id)?.name ?? '지워진 클러스터' : OWN);
  const prepare = (id: string) => {
    setStep('');
    toast.dismiss(failToast.current);
    probe.mutate({ kind: 'prepare', runner: id, onStep: (p) => setStep(p.step ?? '') }, {
      onSuccess: (p) => {
        if (p.status === 'done') { toast.success(`${name(id)} 준비됨`, '구축할 때 고를 수 있습니다'); return; }
        failToast.current = toast.show({ variant: 'error', title: `${name(id)} 준비 확인 실패`, description: p.error ?? undefined, durationMs: 0, ...(p.error?.includes('권한') && { details: [`실행 클러스터에 적용 — ${APPLY}`] }) });
      },
      onError: (e) => toast.error('준비 확인 실패', formatApiError(e)),
    });
  };
  const save = (r: BuildRunner) => {
    const next = edit === 'new' ? [...runners, r] : runners.map((x, i) => (i === edit ? r : x));
    onChange(next, edit !== 'new' && runners[edit!].clusterId === preferred ? r.clusterId : preferred);
    setEdit(null);
  };
  return (
    <MacCard title="실행 클러스터" titleExtra={<span className="text-xs tabular-nums text-muted-foreground">{formatNumber(runners.length)}</span>} bodyPadding="p-0"
      actions={<button type="button" className={BTN_ICON} disabled={disabled} title={why ?? '실행 클러스터 추가'} aria-label="실행 클러스터 추가" onClick={() => setEdit('new')}><Plus className="h-4 w-4" aria-hidden /></button>}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead><tr><th scope="col" className={SHEET_TH} title="Kubespray 이미지를 띄워 설치를 실행하는 클러스터">클러스터</th><th scope="col" className={SHEET_TH}>네임스페이스</th><th scope="col" className={cn(SHEET_TH, 'text-right')} title="지금 실행 중 / 한꺼번에 돌릴 수 있는 수">작업</th>
            <th scope="col" className={SHEET_TH} title="Job 을 만들 권한, 이미지 받기, PEP 로 보고를 확인합니다">준비</th><th scope="col" className={cn(SHEET_TH, 'text-center')} title="구축할 때 먼저 골라 두는 클러스터">우선 선택</th><th scope="col" className={SHEET_TH}><span className="sr-only">동작</span></th></tr></thead>
          <tbody>{runners.map((r, i) => {
            const busy = probe.isPending && probe.variables?.runner === r.clusterId;
            return (
              <tr key={r.clusterId}>
                <td className={cn(SHEET_TD, 'font-semibold')} title={r.image}>{name(r.clusterId)}</td><td className={SHEET_TD}>{r.namespace}</td>
                <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{formatNumber(live?.find((x) => x.clusterId === r.clusterId)?.busy ?? 0)} / {formatNumber(r.maxParallel)}</td>
                <td className={SHEET_TD}>{busy ? <span className="text-muted-foreground">{step || '권한'} 확인 중</span> : !r.ready ? <span className="text-muted-foreground">확인 전</span>
                  : r.ready.ok ? <span title={formatRelativeTime(r.ready.at)}>완료</span> : <span className="block max-w-64 truncate text-status-critical" title={r.ready.error ?? undefined}>{r.ready.error}</span>}</td>
                <td className={cn(SHEET_TD, 'text-center')}><input type="radio" name="preferred-runner" className="accent-primary" aria-label={`${name(r.clusterId)} 우선 선택`} checked={r.clusterId === preferred} onChange={() => onChange(runners, r.clusterId)} /></td>
                <td className={cn(SHEET_TD, 'whitespace-nowrap text-right')}>
                  <button type="button" className={cn(BTN, 'h-7')} disabled={disabled || dirty || probe.isPending} aria-busy={busy} title={why ?? (dirty ? '저장한 뒤 확인' : '이 클러스터에서 작은 Job 을 띄워 봅니다')} onClick={() => prepare(r.clusterId)}><BusyLabel busy={busy}>준비 확인</BusyLabel></button>
                  <button type="button" className={cn(BTN_ICON, 'ml-2 h-7 w-7')} title="고치기" aria-label={`${name(r.clusterId)} 고치기`} onClick={() => setEdit(i)}><Pencil className="h-3.5 w-3.5" aria-hidden /></button>
                  <button type="button" className={cn(BTN_ICON, 'ml-2 h-7 w-7')} disabled={r.clusterId === preferred} title={r.clusterId === preferred ? '우선 선택은 뺄 수 없습니다' : '빼기'} aria-label={`${name(r.clusterId)} 빼기`} onClick={() => onChange(runners.filter((_, n) => n !== i), preferred)}><Trash2 className="h-3.5 w-3.5" aria-hidden /></button></td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
      {edit !== null && <RunnerDialog value={edit === 'new' ? { ...runners[0], clusterId: clusters.find((c) => !runners.some((r) => r.clusterId === c.id))?.id ?? '', nodeSelector: '', ready: null } : runners[edit]}
        taken={runners.filter((_, i) => i !== edit).map((r) => r.clusterId)} onSave={save} onClose={() => setEdit(null)} />}
    </MacCard>
  );
}
