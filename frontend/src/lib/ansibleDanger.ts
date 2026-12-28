// 클러스터 콘솔 ▸ Ansible ▸ 모듈 실행의 조회/변경 판정 — 화면 확인용(서버는 감사 로그로 남긴다).
//
// | 모듈                          | 판정 근거                                         |
// |-------------------------------|---------------------------------------------------|
// | command · shell · raw          | 인자(명령)를 셸 조회 allowlist(`judgeCommand`)로  |
// | 설정의 조회 모듈(ping·stat…)    | 바로 실행                                          |
// | 그 밖의 모듈(systemd·copy…)     | 변경 — danger 확인                                 |
//
// 조회 모듈 목록은 AppSetting `ansible_console.settings.read_modules`(관리자가 화면에서 고친다).
import { judgeCommand, type CommandVerdict } from '@/lib/dangerCommand';

const COMMAND_MODULES = new Set(['command', 'shell', 'raw']);

/** `ansible.builtin.systemd` → `systemd`. 다른 컬렉션(community.general.x)은 FQCN 그대로 비교한다. */
export function shortModule(module: string): string {
  return module.trim().replace(/^ansible\.(builtin|legacy)\./, '');
}

export function judgeModule(module: string, args: string, readModules: readonly string[]): CommandVerdict {
  const m = shortModule(module);
  if (!m) return { readOnly: false, subcommand: '', reason: '모듈 없음' };
  if (COMMAND_MODULES.has(m)) return judgeCommand(args, 'shell');
  if (readModules.includes(m) || readModules.includes(module.trim())) return { readOnly: true, subcommand: m, reason: null };
  return { readOnly: false, subcommand: m, reason: `변경 모듈 — ${m}` };
}
