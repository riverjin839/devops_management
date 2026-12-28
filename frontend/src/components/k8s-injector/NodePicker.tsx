// 노드 고르기 — 수백 대에서 원하는 노드만: 이름·패턴·목록 붙여넣기, 역할·상태·라벨 거르기, 검색 결과 전체 선택, Shift 구간 선택.
import { useMemo, useRef, useState } from 'react';
import { TableVirtuoso } from 'react-virtuoso';
import { EmptyState, ErrorState, LoadingState } from '@/components/common';
import { BTN, BTN_PRIMARY, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { fieldClass } from '@/components/ui/input';
import { useInjectorNodes } from '@/hooks/useInjector';
import { cn, formatNumber } from '@/lib/utils';
import type { InjectorNode } from '@/types';
import { ROLE_LABEL } from './injectorMeta';

const SELECT = cn(fieldClass, 'h-8 max-w-56 px-2');
const glob = (token: string) =>
  new RegExp(`^${token.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i');

/** 한 단어 = 부분 일치(`*`·`?` 가 있으면 패턴), 여러 이름 = 그 노드만(없는 이름은 따로 알린다). */
function search(nodes: InjectorNode[], query: string): { match: (n: InjectorNode) => boolean; missing: string[] } {
  const tokens = query.split(/[\s,]+/).filter(Boolean);
  if (!tokens.length) return { match: () => true, missing: [] };
  if (tokens.length === 1 && !/[*?]/.test(tokens[0])) {
    const q = tokens[0].toLowerCase();
    return { match: (n) => n.name.toLowerCase().includes(q), missing: [] };
  }
  const patterns = tokens.map(glob);
  return {
    match: (n) => patterns.some((p) => p.test(n.name)),
    missing: tokens.filter((_, i) => !nodes.some((n) => patterns[i].test(n.name))),
  };
}

export function NodePicker({ clusterId, initial, onClose, onApply }: {
  clusterId: string; initial: string[]; onClose: () => void; onApply: (names: string[]) => void;
}) {
  const q = useInjectorNodes(clusterId);
  const nodes = useMemo(() => q.data ?? [], [q.data]);
  const [picked, setPicked] = useState(() => new Set(initial));
  const [query, setQuery] = useState('');
  const [role, setRole] = useState('');
  const [state, setState] = useState('');
  const [label, setLabel] = useState('');
  const [onlyPicked, setOnlyPicked] = useState(false);
  const last = useRef<number | null>(null);

  // 여러 노드가 함께 가진 라벨만 거르기 후보로 — 노드마다 다른 값(hostname 등)은 뺀다.
  const labels = useMemo(() => {
    const count = new Map<string, number>();
    nodes.forEach((n) => n.labels.forEach((l) => count.set(l, (count.get(l) ?? 0) + 1)));
    return [...count].filter(([, c]) => c > 1 && c < nodes.length).map(([l]) => l).sort();
  }, [nodes]);
  const { match, missing } = useMemo(() => search(nodes, query), [nodes, query]);
  const shown = nodes.filter((n) => match(n) && (!role || n.role === role) && (!state || String(n.ready) === state)
    && (!label || n.labels.includes(label)) && (!onlyPicked || picked.has(n.name)));
  const on = shown.filter((n) => picked.has(n.name)).length;
  // 클러스터에서 사라진 고른 노드 — 지우지 않으면 실행이 막힌다.
  const gone = q.data ? initial.filter((name) => picked.has(name) && !nodes.some((n) => n.name === name)) : [];

  const set = (names: string[], value: boolean) => setPicked((cur) => {
    const next = new Set(cur);
    names.forEach((n) => (value ? next.add(n) : next.delete(n)));
    return next;
  });
  const toggle = (index: number, shift: boolean) => {
    const value = !picked.has(shown[index].name);
    if (shift && last.current !== null) {
      const [a, b] = [index, last.current].sort((x, y) => x - y);
      set(shown.slice(a, b + 1).map((n) => n.name), value);
    } else set([shown[index].name], value);
    last.current = index;
  };
  const reset = <T,>(setter: (v: T) => void) => (v: T) => { last.current = null; setter(v); };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>노드 고르기</DialogTitle>
          <DialogDescription className="sr-only">작업을 실행할 노드를 고릅니다</DialogDescription>
        </DialogHeader>
        <div className="space-y-2 px-5 pb-3">
          <textarea className={cn(fieldClass, 'w-full resize-none px-2.5 py-1.5')} rows={Math.min(4, query.split('\n').length)} value={query} autoFocus
            onChange={(e) => reset(setQuery)(e.target.value)} placeholder="이름 · wk-1* · 목록 붙여넣기" aria-label="노드 검색"
            title="한 단어는 부분 일치, * ? 는 패턴, 여러 이름을 붙여넣으면 그 노드만" />
          <div className="flex flex-wrap items-center gap-2">
            <select className={SELECT} value={role} onChange={(e) => reset(setRole)(e.target.value)} aria-label="역할">
              <option value="">역할</option><option value="control-plane">{ROLE_LABEL['control-plane']}</option><option value="worker">{ROLE_LABEL.worker}</option>
            </select>
            <select className={SELECT} value={state} onChange={(e) => reset(setState)(e.target.value)} aria-label="상태">
              <option value="">상태</option><option value="true">Ready</option><option value="false">NotReady</option>
            </select>
            <select className={SELECT} value={label} onChange={(e) => reset(setLabel)(e.target.value)} aria-label="라벨">
              <option value="">라벨</option>{labels.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
            <label className="flex items-center gap-1.5 text-sm">
              <input type="checkbox" className="h-4 w-4 accent-primary" checked={onlyPicked} onChange={(e) => reset(setOnlyPicked)(e.target.checked)} />선택만
            </label>
            <span className="ml-auto text-xs tabular-nums text-muted-foreground">검색 {formatNumber(shown.length)}</span>
          </div>
          {missing.length > 0 && <p className="text-sm text-status-critical" role="alert">없는 노드 {formatNumber(missing.length)}: {missing.slice(0, 10).join(', ')}</p>}
          {gone.length > 0 && (
            <p className="flex items-center gap-2 text-sm text-status-critical" role="alert">
              사라진 노드 {formatNumber(gone.length)}: {gone.slice(0, 5).join(', ')}
              <button type="button" className={BTN} onClick={() => set(gone, false)}>빼기</button>
            </p>
          )}
          {q.isLoading ? <LoadingState /> : q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} />
            : !shown.length ? <EmptyState title="일치하는 노드 없음" />
            : (
              <TableVirtuoso
                style={{ height: 'min(360px, 45vh)' }}
                data={shown}
                components={{ Table: (props) => <table {...props} className="w-full" /> }}
                fixedHeaderContent={() => (
                  <tr>
                    <th className={cn(SHEET_TH, 'w-10')}>
                      <input type="checkbox" className="h-4 w-4 accent-primary" aria-label="검색 결과 전체 선택" title="검색 결과 전체"
                        checked={on > 0 && on === shown.length} ref={(el) => { if (el) el.indeterminate = on > 0 && on < shown.length; }}
                        onChange={(e) => set(shown.map((n) => n.name), e.target.checked)} />
                    </th>
                    <th className={SHEET_TH} title="Shift+클릭: 구간 선택">노드</th><th className={SHEET_TH}>역할</th><th className={SHEET_TH}>IP</th><th className={SHEET_TH}>상태</th>
                  </tr>
                )}
                itemContent={(i, n) => (
                  <>
                    <td className={SHEET_TD}>
                      <input type="checkbox" className="h-4 w-4 accent-primary" checked={picked.has(n.name)} aria-label={n.name}
                        onChange={() => undefined} onClick={(e) => toggle(i, e.shiftKey)} />
                    </td>
                    <td className={cn(SHEET_TD, 'cursor-pointer select-none font-semibold')} onClick={(e) => toggle(i, e.shiftKey)}>{n.name}</td>
                    <td className={SHEET_TD}>{ROLE_LABEL[n.role]}</td>
                    <td className={cn(SHEET_TD, 'tabular-nums')}>{n.ip}</td>
                    <td className={cn(SHEET_TD, n.ready ? 'text-muted-foreground' : 'text-status-critical')}>{n.ready ? 'Ready' : 'NotReady'}</td>
                  </>
                )}
              />
            )}
        </div>
        <DialogFooter className="justify-end">
          <span className="mr-auto self-center text-sm font-semibold tabular-nums">선택 {formatNumber(picked.size)}</span>
          <button type="button" className={BTN} onClick={() => setPicked(new Set())}>모두 해제</button>
          <button type="button" className={BTN} onClick={onClose}>취소</button>
          <button type="button" className={BTN_PRIMARY} disabled={!picked.size} onClick={() => { onApply([...picked].sort()); onClose(); }}>적용</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
