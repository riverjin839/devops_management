// K8S 인스펙터 ▸ 정기 실행 ▸ 설정 — 주기(cron)·사용·상태 반영·SSH 접속. SSH 비밀번호·키는 서버가 암호화해 두고 다시 보여 주지 않는다.
import { useState } from 'react';
import { Save, Trash2 } from 'lucide-react';
import { BusyLabel } from '@/components/ui/button';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useDeleteInspectorSchedule, useSaveInspectorSchedule } from '@/hooks/useInspector';
import { checkCron } from '@/lib/cron';
import { cn, formatApiError } from '@/lib/utils';
import { ConfirmDialog, InfoHint, SegTabs, useToast } from '@/components/common';
import { CronInput } from '@/components/common/CronInput';
import { SwitchToggle } from '@/components/common/SwitchToggle';
import { BTN, BTN_PRIMARY } from '@/components/manager/shared';
import { afterModalClose } from '@/components/service-config/afterModalClose';
import type { InspectorGroup, InspectorSchedule } from '@/types';
import { INPUT, MONO, SUBTITLE } from './inspectorMeta';

const DEFAULT_CRON = '15 9,13,18 * * *';

export function ScheduleForm({ clusterId, schedule, groups, timezone, onDone }: {
  clusterId: string; /** 없으면 새로 만든다. */ schedule: InspectorSchedule | null; groups: InspectorGroup[]; timezone?: string;
  /** 저장한 그룹 key — 취소·삭제면 없음. */ onDone: (groupKey?: string) => void;
}) {
  const saved = schedule?.ssh.saved ?? null;
  const [groupKey, setGroupKey] = useState(schedule?.groupKey ?? groups.find((g) => !g.builtin)?.key ?? groups[0]?.key ?? '');
  const [cron, setCron] = useState(schedule?.cron ?? DEFAULT_CRON);
  const [enabled, setEnabled] = useState(schedule?.enabled ?? true);
  const [affectsStatus, setAffects] = useState(schedule?.affectsStatus ?? true);
  const [ssh, setSsh] = useState({
    username: schedule?.ssh.username ?? 'root', port: schedule?.ssh.port ?? 22, useSudo: schedule?.ssh.useSudo ?? true, keyMode: saved === 'key', secret: '',
  });
  const [deleting, setDeleting] = useState(false);
  const { canOperate, withHint } = useCanOperate(clusterId);
  const saveM = useSaveInspectorSchedule();
  const delM = useDeleteInspectorSchedule();
  const toast = useToast();
  const name = schedule?.groupName ?? groups.find((g) => g.key === groupKey)?.name ?? '';
  const cronOk = !!cron.trim() && checkCron(cron, timezone).ok;

  const save = (clearSsh = false) => {
    const { secret, keyMode, ...account } = ssh;
    saveM.mutate({
      clusterId, groupKey,
      body: { cron: cron.trim(), enabled, affectsStatus, clearSsh, ssh: secret && !clearSsh ? { ...account, ...(keyMode ? { privateKey: secret } : { password: secret }) } : null },
    }, {
      onSuccess: () => { setSsh((v) => ({ ...v, secret: '' })); toast.success(`${name} 정기 실행 저장`); onDone(groupKey); },
      onError: (e) => toast.error(`${name} 정기 실행 저장 실패`, formatApiError(e)),
    });
  };
  // mutate 콜백은 목록이 갱신돼 이 화면이 사라지면 불리지 않으므로 끝을 직접 기다린다.
  const remove = async () => {
    try {
      await delM.mutateAsync({ clusterId, groupKey });
      setDeleting(false);
      toast.success(`${name} 정기 실행 삭제`);
      afterModalClose(() => onDone());
    } catch (e) {
      toast.error(`${name} 정기 실행 삭제 실패`, formatApiError(e));
    }
  };

  return (
    <div className="space-y-4">
      <ConfirmDialog open={deleting} danger title={`${name} 정기 실행 삭제`} description="주기와 저장된 SSH 접속 정보를 지웁니다. 그룹과 실행 이력은 남습니다." confirmLabel="삭제"
        busy={delM.isPending} onConfirm={() => void remove()} onCancel={() => setDeleting(false)} />
      <fieldset disabled={!canOperate} className="grid max-w-5xl gap-6 md:grid-cols-2">
        <div className="space-y-4">
          {!schedule && (
            <label className="block space-y-1">
              <span className={SUBTITLE}>그룹</span>
              <select className={INPUT} value={groupKey} onChange={(e) => setGroupKey(e.target.value)}>
                {groups.map((g) => <option key={g.key} value={g.key}>{g.name}</option>)}
              </select>
            </label>
          )}
          <CronInput value={cron} onChange={setCron} timezone={timezone} label="주기" />
          <div className="flex gap-6">
            <SwitchToggle checked={enabled} onChange={setEnabled} label="사용" />
            <SwitchToggle checked={affectsStatus} onChange={setAffects} label="상태 반영" title="이 그룹의 결과를 클러스터 상태와 「점검」 칸에 씁니다" />
          </div>
        </div>
        <div className="space-y-2">
          <p className={SUBTITLE}>SSH 접속 <InfoHint text="Bash·Ansible 항목용. 암호화해 저장하고 화면에 다시 보여 주지 않습니다. 비워 두면 저장된 값을 그대로 씁니다." />
            <span className={cn('ml-auto text-xs font-normal', saved ? 'text-foreground' : 'text-muted-foreground')}>{saved === 'key' ? '개인 키 저장됨' : saved ? '비밀번호 저장됨' : '저장 안 됨'}</span></p>
          <div className="grid grid-cols-[1fr_72px] gap-1.5">
            <input className={INPUT} value={ssh.username} onChange={(e) => setSsh({ ...ssh, username: e.target.value })} aria-label="SSH 계정" autoComplete="off" />
            <input className={INPUT} type="number" min={1} max={65535} value={ssh.port} onChange={(e) => setSsh({ ...ssh, port: Number(e.target.value) || 22 })} aria-label="SSH 포트" />
          </div>
          <SegTabs label="인증" value={ssh.keyMode ? 'key' : 'pw'} onChange={(v) => setSsh({ ...ssh, keyMode: v === 'key', secret: '' })} options={[['pw', '비밀번호'], ['key', '개인 키']] as const} />
          {ssh.keyMode
            ? <textarea className={MONO} rows={3} value={ssh.secret} onChange={(e) => setSsh({ ...ssh, secret: e.target.value })} placeholder={saved ? '바꿀 때만 입력' : ''} aria-label="개인 키" spellCheck={false} />
            : <input className={INPUT} type="password" value={ssh.secret} onChange={(e) => setSsh({ ...ssh, secret: e.target.value })} placeholder={saved ? '바꿀 때만 입력' : ''} aria-label="SSH 비밀번호" autoComplete="new-password" />}
          <div className="flex items-center gap-4">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={ssh.useSudo} onChange={(e) => setSsh({ ...ssh, useSudo: e.target.checked })} className="h-4 w-4 accent-primary" />sudo</label>
            {saved && <button type="button" className={cn(BTN, 'ml-auto')} onClick={() => save(true)} disabled={saveM.isPending}>접속 정보 지우기</button>}
          </div>
        </div>
      </fieldset>
      <div className="flex items-center gap-2 border-t border-border pt-3">
        {schedule && <button type="button" className={cn(BTN, 'text-status-critical')} onClick={() => setDeleting(true)} disabled={!canOperate} title={canOperate ? undefined : withHint('삭제')}><Trash2 className="h-4 w-4" aria-hidden />삭제</button>}
        <span className="ml-auto flex gap-1.5">
          {!schedule && <button type="button" className={BTN} onClick={() => onDone()}>취소</button>}
          <button type="button" className={BTN_PRIMARY} onClick={() => save()} disabled={!canOperate || !cronOk || !groupKey || saveM.isPending} title={canOperate ? undefined : withHint('저장')} aria-busy={saveM.isPending}><BusyLabel busy={saveM.isPending}><Save className="h-4 w-4" aria-hidden />저장</BusyLabel></button>
        </span>
      </div>
    </div>
  );
}
