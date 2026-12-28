// SSH 접속 정보 — 점검과 시작 대화상자가 함께 쓴다. 비밀번호만 로그인 세션에 보관되고 개인키는 요청에만 실린다.
import { SegTabs } from '@/components/common';
import { SSH_AUTH_OPTIONS } from '@/components/common/sshAuthOptions';
import { fieldClass } from '@/components/ui/input';
import { SSH_KEEP_NOTE } from '@/lib/sshSession';
import { cn } from '@/lib/utils';
import { Field, INPUT } from './Field';
import type { useSshForm } from './useSshForm';

export function SshFields({ form }: { form: ReturnType<typeof useSshForm> }) {
  const { login, port, setPort, mode, setMode, key, setKey } = form;
  return (
    <>
      <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-3">
        <Field label="계정" hint="root 가 아니면 비밀번호 없는 sudo 가 필요합니다">
          <input className={INPUT} value={login.username} spellCheck={false} autoComplete="off" onChange={(e) => login.setUsername(e.target.value)} />
        </Field>
        <Field label="포트">
          <input className={INPUT} type="number" min={1} max={65535} value={port} onChange={(e) => setPort(Number(e.target.value) || 22)} />
        </Field>
      </div>
      <SegTabs label="인증" value={mode} onChange={setMode} options={SSH_AUTH_OPTIONS} fill />
      {mode === 'password' ? (
        <Field label="비밀번호" hint={SSH_KEEP_NOTE}>
          <input className={INPUT} type="password" autoComplete="off" value={login.password} onChange={(e) => login.setPassword(e.target.value)} />
        </Field>
      ) : (
        <Field label="개인키" hint="이 요청에만 쓰고 저장하지 않습니다">
          <textarea className={cn(fieldClass, 'h-24 w-full px-2 py-1 font-mono text-xs')} spellCheck={false} value={key} placeholder="-----BEGIN OPENSSH PRIVATE KEY-----" onChange={(e) => setKey(e.target.value)} />
        </Field>
      )}
    </>
  );
}
