// 노드 인스펙터 SSH 접속 정보 — 화면 상태·요청 본문 변환(컴포넌트 파일과 분리: react-refresh 규칙).

export interface SshAccess {
  enabled: boolean;
  username: string;
  port: number;
  auth: 'password' | 'key';
  password: string;
  privateKey: string;
  useSudo: boolean;
}

export const EMPTY_SSH_ACCESS: SshAccess = {
  enabled: false, username: 'root', port: 22, auth: 'password', password: '', privateKey: '', useSudo: true,
};

/** 실행 요청 본문의 `ssh` — 꺼져 있으면 null. */
export function sshRequest(a: SshAccess) {
  if (!a.enabled) return null;
  return {
    username: a.username.trim(), port: a.port, useSudo: a.useSudo,
    password: a.auth === 'password' ? a.password : null,
    privateKey: a.auth === 'key' ? a.privateKey : null,
  };
}

/** 실행할 수 있는 상태인가(켜져 있으면 계정·비밀번호|키가 있어야 한다). */
export function sshReady(a: SshAccess): boolean {
  if (!a.enabled) return true;
  return !!a.username.trim() && (a.auth === 'password' ? !!a.password : !!a.privateKey.trim());
}
