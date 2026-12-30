// 검사 편집기 폼 상태 ↔ 저장 본문 변환(컴포넌트 파일과 분리: react-refresh 규칙).
// params 는 응답 변환으로 camelCase(failOp …)가 되어 오므로 편집기에는 snake_case 로 보여 주고 그대로 보낸다
// (요청 변환이 snake_case 를 유지한다). 실패 기준(fail_op·fail_expected)은 params 에서 떼어 따로 입력받는다.
import { snakeizeKeys } from '@/services/api';
import type { NodeInspectCheck, NodeInspectCheckInput } from '@/types';

export interface CheckForm {
  checkId: string;
  group: string;
  scope: 'local' | 'cross';
  fact: string;
  command: string;
  extract: string;
  op: string;
  expected: string;
  failOp: string;
  failExpected: string;
  paramsText: string;
  severity: 'warn' | 'fail';
  nodeGlob: string;
  modes: string[];
  enabled: boolean;
  title: string;
  msgPass: string;
  msgFail: string;
  remInline: string;
  remCommands: string;
  remPersist: string;
}

export const MODE_OPTIONS: ReadonlyArray<readonly [string, string]> = [
  ['regular', '정기 점검'], ['preupgrade', '업그레이드 전'], ['prejoin', '노드 추가 전'],
];

export const OP_OPTIONS: ReadonlyArray<readonly [string, string]> = [
  ['eq', '= 같음'], ['ne', '≠ 다름'], ['gte', '≥ 이상'], ['lte', '≤ 이하'], ['in', '다음 중 하나(| 로 구분)'],
  ['regex', '정규식 일치'], ['empty', '비어 있음'], ['nonempty', '값 있음'], ['glob_deny', '금지 목록에 없음(glob)'],
  ['majority', '그룹 다수결(노드 간)'],
];

export const FAIL_OP_OPTIONS: ReadonlyArray<readonly [string, string]> = [
  ['', '없음'], ['lte', '≤ 이하'], ['gte', '≥ 이상'], ['eq', '= 같음'], ['ne', '≠ 다름'],
];

export const EXTRACT_OPTIONS: ReadonlyArray<readonly [string, string]> = [
  ['first_line', '첫 줄'], ['words', '줄마다 첫 단어(공백으로 이음)'], ['bracket', '[선택된 값]'],
  ['self_fqdn', 'FQDN → IP'], ['reverse', '역방향 조회 일치'], ['etc_hosts', '/etc/hosts 자기 항목'],
  ['peer_resolve', '다른 노드 이름 해석'], ['nofile', 'nofile 상한'], ['df_free', '디스크 여유(%)'],
];

export const OPS_NEED_EXPECTED = new Set(['eq', 'ne', 'gte', 'lte', 'in', 'regex']);

const lines = (v: string) => v.split('\n').map((l) => l.trim()).filter(Boolean);

export function emptyForm(): CheckForm {
  return {
    checkId: 'custom.', group: 'os', scope: 'local', fact: 'api.kernel', command: '', extract: '', op: 'eq',
    expected: '', failOp: '', failExpected: '', paramsText: '{}', severity: 'warn', nodeGlob: '',
    modes: ['regular', 'preupgrade', 'prejoin'], enabled: true, title: '', msgPass: '', msgFail: '',
    remInline: '', remCommands: '', remPersist: '',
  };
}

export function formFromCheck(c: NodeInspectCheck): CheckForm {
  const params = snakeizeKeys(c.params ?? {}) as Record<string, unknown>;
  const { fail_op: failOp, fail_expected: failExpected, ...rest } = params;
  return {
    checkId: c.checkId, group: c.group, scope: c.scope === 'cross' ? 'cross' : 'local', fact: c.fact,
    command: c.command ?? '', extract: c.extract ?? '', op: c.op, expected: c.expected ?? '',
    failOp: typeof failOp === 'string' ? failOp : '', failExpected: failExpected == null ? '' : String(failExpected),
    paramsText: JSON.stringify(rest, null, 2), severity: c.severity === 'fail' ? 'fail' : 'warn',
    nodeGlob: c.nodeGlob ?? '', modes: [...(c.modes ?? [])], enabled: c.enabled, title: c.title,
    msgPass: c.msgPass, msgFail: c.msgFail, remInline: c.remediation?.inline ?? '',
    remCommands: (c.remediation?.commands ?? []).join('\n'), remPersist: (c.remediation?.persist ?? []).join('\n'),
  };
}

/** 폼 → 저장 본문(전체). params JSON 이 깨져 있으면 paramsError. */
export function formToInput(f: CheckForm): { input: NodeInspectCheckInput; paramsError: string | null } {
  let params: Record<string, unknown> = {};
  let paramsError: string | null = null;
  try {
    const parsed: unknown = JSON.parse(f.paramsText.trim() || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) params = parsed as Record<string, unknown>;
    else paramsError = 'JSON 객체여야 합니다 (예: {"paths": ["/"]})';
  } catch (e) {
    paramsError = `JSON 오류: ${e instanceof Error ? e.message : String(e)}`;
  }
  if (f.failOp) params = { ...params, fail_op: f.failOp, fail_expected: f.failExpected.trim() };
  const ssh = f.fact.startsWith('ssh.');
  return {
    paramsError,
    input: {
      checkId: f.checkId.trim(), group: f.group.trim(), scope: f.scope, fact: f.fact.trim(),
      command: ssh ? (f.command.trim() || null) : null, extract: ssh ? (f.extract || null) : null,
      op: f.op, expected: f.expected.trim() || null, params, severity: f.severity,
      nodeGlob: f.nodeGlob.trim() || null, modes: f.modes, enabled: f.enabled, title: f.title.trim(),
      msgPass: f.msgPass.trim(), msgFail: f.msgFail.trim(),
      remediation: { inline: f.remInline.trim() || null, commands: lines(f.remCommands), persist: lines(f.remPersist) },
    },
  };
}

/** 고칠 때 보낼 필드만 — 원본과 다른 값. 관리자가 아니면 명령은 보내지 않는다(원문을 모른다). */
export function changedInput(f: CheckForm, original: NodeInspectCheck, isAdmin: boolean): NodeInspectCheckInput {
  const { input } = formToInput(f);
  const base = formToInput(formFromCheck(original)).input;
  const out: NodeInspectCheckInput = {};
  for (const key of Object.keys(input) as (keyof NodeInspectCheckInput)[]) {
    if (key === 'checkId') continue;
    if (key === 'command' && !isAdmin) continue;
    if (JSON.stringify(input[key]) !== JSON.stringify(base[key])) (out as Record<string, unknown>)[key] = input[key];
  }
  return out;
}

export const GROUP_LABEL: Record<string, string> = {
  version: '버전', os: 'OS·커널', net: '네트워크', time: '시간', name: '이름 해석', disk: '디스크', pkg: '명령·잔여물', cdp: 'CDP',
};

/** 고를 때만 도는 검사 그룹(백엔드 `services/cdp_checks.py` GROUP). */
export const CDP_GROUP = 'cdp';

/** 기본 검사에서 잠긴 필드(서버 snake_case 이름) → 폼 필드. */
export function isLocked(check: NodeInspectCheck | null, field: keyof CheckForm): boolean {
  if (!check?.lockedFields?.length) return false;
  const snake: Partial<Record<keyof CheckForm, string>> = {
    fact: 'fact', command: 'command', extract: 'extract', scope: 'scope', op: 'op', group: 'group',
  };
  const key = snake[field];
  return !!key && check.lockedFields.includes(key);
}
