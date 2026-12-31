// 「버전」 탭 — 구축할 때 고를 수 있는 Kubespray 와 K8S 범위. 고치기는 관리자.
import { useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import { useToast } from '@/components/common';
import { BusyLabel } from '@/components/ui/button';
import { fieldClass } from '@/components/ui/input';
import { MacCard } from '@/components/ui/MacCard';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';
import { BTN, BTN_ICON, BTN_PRIMARY } from '@/components/manager/shared';
import { useFindReleases, useSaveBuildSettings } from '@/hooks/useClusterBuild';
import { cn, formatApiError } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import type { BuildSettings, BuildSettingsInput } from '@/types';
import { toSettingsInput } from './settingsInput';

type Row = BuildSettingsInput['versions'][number];

export function KubesprayCard({ settings }: { settings: BuildSettings }) {
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const [edited, setEdited] = useState<Row[] | null>(null);
  const rows = edited ?? settings.versions;
  const releases = useFindReleases();
  const saveM = useSaveBuildSettings();
  const toast = useToast();
  const why = isAdmin ? undefined : '관리자만 바꿀 수 있습니다';
  const change = (i: number, patch: Partial<Row>) => setEdited(rows.map((v, n) => (n === i ? { ...v, ...patch } : v)));
  const save = () => saveM.mutate({ ...toSettingsInput(settings), versions: rows, token: null, nexusPassword: null }, {
    onSuccess: () => { setEdited(null); toast.success('버전 저장'); },
    onError: (e) => toast.error('버전 저장 실패', formatApiError(e)),
  });
  const findReleases = () => releases.mutate(undefined, {
    onSuccess: ({ items, error }) => {
      if (error) { toast.error('새 릴리스 확인 실패', error); return; }
      const added = items.filter((n) => !rows.some((v) => v.kubespray === n.kubespray));
      if (!added.length) { toast.success('새 릴리스 없음'); return; }
      setEdited([...added, ...rows]);
      toast.success(`${added.map((v) => v.kubespray).join(', ')} 추가`, '저장하세요');
    },
    onError: (e) => toast.error('새 릴리스 확인 실패', formatApiError(e)),
  });
  return (
    <MacCard title="Kubespray" bodyPadding="p-0" actions={(
      <>
        <button type="button" className={BTN} disabled={!isAdmin || releases.isPending} title={why ?? '저장소에서 새 Kubespray 릴리스와 K8S 범위를 읽습니다'} aria-busy={releases.isPending} onClick={findReleases}><BusyLabel busy={releases.isPending}>새 릴리스</BusyLabel></button>
        <button type="button" className={BTN_ICON} disabled={!isAdmin} title={why ?? '버전 추가'} aria-label="버전 추가" onClick={() => setEdited([{ kubespray: '', k8sMin: '', k8sMax: '' }, ...rows])}><Plus className="h-4 w-4" aria-hidden /></button>
        <button type="button" className={BTN_PRIMARY} disabled={!isAdmin || !edited || saveM.isPending} title={why} aria-busy={saveM.isPending} onClick={save}><BusyLabel busy={saveM.isPending}><Save className="h-4 w-4" aria-hidden />저장</BusyLabel></button>
      </>
    )}>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr><th scope="col" className={SHEET_TH} title="신규 구축에서 고를 수 있는 버전">Kubespray</th><th scope="col" className={SHEET_TH} title="이 버전이 설치할 수 있는 가장 낮은 K8S">K8S 최소</th><th scope="col" className={SHEET_TH}>K8S 최대</th><th scope="col" className={cn(SHEET_TH, 'w-12')}><span className="sr-only">지우기</span></th></tr></thead>
          <tbody>{rows.map((v, i) => (
            <tr key={i}>{(['kubespray', 'k8sMin', 'k8sMax'] as const).map((k) => <td key={k} className={SHEET_TD}><input className={cn(fieldClass, 'h-7 w-full max-w-48 px-2 text-sm')} disabled={!isAdmin} aria-label={`${v.kubespray} ${k}`} value={v[k]} onChange={(e) => change(i, { [k]: e.target.value })} /></td>)}
              <td className={SHEET_TD}><button type="button" className={cn(BTN_ICON, 'h-7 w-7')} disabled={!isAdmin} title={why ?? '지우기'} aria-label={`${v.kubespray} 지우기`} onClick={() => setEdited(rows.filter((_, n) => n !== i))}><Trash2 className="h-3.5 w-3.5" aria-hidden /></button></td></tr>
          ))}</tbody>
        </table>
      </div>
    </MacCard>
  );
}
