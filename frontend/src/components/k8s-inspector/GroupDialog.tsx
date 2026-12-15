// 그룹 만들기·고치기 — 이름·설명 + 항목 풀(영역별)에서 항목을 골라 묶는다. DAY 그룹은 이름만 바꾸고 지울 수 없다(전환 관문).
import { useMemo, useState } from 'react';
import { Search, Trash2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn, formatApiError } from '@/lib/utils';
import { InfoHint } from '@/components/common/InfoHint';
import { useDeleteInspectorGroup, useSaveInspectorGroup } from '@/hooks/useInspector';
import { BTN, BTN_PRIMARY } from '@/components/manager/shared';
import type { InspectorGroup, InspectorItem } from '@/types';
import { AREAS, AREA_LABEL, EX_LABEL } from './inspectorMeta';

const INPUT = 'w-full rounded-xl border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary';

export function GroupDialog({ initial, items, onClose }: { initial: InspectorGroup | null; items: InspectorItem[]; onClose: () => void }) {
  const [name, setName] = useState(initial?.name ?? '');
  const [hint, setHint] = useState(initial?.hint ?? '');
  const [keys, setKeys] = useState<Set<string>>(new Set(initial?.itemKeys ?? []));
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);
  const saveM = useSaveInspectorGroup();
  const delM = useDeleteInspectorGroup();
  const filtered = useMemo(() => items.filter((it) => !q || it.title.includes(q) || it.key.includes(q)), [items, q]);
  const toggle = (k: string) => setKeys((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const busy = saveM.isPending || delM.isPending;
  const valid = name.trim().length > 0;

  const save = () => {
    if (!valid || busy) return;
    setError(null);
    saveM.mutate({ key: initial?.key, body: { name: name.trim(), hint: hint.trim(), itemKeys: [...keys] } },
      { onSuccess: onClose, onError: (e) => setError(formatApiError(e)) });
  };
  const remove = () => {
    if (!initial || busy) return;
    setError(null);
    delM.mutate(initial.key, { onSuccess: onClose, onError: (e) => setError(formatApiError(e)) });
  };

  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-1.5">
            {initial ? `${initial.name} 그룹` : '그룹 만들기'}
            <InfoHint label="그룹" text="항목 묶음. 항목 하나가 여러 그룹에 들 수 있고, 실행 탭에서 그룹 단위로 실행합니다." />
          </DialogTitle>
          <DialogDescription className="sr-only">그룹 이름과 항목을 정합니다</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 px-5 pb-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm"><span className="mb-1 block text-muted-foreground">이름</span>
              <input className={INPUT} value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 업그레이드 전" />
            </label>
            <label className="text-sm"><span className="mb-1 block text-muted-foreground">설명</span>
              <input className={INPUT} value={hint} onChange={(e) => setHint(e.target.value)} />
            </label>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">항목</span>
            <span className="text-xs tabular-nums text-muted-foreground">{keys.size}개</span>
            <label className="relative ml-auto w-56">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input className={cn(INPUT, 'py-1.5 pl-8')} value={q} onChange={(e) => setQ(e.target.value)} placeholder="항목 검색" aria-label="항목 검색" />
            </label>
          </div>
          <div className="max-h-[46vh] overflow-y-auto rounded-md border border-border">
            {AREAS.map((a) => {
              const list = filtered.filter((it) => it.area === a);
              if (!list.length) return null;
              const all = list.every((it) => keys.has(it.key));
              return (
                <section key={a} aria-label={`${AREA_LABEL[a]} 항목`}>
                  <label className="sticky top-0 flex items-center gap-2 border-b border-border bg-surface-container-high px-3 py-1.5 text-xs">
                    <input type="checkbox" className="h-4 w-4 rounded accent-primary" checked={all}
                      onChange={() => setKeys((cur) => { const n = new Set(cur); list.forEach((it) => (all ? n.delete(it.key) : n.add(it.key))); return n; })} />
                    <span className="font-semibold text-foreground">{AREA_LABEL[a]}</span>
                    <span className="tabular-nums text-muted-foreground">{list.filter((it) => keys.has(it.key)).length}/{list.length}</span>
                  </label>
                  <ul className="divide-y divide-border">
                    {list.map((it) => (
                      <li key={it.key}>
                        <label className="flex items-center gap-2 px-3 py-1.5 text-sm hover:bg-secondary/40">
                          <input type="checkbox" className="h-4 w-4 rounded accent-primary" checked={keys.has(it.key)} onChange={() => toggle(it.key)} />
                          <span className="min-w-0 flex-1 truncate" title={it.key}>{it.title}</span>
                          <span className="shrink-0 text-xs text-muted-foreground">{EX_LABEL[it.executor]}</span>
                          <span className="w-48 shrink-0 truncate text-right font-mono text-xs text-muted-foreground" title={it.command}>{it.command}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        </div>
        {error && <p className="px-5 text-sm text-status-critical" role="alert">{error}</p>}
        <DialogFooter className="justify-end">
          {initial && !initial.stage && (
            <button type="button" className={cn(BTN, 'mr-auto text-status-critical')} onClick={remove} disabled={busy}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />삭제
            </button>
          )}
          <button type="button" className={BTN} onClick={onClose} disabled={busy}>취소</button>
          <button type="button" className={BTN_PRIMARY} onClick={save} disabled={!valid || busy}>{initial ? '저장' : '만들기'}</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
