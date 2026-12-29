// K8S 구축 ▸ 설정 — GitLab 연결, 구성 경로, 점검·승인 기준, 설치 Job 이 도는 환경, Kubespray 버전 표.
import { useState, type ReactNode } from 'react';
import { PlugZap, Plus, Save, Trash2 } from 'lucide-react';
import { SwitchToggle, useToast } from '@/components/common';
import { BusyLabel } from '@/components/ui/button';
import { fieldClass } from '@/components/ui/input';
import { MacCard } from '@/components/ui/MacCard';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';
import { BTN, BTN_ICON, BTN_PRIMARY } from '@/components/manager/shared';
import { useSaveBuildSettings, useTestBuildSettings } from '@/hooks/useClusterBuild';
import { useClusters } from '@/hooks/useCluster';
import { cn, formatApiError } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import type { BuildSettings, BuildSettingsInput } from '@/types';

const INPUT = cn(fieldClass, 'h-8 w-full max-w-md px-2 text-sm');
const ADMIN_HINT = '관리자만 바꿀 수 있습니다';

function Line({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[9rem_minmax(0,1fr)] items-center gap-3 border-b border-border px-4 py-2 last:border-b-0">
      <span className="text-sm font-semibold" title={hint}>{label}</span><div>{children}</div>
    </div>
  );
}

type TextKey = { [K in keyof BuildSettingsInput]: BuildSettingsInput[K] extends string ? K : never }[keyof BuildSettingsInput];
type NumberKey = { [K in keyof BuildSettingsInput]: BuildSettingsInput[K] extends number ? K : never }[keyof BuildSettingsInput];

function toInput(s: BuildSettings): BuildSettingsInput {
  const input: Partial<BuildSettings> = { ...s };
  delete input.tokenSaved;
  delete input.tokenExpiresAt;
  delete input.configured;
  return input as BuildSettingsInput;
}

export function SettingsTab({ settings }: { settings: BuildSettings }) {
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const { data: clusters = [] } = useClusters();
  const [d, setD] = useState(() => toInput(settings));
  const [token, setToken] = useState('');
  const saveM = useSaveBuildSettings();
  const testM = useTestBuildSettings();
  const toast = useToast();
  const set = (patch: Partial<BuildSettingsInput>) => setD((p) => ({ ...p, ...patch }));
  const dirty = !!token || JSON.stringify(d) !== JSON.stringify(toInput(settings));
  const why = isAdmin ? undefined : ADMIN_HINT;
  const save = () => saveM.mutate({ ...d, token: token || null }, {
    onSuccess: () => { toast.success('구축 설정 저장'); setToken(''); }, onError: (e) => toast.error('설정 저장 실패', formatApiError(e)),
  });
  const test = () => testM.mutate(undefined, {
    onSuccess: (r) => ([['GitLab', r.gitlab], ['설치 Job', r.runner]] as const).forEach(([n, x]) => (x.ok ? toast.success(`${n} 연결됨`, x.message) : toast.error(`${n} 확인 실패`, x.message))),
    onError: (e) => toast.error('연결 확인 실패', formatApiError(e)),
  });
  const text = (key: TextKey, label: string, hint: string) => (
    <Line label={label} hint={hint}><input className={INPUT} value={d[key]} aria-label={label} spellCheck={false} onChange={(e) => set({ [key]: e.target.value })} /></Line>
  );
  const number = (key: NumberKey, label: string, hint: string, min: number, max: number) => (
    <Line label={label} hint={hint}><input className={cn(INPUT, 'max-w-24')} type="number" min={min} max={max} value={d[key]} aria-label={label} onChange={(e) => set({ [key]: Math.min(max, Math.max(min, Number(e.target.value) || min)) })} /></Line>
  );
  const version = (i: number, patch: Partial<BuildSettingsInput['versions'][number]>) => set({ versions: d.versions.map((v, n) => (n === i ? { ...v, ...patch } : v)) });
  return (
    <fieldset disabled={!isAdmin} className="grid min-w-0 gap-3 lg:grid-cols-2 lg:items-start" aria-label="구축 설정">
      <div className="flex min-w-0 flex-col gap-3">
        <MacCard title="GitLab" bodyPadding="p-0" actions={(
          <>
            <button type="button" className={BTN} onClick={test} disabled={!isAdmin || dirty || testM.isPending} title={why ?? (dirty ? '저장한 뒤 확인' : 'GitLab 접속과 Job 을 만들 권한을 확인')} aria-busy={testM.isPending}>
              <BusyLabel busy={testM.isPending}><PlugZap className="h-4 w-4" aria-hidden />연결 확인</BusyLabel></button>
            <button type="button" className={BTN_PRIMARY} onClick={save} disabled={!isAdmin || !dirty || saveM.isPending} title={why} aria-busy={saveM.isPending}><BusyLabel busy={saveM.isPending}><Save className="h-4 w-4" aria-hidden />저장</BusyLabel></button>
          </>
        )}>
          {text('url', '주소', '사내 GitLab 주소 — https://gitlab.example.com')}
          {text('group', '그룹', '그룹 경로나 ID. 넣으면 클러스터마다 이 그룹(하위 그룹 포함)의 프로젝트를 고를 수 있습니다')}
          {text('project', '프로젝트', '그룹/프로젝트 경로나 프로젝트 ID. 따로 고르지 않은 클러스터가 씁니다. 그룹을 넣었으면 비워도 됩니다. Kubespray 원본은 올리지 않습니다')}
          <Line label="토큰" hint="프로젝트 또는 그룹 액세스 토큰 — api 범위, Maintainer 역할. 암호화해 저장하고 다시 보여 주지 않습니다. 주소를 바꾸면 다시 넣어야 합니다">
            <input className={INPUT} type="password" value={token} autoComplete="new-password" aria-label="토큰" onChange={(e) => setToken(e.target.value)} placeholder={settings.tokenSaved ? `저장됨${settings.tokenExpiresAt ? ` · ${settings.tokenExpiresAt} 만료` : ''}` : ''} /></Line>
          <Line label="인증서" hint="GitLab 서버 인증서를 검증합니다. 사내 CA 는 아래에 넣습니다">
            <SwitchToggle checked={d.verifyTls} onChange={(v) => set({ verifyTls: v })} label="검증" disabled={!isAdmin} hint={why} /></Line>
          <Line label="CA 인증서" hint="PEM 전체. 설치 Job 이 PEP 로 보고할 때도 씁니다">
            <textarea className={cn(INPUT, 'h-16 py-1 font-mono text-xs')} value={d.caCert} spellCheck={false} aria-label="CA 인증서" placeholder="-----BEGIN CERTIFICATE-----" onChange={(e) => set({ caCert: e.target.value })} /></Line>
        </MacCard>
        <MacCard title="실행" bodyPadding="p-0">
          <Line label="클러스터" hint="설치 Job 을 띄울 클러스터. 이 클러스터 자신은 PEP 로 구축 작업을 할 수 없습니다">
            <select className={INPUT} value={d.runnerClusterId} aria-label="클러스터" onChange={(e) => set({ runnerClusterId: e.target.value })}>
              <option value="">PEP 가 있는 클러스터</option>{clusters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Line>
          {text('namespace', '네임스페이스', '설치 Job 만 도는 네임스페이스')}
          {text('image', 'Kubespray 이미지', '{version} 은 클러스터마다 고정한 버전. 폐쇄망이면 사내 저장소 주소로 바꿉니다')}
          {text('reporterImage', '보고기 이미지', '진행과 로그를 PEP 로 보내는 작은 실행 파일(build-reporter-rs)')}
          {text('imagePullSecret', '이미지 Secret', '이미지 저장소 인증이 필요할 때 — 위 네임스페이스에 있는 Secret 이름')}
          {text('reportUrl', '보고 주소', '설치 Job 이 PEP 백엔드로 접속하는 주소. 비우면 지금 접속한 주소를 씁니다')}
          {text('cpuRequest', 'CPU 요청', '예: 1')}
          {text('memoryRequest', '메모리 요청', '예: 2Gi')}
          {text('memoryLimit', '메모리 한도', '예: 4Gi. 서버가 많으면 늘립니다')}
          {text('nodeSelector', '노드 선택', '키=값, 쉼표로 여러 개. 특정 노드에서만 Job 을 돌릴 때')}
          {number('timeoutMin', '제한 시간(분)', '이 시간이 지나면 Job 을 끝냅니다', 30, 1440)}
          {number('maxParallel', '동시 작업', '여러 클러스터를 한꺼번에 작업할 수 있는 수', 1, 10)}
        </MacCard>
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        <MacCard title="구성" bodyPadding="p-0">
          {text('branch', '브랜치', '클러스터마다 하나. {cluster} 는 클러스터 이름')}
          {text('workBranch', '작업 브랜치', 'MR 을 만들 때 쓰는 임시 브랜치. {cluster}·{time}')}
          {text('inventoryPath', '인벤토리', '새로 등록할 때의 기본 경로')}
          {text('extraVarsPath', 'extra vars', '새로 등록할 때의 기본 경로. 비우면 group_vars 만 씁니다')}
          {number('approvals', '필요한 승인', 'MR 을 만든 사람을 뺀 승인 수. 모자라면 점검에서 막힙니다', 0, 10)}
          {number('checkTtlMin', '점검 유효(분)', '점검한 지 이보다 오래되면 다시 점검해야 시작할 수 있습니다', 5, 10080)}
          {number('afterWaitMin', '사후 점검 대기(분)', '작업이 끝난 뒤 파드가 뜰 때까지 1분마다 다시 점검하는 시간. 0 이면 한 번만 점검합니다', 0, 120)}
          {number('logKeepDays', '로그 보관(일)', '단계별 상세 로그. 작업 이력은 지우지 않습니다', 30, 3650)}
        </MacCard>
        <MacCard title="버전" bodyPadding="p-0" actions={<button type="button" className={BTN_ICON} title={why ?? '버전 추가'} aria-label="버전 추가" onClick={() => set({ versions: [{ kubespray: '', k8sMin: '', k8sMax: '' }, ...d.versions] })}><Plus className="h-4 w-4" aria-hidden /></button>}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr><th scope="col" className={SHEET_TH}>Kubespray</th><th scope="col" className={SHEET_TH} title="이 버전이 설치할 수 있는 가장 낮은 K8S">K8S 최소</th><th scope="col" className={SHEET_TH}>K8S 최대</th><th scope="col" className={cn(SHEET_TH, 'w-12')}><span className="sr-only">지우기</span></th></tr></thead>
              <tbody>{d.versions.map((v, i) => (
                <tr key={i}>{(['kubespray', 'k8sMin', 'k8sMax'] as const).map((k) => <td key={k} className={SHEET_TD}><input className={cn(fieldClass, 'h-7 w-full px-2 text-sm')} aria-label={`${v.kubespray} ${k}`} value={v[k]} onChange={(e) => version(i, { [k]: e.target.value })} /></td>)}
                  <td className={SHEET_TD}><button type="button" className={cn(BTN_ICON, 'h-7 w-7')} title="지우기" aria-label={`${v.kubespray} 지우기`} onClick={() => set({ versions: d.versions.filter((_, n) => n !== i) })}><Trash2 className="h-3.5 w-3.5" aria-hidden /></button></td></tr>
              ))}</tbody>
            </table>
          </div>
        </MacCard>
      </div>
    </fieldset>
  );
}
