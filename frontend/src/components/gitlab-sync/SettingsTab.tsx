// GitLab ▸ 설정 — 연결(주소·프로젝트·토큰·인증서)과 동기화(브랜치 이름·대상·승인·주기). 토큰은 저장 여부와 만료일만 보인다.
import { useState, type ReactNode } from 'react';
import { PlugZap, Save } from 'lucide-react';
import { BusyLabel } from '@/components/ui/button';
import type { GitlabSettings, GitlabSettingsInput } from '@/types';
import { useAuthStore } from '@/stores/authStore';
import { useSaveGitlabSettings, useTestGitlab } from '@/hooks/useGitlabSync';
import { cn, formatApiError } from '@/lib/utils';
import { SwitchToggle, useToast } from '@/components/common';
import { MacCard } from '@/components/ui/MacCard';
import { fieldClass } from '@/components/ui/input';
import { BTN, BTN_PRIMARY } from '@/components/manager/shared';
import { ADMIN_HINT } from './gitlabMeta';

const INPUT = cn(fieldClass, 'h-8 w-full max-w-md px-2 text-sm');

function Line({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[9rem_minmax(0,1fr)] items-center gap-3 border-b border-border px-4 py-2 last:border-b-0">
      <span className="text-sm font-semibold" title={hint}>{label}</span><div>{children}</div>
    </div>
  );
}

const toInput = ({ url, project, verifyTls, caCert, branch, workBranch, targets, approvals, intervalMin, autoImport }: GitlabSettings): GitlabSettingsInput =>
  ({ url, project, verifyTls, caCert, branch, workBranch, targets, approvals, intervalMin, autoImport });

export function SettingsTab({ settings }: { settings: GitlabSettings }) {
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const [d, setD] = useState(() => toInput(settings));
  const [token, setToken] = useState('');
  const saveM = useSaveGitlabSettings();
  const testM = useTestGitlab();
  const toast = useToast();
  const set = (patch: Partial<GitlabSettingsInput>) => setD((p) => ({ ...p, ...patch }));
  const dirty = !!token || JSON.stringify(d) !== JSON.stringify(toInput(settings));
  const why = isAdmin ? undefined : ADMIN_HINT;
  const save = () => saveM.mutate({ ...d, token: token || null }, {
    onSuccess: () => { toast.success('GitLab 설정 저장'); setToken(''); }, onError: (e) => toast.error('설정 저장 실패', formatApiError(e)),
  });
  const test = () => testM.mutate(undefined, {
    onSuccess: (r) => (r.ok ? toast.success('연결됨', r.detail) : toast.error('연결 확인 실패', r.detail)), onError: (e) => toast.error('연결 확인 실패', formatApiError(e)),
  });
  const text = (key: 'url' | 'project' | 'branch' | 'workBranch', label: string, mono = false) => (
    <input className={cn(INPUT, mono && 'font-mono text-xs')} value={d[key]} aria-label={label} spellCheck={false} onChange={(e) => set({ [key]: e.target.value })} />
  );
  const number = (key: 'approvals' | 'intervalMin', label: string, min: number, max: number) => (
    <input className={cn(INPUT, 'max-w-24')} type="number" min={min} max={max} value={d[key]} aria-label={label} onChange={(e) => set({ [key]: Math.min(max, Math.max(min, Number(e.target.value) || min)) })} />
  );
  return (
    <fieldset disabled={!isAdmin} className="grid min-w-0 gap-3 lg:grid-cols-2 lg:items-start" aria-label="GitLab 설정">
      <MacCard title="연결" bodyPadding="p-0" actions={(
        <>
          <button type="button" className={BTN} onClick={test} disabled={!isAdmin || !settings.configured || dirty || testM.isPending} title={why ?? (dirty ? '저장한 뒤 확인' : '저장된 설정으로 GitLab 에 접속')} aria-busy={testM.isPending}>
            <BusyLabel busy={testM.isPending}><PlugZap className="h-4 w-4" aria-hidden />연결 확인</BusyLabel></button>
          <button type="button" className={BTN_PRIMARY} onClick={save} disabled={!isAdmin || !dirty || saveM.isPending} title={why} aria-busy={saveM.isPending}><BusyLabel busy={saveM.isPending}><Save className="h-4 w-4" aria-hidden />저장</BusyLabel></button>
        </>
      )}>
        <Line label="주소" hint="사내 GitLab 주소 — https://gitlab.example.com">{text('url', '주소')}</Line>
        <Line label="프로젝트" hint="그룹/프로젝트 경로. 빈 프로젝트 하나를 PEP 전용으로 쓰는 것을 권합니다">{text('project', '프로젝트')}</Line>
        <Line label="토큰" hint="프로젝트 액세스 토큰 — api 범위, Maintainer 역할. 암호화해 저장하고 다시 보여 주지 않습니다. 주소를 바꾸거나 인증서 검증을 끄면 다시 넣어야 합니다">
          <input className={INPUT} type="password" value={token} autoComplete="new-password" aria-label="토큰" onChange={(e) => setToken(e.target.value)}
            placeholder={settings.tokenSaved ? `저장됨${settings.tokenExpiresAt ? ` · ${settings.tokenExpiresAt} 만료` : ''}` : ''} />
        </Line>
        <Line label="인증서" hint="GitLab 서버 인증서를 검증합니다. 사내 CA 를 쓰면 아래에 CA 인증서를 넣습니다">
          <SwitchToggle checked={d.verifyTls} onChange={(v) => set({ verifyTls: v })} label="검증" disabled={!isAdmin} hint={why} /></Line>
        <Line label="CA 인증서" hint="PEM 전체. 비우면 시스템 CA 를 씁니다">
          <textarea className={cn(INPUT, 'h-16 py-1 font-mono text-xs')} value={d.caCert} spellCheck={false} aria-label="CA 인증서" placeholder="-----BEGIN CERTIFICATE-----" onChange={(e) => set({ caCert: e.target.value })} /></Line>
      </MacCard>
      <MacCard title="동기화" bodyPadding="p-0">
        <Line label="클러스터 브랜치" hint="클러스터마다 하나. 보호 브랜치로 만들어 MR 로만 바뀝니다. 이미 만든 브랜치 이름은 바뀌지 않습니다">{text('branch', '클러스터 브랜치', true)}</Line>
        <Line label="작업 브랜치" hint="MR 을 만들 때 쓰는 임시 브랜치 — 병합되면 지워집니다">{text('workBranch', '작업 브랜치', true)}</Line>
        <Line label="대상" hint="동기화할 정의. 정기 실행은 주기만 나가고 SSH 접속 정보는 나가지 않습니다">
          <span className="flex flex-wrap gap-4">{settings.targetOptions.map((t) => (
            <label key={t.value} className="inline-flex items-center gap-1.5 text-sm"><input type="checkbox" className="accent-primary" checked={d.targets.includes(t.value)}
              onChange={(e) => set({ targets: settings.targetOptions.map((x) => x.value).filter((v) => (v === t.value ? e.target.checked : d.targets.includes(v))) })} />{t.label}</label>
          ))}</span></Line>
        <Line label="필요한 승인" hint="작성자·요청자를 뺀 승인 수. 모자라면 PEP 가 가져오지 않습니다">{number('approvals', '필요한 승인', 0, 10)}</Line>
        <Line label="확인 주기" hint="Git 쪽 변경을 확인하는 주기(분)">{number('intervalMin', '확인 주기(분)', 1, 1440)}</Line>
        <Line label="자동 가져오기" hint="승인·병합된 변경을 누르지 않아도 적용합니다. 충돌과 Python 코드 변경은 남겨 둡니다">
          <SwitchToggle checked={d.autoImport} onChange={(v) => set({ autoImport: v })} label={d.autoImport ? '켬' : '끔'} disabled={!isAdmin} hint={why} /></Line>
      </MacCard>
    </fieldset>
  );
}
