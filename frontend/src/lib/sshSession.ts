/** 세션에 보관된 SSH 계정(D-304) — 서버 `services/ssh_session.py` 와 짝. */

/** 비밀번호 대신 보내는 표식. 실제 비밀번호는 브라우저로 돌아오지 않고 서버가 접속 직전에 푼다. */
export const SESSION_SSH_PASSWORD = '__pep_session_ssh__';

/** SSH 비밀번호 입력 옆 안내 문구. */
export const SSH_KEEP_NOTE = '접속에 성공한 비밀번호는 로그아웃할 때까지 암호화해 보관합니다. 개인키는 저장하지 않습니다.';

/** 자동 입력된 칸(점으로 보이는 표식)을 고친 값에서 사용자가 새로 넣은 글자만 남긴다. */
export function typedOverSession(value: string): string {
  const s = SESSION_SSH_PASSWORD;
  let head = 0;
  while (head < value.length && head < s.length && value[head] === s[head]) head += 1;
  let tail = 0;
  while (tail < value.length - head && tail < s.length - head && value[value.length - 1 - tail] === s[s.length - 1 - tail]) tail += 1;
  return value.slice(head, value.length - tail);
}
