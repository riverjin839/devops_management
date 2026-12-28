/** 세션에 보관된 SSH 계정(D-304) — 서버 `services/ssh_session.py` 와 짝. */

/** 비밀번호 대신 보내는 표식. 실제 비밀번호는 브라우저로 돌아오지 않고 서버가 접속 직전에 푼다. */
export const SESSION_SSH_PASSWORD = '__pep_session_ssh__';

/** SSH 비밀번호 입력 옆 안내 문구. */
export const SSH_KEEP_NOTE = '비밀번호만 로그아웃까지 암호화해 보관';

/** 앞뒤로 이만큼 표식과 같으면 표식에 덧붙여 쓴 것으로 본다. 짧게 겹치면(`_`로 시작하는 비밀번호) 통째로 바꾼 값이다. */
const MARKER_OVERLAP = 8;

/** 자동 입력된 칸(점으로 보이는 표식)을 고친 값에서 사용자가 새로 넣은 글자만 남긴다. */
export function typedOverSession(value: string): string {
  const s = SESSION_SSH_PASSWORD;
  let head = 0;
  while (head < value.length && head < s.length && value[head] === s[head]) head += 1;
  let tail = 0;
  while (tail < value.length - head && tail < s.length - head && value[value.length - 1 - tail] === s[s.length - 1 - tail]) tail += 1;
  return head + tail >= MARKER_OVERLAP ? value.slice(head, value.length - tail) : value;
}
