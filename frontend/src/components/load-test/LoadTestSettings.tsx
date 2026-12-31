// K8S 구축 ▸ 설정 ▸ 부하 테스트 — 도구 이미지, etcd 인증서 위치, 강도별 값.
import { useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import { ErrorState, LoadingState, useToast } from '@/components/common';
import { Field, INPUT } from '@/components/cluster-build/Field';
import { BTN_ICON, BTN_PRIMARY } from '@/components/manager/shared';
import { BusyLabel } from '@/components/ui/button';
import { MacCard } from '@/components/ui/MacCard';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';
import { useBenchSettings, useSaveBenchSettings } from '@/hooks/useLoadTest';
import { cn, formatApiError } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import type { BenchSettings } from '@/types';
import { LEVELS, LEVEL_NAME } from './benchMeta';

type TextKey = { [K in keyof BenchSettings]: BenchSettings[K] extends string ? K : never }[keyof BenchSettings];
const COMMON: [TextKey, string, string][] = [
  ['namespace', '네임스페이스', '테스트 대상 클러스터에 만드는 테스트 전용 네임스페이스'], ['imagePullSecret', '이미지 Secret', '사내 저장소 인증이 필요하면 테스트 네임스페이스의 Secret 이름'],
  ['fioImage', 'fio 이미지', '폐쇄망이면 사내 저장소 주소'], ['iperfImage', 'iperf3 이미지', '폐쇄망이면 사내 저장소 주소'], ['etcdImage', 'etcdctl 이미지', '{etcd} 는 아래 도구 버전 표에서 클러스터 버전에 맞는 값으로 바뀝니다'],
  ['kubestrImage', 'kubestr 이미지', '폐쇄망이면 사내 저장소 주소. kubestr 가 띄우는 파드도 이 이미지를 씁니다'], ['burnerImage', 'kube-burner 이미지', '폐쇄망이면 사내 저장소 주소'],
  ['loadPodImage', '부하 파드 이미지', '「클러스터 부하」가 띄우는 파드. {pause} 는 클러스터 버전에 맞는 값으로 바뀝니다. 노드에 이미 있는 이미지면 pull 시간이 섞이지 않습니다'],
  ['etcdDiskDir', 'etcd 디스크 위치', '노드에서 etcd 데이터와 같은 디스크에 있는 디렉터리. 없으면 만듭니다'], ['etcdEndpoint', 'etcd 주소', '컨트롤 플레인 노드에서 본 주소'],
];
const CERTS = {
  kubespray: [['kubesprayCertDir', '인증서 디렉터리'], ['kubesprayCacert', 'CA'], ['kubesprayCert', '인증서'], ['kubesprayKey', '키']],
  kubeadm: [['kubeadmCertDir', '인증서 디렉터리'], ['kubeadmCacert', 'CA'], ['kubeadmCert', '인증서'], ['kubeadmKey', '키']],
} as const;

function Form({ settings }: { settings: BenchSettings }) {
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const save = useSaveBenchSettings();
  const toast = useToast();
  const [d, setD] = useState(settings);
  const dirty = JSON.stringify(d) !== JSON.stringify(settings);
  const text = (key: TextKey, label: string, hint?: string) => <Field key={key} label={label} hint={hint}><input className={INPUT} value={d[key]} spellCheck={false} onChange={(e) => setD({ ...d, [key]: e.target.value })} /></Field>;
  const number = (key: 'stepTimeoutMin' | 'startTimeoutMin' | 'loadMaxPercent', label: string, hint: string) => (
    <Field label={label} hint={hint}><input className={INPUT} type="number" min={1} value={d[key]} onChange={(e) => setD({ ...d, [key]: Number(e.target.value) })} /></Field>
  );
  const rows = [...new Map(d.levels.map((v) => [`${v.kind}/${v.key}`, v])).values()];
  return (
    <fieldset disabled={!isAdmin} className="min-w-0" aria-label="부하 테스트 설정">
      <MacCard title="부하 테스트" actions={(
        <button type="button" className={BTN_PRIMARY} disabled={!isAdmin || !dirty || save.isPending} title={isAdmin ? undefined : '관리자만 바꿀 수 있습니다'} aria-busy={save.isPending}
          onClick={() => save.mutate(d, { onSuccess: () => toast.success('부하 테스트 설정 저장'), onError: (e) => toast.error('설정 저장 실패', formatApiError(e)) })}>
          <BusyLabel busy={save.isPending}><Save className="h-4 w-4" aria-hidden />저장</BusyLabel></button>
      )}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {COMMON.map(([k, l, h]) => text(k, l, h))}
          {number('loadMaxPercent', '파드 자리 한도(%)', '클러스터에 남은 파드 자리의 이만큼까지만 부하 파드를 띄웁니다')}
          {number('startTimeoutMin', '파드 대기(분)', '테스트 파드가 이 시간 안에 뜨지 않으면 실패로 끝냅니다')}
          {number('stepTimeoutMin', '단계 제한(분)', '단계 하나가 이 시간을 넘으면 실패로 끝냅니다')}
          <Field label="etcd 구성" hint="auto: kube-system 에 etcd 파드가 있으면 kubeadm, 없으면 Kubespray 로 봅니다">
            <select className={INPUT} value={d.etcdLayout} onChange={(e) => setD({ ...d, etcdLayout: e.target.value })}>{['auto', 'kubespray', 'kubeadm'].map((x) => <option key={x}>{x}</option>)}</select>
          </Field>
        </div>
        {(['kubespray', 'kubeadm'] as const).filter((l) => d.etcdLayout === 'auto' || d.etcdLayout === l).map((l) => (
          <div key={l} className="mt-4"><h3 className="mb-2 text-sm font-semibold" title="{node} 는 노드 이름으로 바뀝니다">etcd 인증서 · {l}</h3>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{CERTS[l].map(([k, label]) => text(k, label))}</div></div>
        ))}
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[480px] text-sm">
            <thead><tr>
              <th scope="col" className={SHEET_TH} title="클러스터 버전이 이 값 이상이면 이 줄의 도구를 씁니다. 가장 높은 줄이 먼저입니다">K8S</th><th scope="col" className={SHEET_TH}>etcd</th><th scope="col" className={SHEET_TH}>pause</th>
              <th scope="col" className={cn(SHEET_TH, 'text-right')}><button type="button" className={cn(BTN_ICON, 'h-7 w-7')} aria-label="도구 버전 추가" title="도구 버전 추가" onClick={() => setD({ ...d, toolVersions: [{ k8sMin: '', etcd: '', pause: '' }, ...d.toolVersions] })}><Plus className="h-4 w-4" aria-hidden /></button></th>
            </tr></thead>
            <tbody>{d.toolVersions.map((v, i) => (
              <tr key={i}>
                {([['k8sMin', 'K8S 버전'], ['etcd', 'etcd 버전'], ['pause', 'pause 버전']] as const).map(([k, label]) => (
                  <td key={k} className={SHEET_TD}><input className={cn(INPUT, 'max-w-32')} aria-label={`${label} ${i + 1}`} value={v[k]} spellCheck={false} onChange={(e) => setD({ ...d, toolVersions: d.toolVersions.map((x, n) => (n === i ? { ...x, [k]: e.target.value.trim() } : x)) })} /></td>
                ))}
                <td className={cn(SHEET_TD, 'text-right')}><button type="button" className={cn(BTN_ICON, 'h-7 w-7')} aria-label={`도구 버전 ${i + 1} 삭제`} title="삭제" onClick={() => setD({ ...d, toolVersions: d.toolVersions.filter((_, n) => n !== i) })}><Trash2 className="h-4 w-4" aria-hidden /></button></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead><tr><th scope="col" className={SHEET_TH}>테스트</th><th scope="col" className={SHEET_TH}>값</th>{LEVELS.map((l) => <th key={l} scope="col" className={cn(SHEET_TH, 'text-right')}>{LEVEL_NAME[l]}</th>)}</tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={`${r.kind}/${r.key}`}><td className={SHEET_TD}>{r.title}</td><td className={SHEET_TD}>{r.label}</td>
                {LEVELS.map((l) => {
                  const same = (v: typeof r) => v.kind === r.kind && v.key === r.key && v.level === l;
                  return <td key={l} className={cn(SHEET_TD, 'text-right')}><input className={cn(INPUT, 'max-w-24 text-right tabular-nums')} aria-label={`${r.title} ${r.label} ${LEVEL_NAME[l]}`} value={d.levels.find(same)?.value ?? ''} onChange={(e) => setD({ ...d, levels: d.levels.map((v) => (same(v) ? { ...v, value: e.target.value } : v)) })} /></td>;
                })}</tr>
            ))}</tbody>
          </table>
        </div>
      </MacCard>
    </fieldset>
  );
}

export function LoadTestSettings() {
  const q = useBenchSettings();
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  return q.data ? <Form key={JSON.stringify(q.data)} settings={q.data} /> : <LoadingState />;
}
