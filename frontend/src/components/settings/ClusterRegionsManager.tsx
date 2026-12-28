import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Loader2, MapPin, Plus, Save, Trash2 } from 'lucide-react';
import { InfoHint, useToast } from '@/components/common';
import { MacCard } from '@/components/ui/MacCard';
import { Button } from '@/components/ui/button';
import { fieldClass } from '@/components/ui/input';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';
import { useClusters } from '@/hooks/useCluster';
import { useClusterRegions, useUpdateClusterRegions } from '@/hooks/useZones';
import { NO_ZONE, zoneOf } from '@/lib/zones';
import { cn, formatApiError } from '@/lib/utils';

const ICON_BTN = 'inline-grid h-6 w-6 place-items-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30';

/** 지역(ZONE) 목록 — K8S 운영·점검 첫 화면의 묶음 순서이자 클러스터 등록·수정의 선택지. */
export function ClusterRegionsManager() {
  const toast = useToast();
  const { data: saved } = useClusterRegions();
  const { data: clusters = [] } = useClusters();
  const updateMut = useUpdateClusterRegions();
  // null = 편집 중 아님(서버 값 그대로)
  const [draft, setDraft] = useState<string[] | null>(null);
  const [name, setName] = useState('');
  useEffect(() => { setDraft(null); }, [saved]);

  const list = draft ?? saved ?? [];
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of clusters) m.set(zoneOf(c), (m.get(zoneOf(c)) ?? 0) + 1);
    return m;
  }, [clusters]);
  const missing = [...counts.keys()].filter((z) => z !== NO_ZONE && !list.includes(z));

  const add = (region: string) => {
    const r = region.trim();
    if (r && !list.includes(r)) setDraft([...list, r]);
    setName('');
  };
  const move = (i: number, d: -1 | 1) => {
    const next = [...list];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    setDraft(next);
  };
  const save = async () => {
    try {
      await updateMut.mutateAsync(list);
      setDraft(null);
      toast.success('지역 저장됨', `${list.length}개`);
    } catch (e) {
      toast.error('지역 저장 실패', formatApiError(e));
    }
  };

  return (
    <MacCard title="지역" icon={MapPin}
      titleExtra={<InfoHint label="지역" text={'K8S 운영·점검 첫 화면이 클러스터를 묶는 단위(ZONE)와 그 순서. 클러스터 등록·수정에서는 이 목록에서 고른다.\n목록에서 지워도 클러스터에 저장된 지역 값은 바뀌지 않는다.'} />}
      actions={(
        <div className="flex items-center gap-2">
          {draft && <Button type="button" variant="outline" size="sm" onClick={() => setDraft(null)}>되돌리기</Button>}
          <Button type="button" size="sm" onClick={() => void save()} disabled={!draft || updateMut.isPending}>
            {updateMut.isPending ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />} 저장
          </Button>
        </div>
      )}>
      <div className="space-y-3">
        <table className="w-full max-w-lg text-sm">
          <thead>
            <tr>
              <th scope="col" className={SHEET_TH}>지역</th>
              <th scope="col" className={cn(SHEET_TH, 'w-24 text-right')}>클러스터</th>
              <th scope="col" className={cn(SHEET_TH, 'w-28')}><span className="sr-only">순서·삭제</span></th>
            </tr>
          </thead>
          <tbody>
            {list.map((r, i) => (
              <tr key={r}>
                <td className={SHEET_TD}>{r}</td>
                <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{counts.get(r) ?? 0}</td>
                <td className={cn(SHEET_TD, 'text-right')}>
                  <button type="button" className={ICON_BTN} onClick={() => move(i, -1)} disabled={i === 0} title="위로" aria-label={`${r} 위로`}><ArrowUp className="h-3.5 w-3.5" aria-hidden /></button>
                  <button type="button" className={ICON_BTN} onClick={() => move(i, 1)} disabled={i === list.length - 1} title="아래로" aria-label={`${r} 아래로`}><ArrowDown className="h-3.5 w-3.5" aria-hidden /></button>
                  <button type="button" className={ICON_BTN} onClick={() => setDraft(list.filter((x) => x !== r))} title="삭제" aria-label={`${r} 삭제`}><Trash2 className="h-3.5 w-3.5" aria-hidden /></button>
                </td>
              </tr>
            ))}
            {list.length === 0 && <tr><td colSpan={3} className={cn(SHEET_TD, 'text-muted-foreground')}>지역 없음</td></tr>}
          </tbody>
        </table>
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); add(name); }}>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="판교" aria-label="새 지역 이름" className={cn(fieldClass, 'h-8 w-48 px-2 text-sm')} />
          <Button type="submit" variant="outline" size="sm" disabled={!name.trim()}><Plus aria-hidden /> 추가</Button>
          {missing.map((z) => (
            <Button key={z} type="button" variant="ghost" size="sm" onClick={() => add(z)} title="클러스터에는 있지만 목록에 없는 지역">
              <Plus aria-hidden /> {z}
            </Button>
          ))}
        </form>
      </div>
    </MacCard>
  );
}
