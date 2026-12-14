// 점검 종류 만들기·고치기 대화상자 — 이름·설명 + 항목 풀(Day 0~3 × 클러스터·노드)에서 항목을 골라 묶는다.
// 저장하면 `lifecycle_kinds` 행이 되고, 같은 판정 엔진으로 실행된다(단계 전환 게이트와 무관).
import { useMemo, useState } from 'react';
import { Boxes, Search, Server, Trash2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn, formatApiError } from '@/lib/utils';
import { InfoHint } from '@/components/common/InfoHint';
import { useDeleteLifecycleKind, useSaveLifecycleKind } from '@/hooks/useLifecycle';
import type { LifecycleCheck, LifecycleKind } from '@/types';
import { NODE_MODE_LABEL, STAGES, STAGE_META } from '@/components/manager/lifecycle/meta';
import { BTN, BTN_PRIMARY } from '@/components/manager/shared';

const INPUT = 'w-full rounded-xl border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary';

export function KindDialog({ open, initial, checks, onClose, onSaved, onDeleted }: {
  open: boolean;
  initial: LifecycleKind | null;
  checks: LifecycleCheck[];
  onClose: () => void;
  onSaved: (k: LifecycleKind) => void;
  onDeleted: (id: string) => void;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [label, setLabel] = useState(initial?.label ?? '');
  const [hint, setHint] = useState(initial?.hint ?? '');
  const [keys, setKeys] = useState<Set<string>>(new Set(initial?.checkKeys ?? []));
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);
  const saveM = useSaveLifecycleKind();
  const delM = useDeleteLifecycleKind();
  const pool = useMemo(() => checks.filter((c) => c.enabled), [checks]);
  const filtered = useMemo(() => pool.filter((c) => !q || c.title.includes(q) || c.fact.includes(q)), [pool, q]);
  const toggle = (k: string) => setKeys((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const busy = saveM.isPending || delM.isPending;
  const valid = name.trim().length > 0 && keys.size > 0;

  const save = () => {
    if (!valid || busy) return;
    setError(null);
    saveM.mutate({
      id: initial?.id,
      body: {
        name: name.trim(), label: (label.trim() || name.trim()).slice(0, 6), hint: hint.trim(),
        checkKeys: pool.filter((c) => keys.has(c.key)).map((c) => c.key),
      },
    }, { onSuccess: onSaved, onError: (e) => setError(formatApiError(e)) });
  };
  const remove = () => {
    if (!initial || busy) return;
    setError(null);
    delM.mutate(initial.id, { onSuccess: () => onDeleted(initial.id), onError: (e) => setError(formatApiError(e)) });
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-1.5">
            {initial ? '점검 종류 고치기' : '점검 종류 만들기'}
            <InfoHint label="점검 종류" text="Day 0~3 의 클러스터·노드 항목 중 필요한 것만 묶어 새 점검 종류로 실행합니다." />
          </DialogTitle>
          <DialogDescription className="sr-only">Day 0~3 항목을 골라 점검 종류로 저장</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 px-5 pb-3">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_140px]">
          <label className="text-sm">
            <span className="mb-1 block text-muted-foreground">이름</span>
            <input className={INPUT} value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 분기 보안 점검" />
          </label>
          <label className="text-sm">
            <span className="mb-1 flex items-center gap-1 text-muted-foreground">짧은 표시<InfoHint label="짧은 표시" text="좌측 목록에 보이는 6자 이내 이름. 비우면 이름 앞 6자." /></span>
            <input className={INPUT} value={label} maxLength={6} onChange={(e) => setLabel(e.target.value)} placeholder="예: 보안" />
          </label>
        </div>
        <label className="text-sm">
          <span className="mb-1 flex items-center gap-1 text-muted-foreground">설명<InfoHint label="설명" text="언제·왜 실행하는지 — 종류 버튼에 마우스를 올리면 보입니다." /></span>
          <input className={INPUT} value={hint} onChange={(e) => setHint(e.target.value)} />
        </label>
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground">검사</span>
          <span className="text-xs tabular-nums text-muted-foreground">{keys.size}개 선택</span>
          <label className="relative ml-auto w-56">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input className={cn(INPUT, 'py-1.5 pl-8')} value={q} onChange={(e) => setQ(e.target.value)} placeholder="검사 이름·사실 검색" aria-label="검사 검색" />
          </label>
        </div>
        <div className="max-h-[46vh] overflow-y-auto rounded-md border border-border">
          {STAGES.map((s) => {
            const list = filtered.filter((c) => c.stage === s);
            if (list.length === 0) return null;
            const all = list.every((c) => keys.has(c.key));
            return (
              <section key={s} aria-label={`${STAGE_META[s].label} 검사`}>
                <label className="sticky top-0 flex items-center gap-2 border-b border-border bg-surface-container-high px-3 py-1.5 text-xs">
                  <input type="checkbox" className="h-4 w-4 rounded accent-primary" checked={all}
                    onChange={() => setKeys((cur) => { const n = new Set(cur); list.forEach((c) => (all ? n.delete(c.key) : n.add(c.key))); return n; })} />
                  <span className="font-semibold text-foreground">{STAGE_META[s].label} {STAGE_META[s].name}</span>
                  <span className="tabular-nums text-muted-foreground">{list.filter((c) => keys.has(c.key)).length}/{list.length}</span>
                </label>
                <ul className="divide-y divide-border">
                  {list.map((c) => (
                    <li key={c.key}>
                      <label className="flex items-center gap-2 px-3 py-1.5 text-sm hover:bg-secondary/40">
                        <input type="checkbox" className="h-4 w-4 rounded accent-primary" checked={keys.has(c.key)} onChange={() => toggle(c.key)} />
                        {c.target === 'node'
                          ? <Server className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label="노드 검사" />
                          : <Boxes className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label="클러스터 검사" />}
                        <span className="min-w-0 flex-1 truncate">{c.title}</span>
                        {c.nodeMode && <span className="shrink-0 rounded border border-border px-1 text-xs text-muted-foreground">{NODE_MODE_LABEL[c.nodeMode]}</span>}
                        <span className="w-48 shrink-0 truncate text-right font-mono text-xs text-muted-foreground" title={c.fact}>{c.fact}</span>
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
          {initial && (
            <button type="button" className={cn(BTN, 'mr-auto text-status-critical')} onClick={remove} disabled={busy}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />삭제
            </button>
          )}
          <button type="button" className={BTN} onClick={onClose} disabled={busy}>취소</button>
          <button type="button" className={BTN_PRIMARY} onClick={save} disabled={!valid || busy}
            title={valid ? undefined : '이름과 항목 하나 이상이 필요합니다'}>{initial ? '저장' : '만들기'}</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
