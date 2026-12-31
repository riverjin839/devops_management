// 설정 ▸ 저장소 — 설치에 필요한 것을 원본에서 직접 받을지, Nexus 프록시로 받을지(D-378).
import { useState } from 'react';
import { Search } from 'lucide-react';
import { SegTabs, SwitchToggle, useToast } from '@/components/common';
import { BusyLabel } from '@/components/ui/button';
import { fieldClass } from '@/components/ui/input';
import { MacCard } from '@/components/ui/MacCard';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';
import { BTN } from '@/components/manager/shared';
import { useCheckRepos, useDiscoverRepos } from '@/hooks/useClusterBuild';
import { cn, formatApiError, formatNumber } from '@/lib/utils';
import type { BuildSettingsInput } from '@/types';

const KIND = { image: '이미지', file: '파일', chart: '차트' } as const;
const INPUT = cn(fieldClass, 'h-8 w-full max-w-md px-2 text-sm');

export function RepoCard({ value, set, password, setPassword, passwordSaved, dirty, disabled, why, onSave }: {
  value: BuildSettingsInput; set: (patch: Partial<BuildSettingsInput>) => void; password: string; setPassword: (v: string) => void; passwordSaved: boolean;
  dirty: boolean; disabled: boolean; why?: string; onSave: () => Promise<boolean>;
}) {
  const [checked, setChecked] = useState<Record<string, string | null>>({});
  const discover = useDiscoverRepos();
  const check = useCheckRepos();
  const toast = useToast();
  const nexus = value.repoMode === 'nexus';
  const address = (origin: string, to: string) => { setChecked({}); set({ repos: value.repos.map((r) => (r.origin === origin ? { ...r, address: to } : r)) }); };
  const find = async () => {
    if (dirty && !await onSave()) return;
    try {
      const found = new Map((await discover.mutateAsync()).map((r) => [r.origin, r.address]));
      set({ repos: value.repos.map((r) => ({ ...r, address: found.get(r.origin) ?? r.address })) });
      setChecked({});
      toast.success(`프록시 ${formatNumber(found.size)}개 찾음`, '저장한 뒤 확인하세요');
    } catch (e) { toast.error('Nexus 에서 찾기 실패', formatApiError(e)); }
  };
  const test = async () => {
    if (dirty && !await onSave()) return;
    try {
      setChecked(Object.fromEntries((await check.mutateAsync()).map((r) => [r.origin, r.error])));
    } catch (e) { toast.error('접속 확인 실패', formatApiError(e)); }
  };
  return (
    <MacCard title="저장소" bodyPadding="p-0" actions={(
      <>
        {nexus && <button type="button" className={BTN} disabled={disabled || discover.isPending} title={why ?? 'Nexus 의 프록시 저장소를 원본에 맞춰 채웁니다'} aria-busy={discover.isPending} onClick={() => void find()}>
          <BusyLabel busy={discover.isPending}><Search className="h-4 w-4" aria-hidden />자동 찾기</BusyLabel></button>}
        <button type="button" className={BTN} disabled={disabled || check.isPending} title={why ?? 'PEP 에서 원본마다 하나씩 받아 봅니다'} aria-busy={check.isPending} onClick={() => void test()}>
          <BusyLabel busy={check.isPending}>{dirty ? '저장·확인' : '접속 확인'}</BusyLabel></button>
      </>
    )}>
      <div className="flex flex-wrap items-center gap-3 px-4 py-2">
        <SegTabs label="받는 곳" disabled={disabled} value={value.repoMode} onChange={(repoMode) => { setChecked({}); set({ repoMode }); }} options={[['direct', '직접'], ['nexus', 'Nexus']] as const} />
        {nexus && (
          <>
            <input className={INPUT} value={value.nexusUrl} aria-label="Nexus 주소" placeholder="https://nexus.example.com" spellCheck={false} onChange={(e) => set({ nexusUrl: e.target.value })} />
            <input className={cn(INPUT, 'max-w-40')} value={value.nexusUser} aria-label="Nexus 계정" placeholder="익명" autoComplete="off" onChange={(e) => set({ nexusUser: e.target.value })} />
            {value.nexusUser && <input className={cn(INPUT, 'max-w-40')} type="password" value={password} aria-label="Nexus 암호" placeholder={passwordSaved ? '저장됨' : '암호'} autoComplete="new-password" onChange={(e) => setPassword(e.target.value)} />}
            <SwitchToggle checked={value.nexusVerifyTls} onChange={(nexusVerifyTls) => set({ nexusVerifyTls })} label="인증서 검증" disabled={disabled} hint={why} />
          </>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead><tr><th scope="col" className={SHEET_TH}>종류</th><th scope="col" className={SHEET_TH} title="Kubespray 가 인터넷에서 받던 곳">원본</th>
            {nexus && <th scope="col" className={SHEET_TH} title="대신 받을 주소. 이미지는 host/저장소(포트 방식이면 host:port), 비우면 직접">대신 받을 주소</th>}
            <th scope="col" className={SHEET_TH} title="PEP 에서 확인. 설치할 노드에서도 같은 주소가 열려 있어야 합니다">확인</th></tr></thead>
          <tbody>{value.repos.map((r) => (
            <tr key={r.origin}>
              <td className={SHEET_TD}>{KIND[r.kind]}</td><td className={cn(SHEET_TD, 'font-semibold')} title={r.variable}>{r.origin}</td>
              {nexus && <td className={SHEET_TD}><input className={cn(fieldClass, 'h-7 w-full min-w-64 px-2 text-sm')} value={r.address} aria-label={`${r.origin} 대신 받을 주소`} spellCheck={false} onChange={(e) => address(r.origin, e.target.value.trim())} /></td>}
              <td className={SHEET_TD}>{!(r.origin in checked) ? <span className="text-muted-foreground">—</span>
                : checked[r.origin] ? <span className="block max-w-56 truncate text-status-critical" title={checked[r.origin] ?? undefined}>{checked[r.origin]}</span> : '받음'}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </MacCard>
  );
}
