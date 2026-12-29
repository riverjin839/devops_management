// API 주소 — 컨트롤 플레인으로 정한 서버에서 추천한 세 방식 중 하나를 고른다.
import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { fieldClass } from '@/components/ui/input';
import { MacCard } from '@/components/ui/MacCard';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';
import { cn, formatApiError } from '@/lib/utils';
import type { BuildApiMode } from '@/types';
import type { Draft } from './draft';
import type { ApiChoice } from './useApiChoice';

const MODE: Record<BuildApiMode, { name: string; hint: string }> = {
  vip: { name: '가상 IP', hint: 'Kubespray 가 kube-vip 를 함께 설치합니다. 컨트롤 플레인 1대가 꺼지면 다른 서버가 이 IP 를 이어받습니다. 추천 IP 는 기록에 없고 응답이 없는 것이라, 쓰기 전에 네트워크 담당자에게 확인하세요' },
  lb: { name: '로드밸런서', hint: '이미 있는 L4 장비나 HAProxy 의 IP. 컨트롤 플레인 전체의 6443 으로 넘겨야 합니다' },
  cp: { name: '첫 컨트롤 플레인', hint: '따로 준비할 것이 없습니다' },
};
export const API_MODE_NAME = (m: BuildApiMode) => MODE[m].name;

/** 다 적고 나서 넘긴다 — 글자마다 넘기면 쓰는 중인 IP 를 하나씩 확인하러 간다. */
function Address({ value, label, onDone }: { value: string; label: string; onDone: (v: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <input className={cn(fieldClass, 'h-7 w-48 px-2 text-sm')} value={text} aria-label={`${label} 주소`} spellCheck={false}
      onChange={(e) => setText(e.target.value.trim())} onBlur={() => { if (text !== value) onDone(text); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
  );
}

export function ApiAddress({ draft, patch, choice }: { draft: Draft; patch: (p: Partial<Draft>) => void; choice: ApiChoice }) {
  const { data, busy, error, mode, address } = choice;
  const set = (api: Partial<Draft['api']>) => patch({ api: { ...draft.api, ...api } });
  return (
    <MacCard title="API 주소" bodyPadding="p-0"
      titleExtra={<span className="flex items-center gap-1.5 text-xs text-muted-foreground" title="PEP 와 kubectl 이 새 클러스터에 접속하는 주소">
        {busy ? <><Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden />안 쓰는 IP 를 찾는 중</> : data ? address && (address.includes(':') ? address : `${address}:6443`) : '컨트롤 플레인을 정하면 추천합니다'}</span>}>
      {error != null && <p className="px-4 py-3 text-sm text-status-critical">{formatApiError(error)}</p>}
      {data && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead><tr><th scope="col" className={SHEET_TH}>방식</th><th scope="col" className={SHEET_TH}>주소</th><th scope="col" className={SHEET_TH}>필요한 것</th></tr></thead>
            <tbody>{data.options.map((o) => (
              <tr key={o.mode}>
                <td className={SHEET_TD}>
                  <label className={cn('inline-flex items-center gap-2', o.off && 'text-muted-foreground')} title={MODE[o.mode].hint}>
                    <input type="radio" name="api-mode" className="accent-primary" checked={mode === o.mode} disabled={!!o.off} onChange={() => set({ mode: o.mode })} />
                    {MODE[o.mode].name}{data.recommended === o.mode && <span className="font-semibold">추천</span>}
                  </label>
                </td>
                <td className={SHEET_TD}>{o.off ? '—' : o.mode === 'cp' ? o.address
                  : <Address value={o.mode === 'vip' ? draft.api.vip || o.address || '' : draft.api.lb} label={MODE[o.mode].name} onDone={(v) => set({ mode: o.mode, [o.mode]: v })} />}</td>
                <td className={cn(SHEET_TD, o.off && 'text-muted-foreground')}>{o.off ?? o.need}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </MacCard>
  );
}
