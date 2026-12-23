// 설정 ▸ 연동 ▸ GitLab — 인스펙터 점검 설정을 둘 저장소와 토큰. 저장은 관리자.
import { useState, type ReactNode } from 'react';
import { Loader2, Save, Wifi } from 'lucide-react';
import { InfoHint, LoadingState, ErrorState, SwitchToggle, useToast } from '@/components/common';
import { BTN, BTN_PRIMARY } from '@/components/manager/shared';
import { MacCard } from '@/components/ui/MacCard';
import { fieldClass } from '@/components/ui/input';
import { useGitlabConfig, useGitlabTest, useSaveGitlabConfig } from '@/hooks/useGitlab';
import { cn, formatApiError } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import type { GitlabConfig, GitlabTestResult } from '@/types';

const INPUT = cn(fieldClass, 'h-8 w-full px-3 text-sm disabled:opacity-50');

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-semibold" title={hint}>{label}</span>
      {children}
    </label>
  );
}

const testText = (r: GitlabTestResult) => [
  r.detail, r.version && `GitLab ${r.version}`, r.access && `권한 ${r.access}`, r.scopes?.length && `토큰 범위 ${r.scopes.join(', ')}`,
  r.expiresAt && `토큰 만료 ${r.expiresAt}`, r.readOnly && '비교만 가능(MR 만들기 불가)',
].filter(Boolean).join(' · ');

function GitlabForm({ config }: { config: GitlabConfig }) {
  const toast = useToast();
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const saveM = useSaveGitlabConfig();
  const testM = useGitlabTest();
  const { hasToken, ...saved } = config;
  const [edits, setEdits] = useState<Partial<typeof saved>>({});
  const draft = { ...saved, ...edits };
  // undefined = 저장된 토큰 그대로, '' = 지우기.
  const [token, setToken] = useState<string>();
  const set = <K extends keyof typeof draft>(key: K, value: (typeof draft)[K]) => setEdits((d) => ({ ...d, [key]: value }));
  const dirty = token !== undefined || JSON.stringify(draft) !== JSON.stringify(saved);
  const text = (key: 'baseUrl' | 'project' | 'branchPattern' | 'workPrefix' | 'path', placeholder: string, mono = false) => (
    <input className={cn(INPUT, mono && 'font-mono')} value={draft[key]} placeholder={placeholder} disabled={!isAdmin} onChange={(e) => set(key, e.target.value)} />
  );
  const save = () => saveM.mutate({ ...draft, token }, {
    onSuccess: () => {
      setEdits({});
      setToken(undefined);
      testM.reset();
      toast.success('GitLab 설정 저장됨');
    },
    onError: (e) => toast.error('GitLab 설정을 저장하지 못함', formatApiError(e)),
  });
  const test = () => testM.mutate(undefined, {
    onSuccess: (r) => { if (!r.ok) toast.error('GitLab 연결 실패', r.detail); },
    onError: (e) => toast.error('GitLab 연결 실패', formatApiError(e)),
  });
  return (
    <MacCard title="GitLab 연동"
      titleExtra={<InfoHint label="GitLab 연동" text="K8S 인스펙터의 점검 항목·그룹·정기 실행을 클러스터마다 브랜치 하나와 비교합니다. PEP 에서 고친 것은 MR 로 올리고, 클러스터 브랜치에 직접 쓰지 않습니다." />}
      actions={<SwitchToggle checked={draft.enabled} onChange={(v) => set('enabled', v)} label="사용" disabled={!isAdmin} hint="관리자만 바꿀 수 있습니다" />}>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="주소">{text('baseUrl', 'https://gitlab.example.com')}</Field>
        <Field label="프로젝트" hint="그룹/프로젝트 경로 또는 숫자 ID">{text('project', 'group/project')}</Field>
        <Field label="토큰" hint="프로젝트 액세스 토큰 — MR 을 만들려면 api 범위와 Developer 이상 역할. 비교만 하면 read_api 로 충분. 암호화해 저장하고 다시 보여 주지 않는다. 주소를 바꾸면 다시 입력">
          <span className="flex gap-2">
            <input className={INPUT} type="password" autoComplete="new-password" value={token ?? ''} disabled={!isAdmin}
              placeholder={token === '' ? '저장하면 삭제' : hasToken ? '저장됨' : ''} onChange={(e) => setToken(e.target.value || undefined)} />
            {hasToken && isAdmin && <button type="button" className={cn(BTN, 'shrink-0')} onClick={() => setToken('')}>삭제</button>}
          </span>
        </Field>
        <Field label="클러스터 브랜치" hint="{cluster} 자리에 클러스터 이름이 들어간다">{text('branchPattern', 'cluster/{cluster}', true)}</Field>
        <Field label="작업 브랜치" hint="MR 을 올릴 때 만드는 브랜치의 머리말 — 머리말/클러스터/시각. 병합하면 지워진다">{text('workPrefix', 'pep', true)}</Field>
        <Field label="폴더" hint="저장소 안에서 파일을 둘 위치. 비우면 맨 위">{text('path', 'inspector', true)}</Field>
        <Field label="사내 인증서(CA)" hint="사설 인증서로 HTTPS 를 쓰면 CA 인증서(PEM)를 붙여 넣는다. 비우면 시스템 신뢰 저장소">
          <textarea className={cn(fieldClass, 'block w-full px-3 py-1.5 font-mono text-xs disabled:opacity-50')} rows={2} value={draft.caCertPem}
            placeholder="-----BEGIN CERTIFICATE-----" disabled={!isAdmin} onChange={(e) => set('caCertPem', e.target.value)} />
        </Field>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-3">
        <SwitchToggle checked={draft.verifyTls} onChange={(v) => set('verifyTls', v)} label="인증서 확인" disabled={!isAdmin} hint="관리자만 바꿀 수 있습니다" />
        {testM.data && !dirty && <span className={cn('text-sm', !testM.data.ok && 'text-status-critical')} role="status">{testText(testM.data)}</span>}
        <button type="button" className={cn(BTN, 'ml-auto')} onClick={test} disabled={!isAdmin || dirty || !hasToken || testM.isPending}
          title={dirty ? '저장한 뒤 확인할 수 있습니다' : undefined}>
          {testM.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Wifi className="h-4 w-4" aria-hidden />}연결 확인
        </button>
        <button type="button" className={BTN_PRIMARY} onClick={save} disabled={!isAdmin || !dirty || saveM.isPending}>
          {saveM.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Save className="h-4 w-4" aria-hidden />}저장
        </button>
      </div>
    </MacCard>
  );
}

export function GitlabIntegrationPanel() {
  const { data, error, refetch } = useGitlabConfig();
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  return data ? <GitlabForm config={data} /> : <LoadingState />;
}
