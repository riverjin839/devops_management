// K8S 구축 ▸ 설정 — GitLab 연결, 저장소, 구성 경로, 점검·승인 기준, 설치 Job 이 도는 환경, Kubespray 버전 표.
import { useState, type ReactNode } from 'react';
import { PlugZap, Plus, Save, Trash2 } from 'lucide-react';
import { SwitchToggle, useToast } from '@/components/common';
import { BusyLabel } from '@/components/ui/button';
import { fieldClass } from '@/components/ui/input';
import { MacCard } from '@/components/ui/MacCard';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';
import { BTN, BTN_ICON, BTN_PRIMARY } from '@/components/manager/shared';
import { useFindReleases, useSaveBuildSettings, useTestBuildSettings } from '@/hooks/useClusterBuild';
import { cn, formatApiError } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import type { BuildSettings, BuildSettingsInput } from '@/types';
import { RepoCard } from './RepoCard';
import { RunnersCard } from './RunnersCard';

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
  delete input.nexusPasswordSaved;
  // 준비 결과는 저장하는 값이 아니다 — 남기면 확인할 때마다 「바뀜」이 된다
  input.runners = s.runners.map((r) => ({ ...r, ready: null }));
  return input as BuildSettingsInput;
}

export function SettingsTab({ settings }: { settings: BuildSettings }) {
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const [d, setD] = useState(() => toInput(settings));
  const [token, setToken] = useState('');
  const [password, setPassword] = useState('');
  const releases = useFindReleases();
  const saveM = useSaveBuildSettings();
  const testM = useTestBuildSettings();
  const toast = useToast();
  const set = (patch: Partial<BuildSettingsInput>) => setD((p) => ({ ...p, ...patch }));
  const dirty = !!token || !!password || JSON.stringify(d) !== JSON.stringify(toInput(settings));
  const why = isAdmin ? undefined : ADMIN_HINT;
  const save = async () => {
    try {
      const saved = await saveM.mutateAsync({ ...d, token: token || null, nexusPassword: password || null });
      setD(toInput(saved));
      setToken('');
      setPassword('');
      toast.success('구축 설정 저장');
      return true;
    } catch (e) { toast.error('설정 저장 실패', formatApiError(e)); return false; }
  };
  const findReleases = () => releases.mutate(undefined, {
    onSuccess: ({ items, error }) => {
      if (error) { toast.error('새 릴리스 확인 실패', error); return; }
      const added = items.filter((n) => !d.versions.some((v) => v.kubespray === n.kubespray));
      if (!added.length) { toast.success('새 릴리스 없음'); return; }
      set({ versions: [...added, ...d.versions] });
      toast.success(`${added.map((v) => v.kubespray).join(', ')} 추가`, '저장하세요');
    },
    onError: (e) => toast.error('새 릴리스 확인 실패', formatApiError(e)),
  });
  const test = () => testM.mutate(undefined, {
    onSuccess: (r) => toast.success('GitLab 연결됨', r.project), onError: (e) => toast.error('GitLab 확인 실패', formatApiError(e)),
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
            <button type="button" className={BTN} onClick={test} disabled={!isAdmin || dirty || testM.isPending} title={why ?? (dirty ? '저장한 뒤 확인' : 'GitLab 에 접속해 봅니다')} aria-busy={testM.isPending}>
              <BusyLabel busy={testM.isPending}><PlugZap className="h-4 w-4" aria-hidden />연결 확인</BusyLabel></button>
            <button type="button" className={BTN_PRIMARY} onClick={() => void save()} disabled={!isAdmin || !dirty || saveM.isPending} title={why} aria-busy={saveM.isPending}><BusyLabel busy={saveM.isPending}><Save className="h-4 w-4" aria-hidden />저장</BusyLabel></button>
          </>
        )}>
          {text('url', '주소', '사내 GitLab 주소 — https://gitlab.example.com')}
          {text('group', '그룹', '그룹 경로나 ID. 넣으면 클러스터마다 이 그룹(하위 그룹 포함)의 프로젝트를 고를 수 있습니다')}
          {text('project', '프로젝트', '그룹/프로젝트 경로나 프로젝트 ID. 따로 고르지 않은 클러스터가 씁니다. 그룹을 넣었으면 비워도 됩니다. Kubespray 원본은 올리지 않습니다')}
          <Line label="토큰" hint="프로젝트 또는 그룹 액세스 토큰 — api 범위, Maintainer 역할. 암호화해 저장하고 다시 보여 주지 않습니다. 주소를 바꾸면 다시 넣어야 합니다">
            <input className={INPUT} type="password" value={token} autoComplete="new-password" aria-label="토큰" onChange={(e) => setToken(e.target.value)} placeholder={settings.tokenSaved ? `저장됨${settings.tokenExpiresAt ? ` · ${settings.tokenExpiresAt} 만료` : ''}` : ''} /></Line>
          <Line label="인증서" hint="GitLab 서버 인증서를 검증합니다. 사내 CA 는 아래에 넣습니다">
            <SwitchToggle checked={d.verifyTls} onChange={(v) => set({ verifyTls: v })} label="검증" disabled={!isAdmin} hint={why} /></Line>
          <Line label="CA 인증서" hint="PEM 전체. 설치 Job 이 PEP 로 보고할 때와 Nexus 접속에도 씁니다">
            <textarea className={cn(INPUT, 'h-16 py-1 font-mono text-xs')} value={d.caCert} spellCheck={false} aria-label="CA 인증서" placeholder="-----BEGIN CERTIFICATE-----" onChange={(e) => set({ caCert: e.target.value })} /></Line>
        </MacCard>
        <RepoCard value={d} set={set} password={password} setPassword={setPassword} passwordSaved={settings.nexusPasswordSaved} dirty={dirty} disabled={!isAdmin} why={why} onSave={save} />
        <RunnersCard onSave={save} runners={d.runners} preferred={d.defaultRunner} dirty={dirty} disabled={!isAdmin} why={why} onChange={(runners, defaultRunner) => set({ runners, defaultRunner })} />
        <MacCard title="실행" bodyPadding="p-0">
          {number('timeoutMin', '제한 시간(분)', '이 시간이 지나면 Job 을 끝냅니다', 30, 1440)}
          {number('forks', '동시 작업', '한꺼번에 작업할 서버 수. 0 이면 노드 수로 정합니다 — 50대부터 20, 200대부터 50', 0, 200)}
        </MacCard>
        <MacCard title="추천" bodyPadding="p-0">
          {number('cpMinCpu', '컨트롤 플레인 CPU', '코어가 이보다 적은 서버는 컨트롤 플레인으로 추천하지 않습니다', 2, 512)}
          {number('cpMinMemoryGb', '컨트롤 플레인 메모리(GB)', '메모리가 이보다 작은 서버는 컨트롤 플레인으로 추천하지 않습니다', 2, 4096)}
          {text('podsPool', '파드 대역 후보', '여기에서 등록된 클러스터와 겹치지 않는 대역을 고릅니다. 쉼표로 여러 개')}
          {number('podSparePct', '파드 대역 여유(%)', '지금 노드 수보다 이만큼 더 담을 수 있는 대역을 추천합니다', 0, 300)}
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
        <MacCard title="버전" bodyPadding="p-0" actions={(
          <>
            <button type="button" className={BTN} disabled={!isAdmin || releases.isPending} title={why ?? '저장소에서 새 Kubespray 릴리스와 K8S 범위를 읽습니다'} aria-busy={releases.isPending} onClick={findReleases}><BusyLabel busy={releases.isPending}>새 릴리스</BusyLabel></button>
            <button type="button" className={BTN_ICON} title={why ?? '버전 추가'} aria-label="버전 추가" onClick={() => set({ versions: [{ kubespray: '', k8sMin: '', k8sMax: '' }, ...d.versions] })}><Plus className="h-4 w-4" aria-hidden /></button>
          </>
        )}>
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
