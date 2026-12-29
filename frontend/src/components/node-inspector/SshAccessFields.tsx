// 노드 인스펙터 SSH 접속 정보 — 켜면 이름 해석·시간·스왑·THP·디스크 등 SSH 검사를 노드당 접속 1번으로 묶어 수집한다.
// 계정·비밀번호는 `useSshAccess` 가 자동 입력한다. 실행 기록·감사·로그에는 남지 않는다.
import { useId } from 'react';
import { InfoHint, SegTabs, SwitchToggle } from '@/components/common';
import type { SshAccess } from './sshAccess';
import { fieldClass } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { SSH_KEEP_NOTE } from '@/lib/sshSession';

const INPUT = cn(fieldClass, 'w-full h-8 px-3 text-sm');

export function SshAccessFields({ value, onChange, sshCheckCount }: {
  value: SshAccess;
  onChange: (v: SshAccess) => void;
  /** 고른 모드·그룹의 SSH 검사 수 — 0 이면 켜도 접속하지 않는다. */
  sshCheckCount: number;
}) {
  const id = useId();
  const set = (patch: Partial<SshAccess>) => onChange({ ...value, ...patch });
  return (
    <fieldset className="space-y-2">
      <legend className="sr-only">SSH 수집</legend>
      <div className="flex items-center gap-1">
        <SwitchToggle checked={value.enabled} onChange={(v) => set({ enabled: v })} label="SSH 수집" />
        <InfoHint text="노드마다 SSH 로 한 번 접속해 이름 해석·시간 동기·스왑·THP·nofile·디스크·필수 명령 검사를 조회 명령 묶음으로 수집한다. 쓰기·변경 명령은 실행하지 않는다. 끄면 SSH 검사는 '해당 없음'." />
      </div>
      {value.enabled ? (
        <div className="space-y-2">
          <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] gap-2">
            <div>
              <label htmlFor={`${id}-user`} className="mb-1 block text-xs text-foreground font-semibold">계정</label>
              <input id={`${id}-user`} value={value.username} onChange={(e) => set({ username: e.target.value })}
                autoComplete="off" spellCheck={false} className={`${INPUT} font-mono`} />
            </div>
            <div>
              <label htmlFor={`${id}-port`} className="mb-1 block text-xs text-foreground font-semibold">포트</label>
              <input id={`${id}-port`} type="number" min={1} max={65535} value={value.port}
                onChange={(e) => set({ port: Number(e.target.value) || 22 })} className={`${INPUT} font-mono`} />
            </div>
          </div>
          <SegTabs label="SSH 인증 방식" value={value.auth} onChange={(v) => set({ auth: v })}
            options={[['password', '비밀번호'], ['key', '개인 키']] as const} />
          {value.auth === 'password' ? (
            <div>
              <label htmlFor={`${id}-pw`} className="mb-1 block text-xs text-foreground font-semibold">비밀번호</label>
              <input id={`${id}-pw`} type="password" value={value.password} onChange={(e) => set({ password: e.target.value })}
                autoComplete="new-password" title={SSH_KEEP_NOTE} className={INPUT} />
            </div>
          ) : (
            <div>
              <label htmlFor={`${id}-key`} className="mb-1 block text-xs text-foreground font-semibold">개인 키 (PEM)</label>
              <textarea id={`${id}-key`} value={value.privateKey} onChange={(e) => set({ privateKey: e.target.value })}
                rows={3} spellCheck={false} placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
                className={cn(INPUT, 'h-auto py-2', 'font-mono text-xs resize-none')} />
            </div>
          )}
          <div className="flex items-center gap-1">
            <SwitchToggle checked={value.useSudo} onChange={(v) => set({ useSudo: v })} label="sudo 로 실행" />
            <InfoHint text="root 가 아닌 계정이면 sudo -n 으로 실행한다. 비밀번호를 요구하면 비밀번호 인증일 때만 그 비밀번호로 한 번 더 시도한다." />
          </div>
          <p className="text-xs text-muted-foreground">
            {sshCheckCount > 0 ? `SSH 검사 ${sshCheckCount}개` : '고른 모드·그룹에 SSH 검사 없음 — 접속하지 않음'}
          </p>
        </div>
      ) : null}
    </fieldset>
  );
}
