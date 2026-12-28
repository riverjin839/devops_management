// K8S 인스펙터 ▸ 그룹 ▸ 설정 — 고른 그룹의 영역·EXECUTOR 거르기와 SSH 접속(모든 그룹 공통). 저장하지 않는다(`runOptions`).
import { SSH_KEEP_NOTE } from '@/lib/sshSession';
import { cn, formatNumber } from '@/lib/utils';
import { InfoHint, SegTabs } from '@/components/common';
import { fieldClass } from '@/components/ui/input';
import type { InspectorArea, InspectorExecutor, InspectorItem } from '@/types';
import { AREAS, AREA_LABEL, EXECUTORS, EX_LABEL, INPUT, SUBTITLE, TABLE } from './inspectorMeta';
import { needsSsh, type RunOptions } from './runOptions';

const CELL = 'border-b border-border py-1.5';

export function GroupSettings({ groupKey, items, opts }: { groupKey: string; items: InspectorItem[]; opts: RunOptions }) {
  const mine = items.filter((it) => it.enabled && it.groups.includes(groupKey));
  const { ssh, setSsh, login } = opts;
  const sshOn = needsSsh(opts.itemsOf(groupKey, items));

  const axis = <T extends InspectorArea | InspectorExecutor>(keys: T[], labels: Record<T, string>, of: (it: InspectorItem) => T) => (
    <table className={cn(TABLE, 'mt-1')}>
      <tbody>
        {keys.map((k) => {
          const n = mine.filter((it) => of(it) === k).length;
          return (
            <tr key={k} className={cn(!n && 'opacity-50')}>
              <td className={CELL}>
                <label className={cn('flex items-center gap-2', n ? 'cursor-pointer' : 'cursor-not-allowed')}>
                  <input type="checkbox" className="h-4 w-4 accent-primary" checked={n > 0 && !opts.isOff(groupKey, k)} disabled={!n} onChange={() => opts.toggle(groupKey, k)} />
                  {labels[k]}
                </label>
              </td>
              <td className={cn(CELL, 'text-right text-xs tabular-nums text-muted-foreground')}>{formatNumber(n)}개</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  return (
    <div className="grid max-w-4xl gap-6 px-4 py-3 md:grid-cols-3">
      <div><p className={SUBTITLE}>영역</p>{axis(AREAS, AREA_LABEL, (it) => it.area)}</div>
      <div>
        <p className={SUBTITLE}>EXECUTOR <InfoHint text="이번 실행에 쓸 EXECUTOR. 접속 주소·제한 시간 같은 공통 설정은 「EXECUTOR」 탭." /></p>
        {axis(EXECUTORS, EX_LABEL, (it) => it.executor)}
      </div>
      <fieldset className={cn('space-y-1.5', !sshOn && 'opacity-50')} disabled={!sshOn}>
        <legend className={SUBTITLE}>SSH 접속 <InfoHint text={`Bash·Ansible 항목용 — 모든 그룹에 함께 씁니다. ${SSH_KEEP_NOTE}. 비우면 해당 항목은 「수집 실패」.`} /></legend>
        <div className="grid grid-cols-[1fr_72px] gap-1.5">
          <input className={INPUT} value={login.username} onChange={(e) => login.setUsername(e.target.value)} aria-label="SSH 계정" autoComplete="username" />
          <input className={INPUT} type="number" min={1} max={65535} value={ssh.port} onChange={(e) => setSsh({ ...ssh, port: Number(e.target.value) || 22 })} aria-label="SSH 포트" />
        </div>
        <SegTabs label="인증" value={ssh.keyMode ? 'key' : 'pw'} onChange={(v) => setSsh({ ...ssh, keyMode: v === 'key' })}
          options={[['pw', '비밀번호'], ['key', '개인 키']] as const} />
        {ssh.keyMode
          ? <textarea className={cn(fieldClass, 'w-full p-2 font-mono text-xs')} rows={3} value={ssh.privateKey} onChange={(e) => setSsh({ ...ssh, privateKey: e.target.value })} aria-label="개인 키" spellCheck={false} />
          : <input className={INPUT} type="password" value={login.password} onChange={(e) => login.setPassword(e.target.value)} aria-label="SSH 비밀번호" autoComplete="current-password" />}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={ssh.useSudo} onChange={(e) => setSsh({ ...ssh, useSudo: e.target.checked })} className="h-4 w-4 accent-primary" />sudo</label>
      </fieldset>
    </div>
  );
}
