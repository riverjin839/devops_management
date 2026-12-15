// 시트 편집기의 모달 — 셀 서식(Ctrl+1)·메모·조건부 서식·데이터 유효성·이름 관리자·피벗·차트·PEP 데이터.
// 각 대화상자는 값만 모아 onApply 로 넘기고, 시트 변경은 편집기(store)가 한다 — 실행 취소 한 번에 되돌아간다.
import { useEffect, useMemo, useState } from 'react';
import { Loader2, Trash2 } from 'lucide-react';
import type { SheetChart, SheetCheck, SheetCond, SheetName, SheetSource, SheetStyle } from '@/types';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { EmptyState } from '@/components/common';
import { cn } from '@/lib/utils';
import { colName, parseRangeA1, rangeA1, type Range } from './addr';
import { AGGS, CHART_KINDS, COND_KIND, OPS, condLabel, type PivotAgg, type PivotSpec } from './tools';
import { XL_BAR, XL_BLACK, XL_CF_PRESETS, XL_SCALE_HI, XL_SCALE_LO, XL_SCALE_MID, XL_WHITE } from './excelColors';

export const FIELD = 'h-8 w-full rounded-xl border border-border bg-background px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
export const BTN = 'inline-flex h-8 items-center justify-center gap-1 rounded-xl border border-border px-3 text-sm text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';
export const BTN_PRIMARY = 'inline-flex h-8 items-center justify-center gap-1 rounded-xl bg-primary px-3 text-sm text-primary-foreground hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';
const LABEL = 'flex flex-col gap-1 text-xs text-muted-foreground';
const ICON_BTN = 'inline-flex h-7 w-7 items-center justify-center rounded-xl text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

const FORMATS: [string, string][] = [
  ['일반', ''], ['숫자', '#,##0'], ['숫자 (소수 2자리)', '#,##0.00'], ['통화', '₩#,##0'], ['백분율', '0%'],
  ['날짜', 'yyyy-mm-dd'], ['날짜 시간', 'yyyy-mm-dd hh:mm'], ['시간', 'hh:mm:ss'], ['지수', '0.00E+00'], ['텍스트', '@'],
];

// ── 셀 서식(Ctrl+1) ────────────────────────────────────────────────────────────
export function FormatDialog({ open, initial, onClose, onApply }: {
  open: boolean; initial: SheetStyle; onClose: () => void; onApply: (st: Partial<SheetStyle>) => void;
}) {
  const [st, setSt] = useState<SheetStyle>(initial);
  useEffect(() => { if (open) setSt(initial); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (patch: Partial<SheetStyle>) => setSt((s) => ({ ...s, ...patch }));
  const check = (k: 'bold' | 'italic' | 'underline' | 'strike' | 'wrap', label: string) => (
    <label className="flex items-center gap-2 text-sm text-foreground">
      <input type="checkbox" checked={!!st[k]} onChange={(e) => set({ [k]: e.target.checked || undefined })} /> {label}
    </label>
  );
  return (
    <Dialog open={open} onOpenChange={(n) => { if (!n) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>셀 서식</DialogTitle></DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <label className={LABEL}>표시 형식
            <select className={FIELD} value={FORMATS.some(([, f]) => f === (st.fmt ?? '')) ? (st.fmt ?? '') : '__custom'}
              onChange={(e) => set({ fmt: e.target.value === '__custom' ? st.fmt : e.target.value || undefined })}>
              {FORMATS.map(([l, f]) => <option key={l} value={f}>{l}</option>)}
              <option value="__custom">사용자 지정</option>
            </select>
          </label>
          <label className={LABEL}>형식 코드
            <input className={FIELD} value={st.fmt ?? ''} placeholder="#,##0.00" onChange={(e) => set({ fmt: e.target.value || undefined })} />
          </label>
          <label className={LABEL}>가로 맞춤
            <select className={FIELD} value={st.h ?? ''} onChange={(e) => set({ h: (e.target.value || undefined) as SheetStyle['h'] })}>
              <option value="">일반</option><option value="left">왼쪽</option><option value="center">가운데</option><option value="right">오른쪽</option>
            </select>
          </label>
          <label className={LABEL}>세로 맞춤
            <select className={FIELD} value={st.v ?? ''} onChange={(e) => set({ v: (e.target.value || undefined) as SheetStyle['v'] })}>
              <option value="">아래쪽</option><option value="top">위쪽</option><option value="middle">가운데</option>
            </select>
          </label>
          <label className={LABEL}>글꼴 크기
            <input type="number" min={6} max={72} className={FIELD} value={st.size ?? 11}
              onChange={(e) => set({ size: Number(e.target.value) === 11 ? undefined : Math.max(6, Math.min(72, Number(e.target.value) || 11)) })} />
          </label>
          <label className={LABEL}>들여쓰기
            <input type="number" min={0} max={15} className={FIELD} value={st.indent ?? 0}
              onChange={(e) => set({ indent: Number(e.target.value) || undefined })} />
          </label>
          <label className={LABEL}>글꼴 색
            <input type="color" className={cn(FIELD, 'p-1')} value={st.color ?? XL_BLACK} onChange={(e) => set({ color: e.target.value.toUpperCase() })} />
          </label>
          <label className={LABEL}>채우기 색
            <span className="flex gap-1">
              <input type="color" className={cn(FIELD, 'p-1')} value={st.fill ?? XL_WHITE} onChange={(e) => set({ fill: e.target.value.toUpperCase() })} />
              <button type="button" className={BTN} onClick={() => set({ fill: undefined })}>없음</button>
            </span>
          </label>
        </div>
        <div className="flex flex-wrap gap-4 pt-1">
          {check('bold', '굵게')}{check('italic', '기울임꼴')}{check('underline', '밑줄')}{check('strike', '취소선')}{check('wrap', '줄 바꿈')}
        </div>
        <DialogFooter>
          <button type="button" className={BTN} onClick={onClose}>취소</button>
          <button type="button" className={BTN_PRIMARY} onClick={() => {
            const patch: Partial<SheetStyle> = {};
            (['bold', 'italic', 'underline', 'strike', 'wrap', 'fmt', 'h', 'v', 'size', 'indent', 'color', 'fill'] as const).forEach((k) => {
              if (st[k] !== initial[k]) (patch as Record<string, unknown>)[k] = st[k];
            });
            onApply(patch);
            onClose();
          }}>확인</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── 메모 ──────────────────────────────────────────────────────────────────────
export function NoteDialog({ open, at, initial, onClose, onApply }: {
  open: boolean; at: string; initial: string; onClose: () => void; onApply: (text: string) => void;
}) {
  const [text, setText] = useState(initial);
  useEffect(() => { if (open) setText(initial); }, [open, initial]);
  return (
    <Dialog open={open} onOpenChange={(n) => { if (!n) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>메모 · {at}</DialogTitle></DialogHeader>
        <textarea aria-label="메모" autoFocus rows={5} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)}
          className="w-full rounded-xl border border-border bg-background p-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        <DialogFooter>
          <button type="button" className={BTN} onClick={onClose}>취소</button>
          <button type="button" className={BTN_PRIMARY} onClick={() => { onApply(text.trim()); onClose(); }}>확인</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── 조건부 서식 ────────────────────────────────────────────────────────────────
export function CondDialog({ open, range, conds, onClose, onApply }: {
  open: boolean; range: string; conds: SheetCond[]; onClose: () => void; onApply: (conds: SheetCond[]) => void;
}) {
  const [list, setList] = useState<SheetCond[]>(conds);
  const [draft, setDraft] = useState<SheetCond>({ range, kind: 'cell', op: 'gt', a: '' });
  const [preset, setPreset] = useState(0);
  useEffect(() => { if (open) { setList(conds); setDraft({ range, kind: 'cell', op: 'gt', a: '' }); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const bad = !parseRangeA1(draft.range.toUpperCase()) ? '범위가 셀 주소가 아닙니다 (예: B2:B20)'
    : (draft.kind === 'cell' || draft.kind === 'text') && !draft.a ? '값을 넣어 주세요'
      : draft.kind === 'cell' && (draft.op === 'between' || draft.op === 'notbetween') && !draft.b ? '두 번째 값을 넣어 주세요' : null;
  const add = () => {
    const p = XL_CF_PRESETS[preset];
    const rule: SheetCond = { ...draft, range: draft.range.toUpperCase() };
    if (rule.kind === 'scale') Object.assign(rule, { lo: XL_SCALE_LO, mid: XL_SCALE_MID, hi: XL_SCALE_HI });
    else if (rule.kind === 'bar') rule.bar = XL_BAR;
    else { if (p.fill) rule.fill = p.fill; if (p.color) rule.color = p.color; }
    if (rule.kind !== 'cell') { delete rule.op; delete rule.b; }
    if (rule.kind !== 'cell' && rule.kind !== 'text') delete rule.a;
    setList((l) => [...l, rule]);
  };
  return (
    <Dialog open={open} onOpenChange={(n) => { if (!n) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader><DialogTitle>조건부 서식</DialogTitle><DialogDescription>위 규칙이 먼저 적용</DialogDescription></DialogHeader>
        {list.length === 0 ? <EmptyState title="규칙 없음" /> : (
          <div className="max-h-48 overflow-auto rounded-md border border-border">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th className="px-2 py-1 font-medium">범위</th><th className="px-2 py-1 font-medium">규칙</th><th className="px-2 py-1 font-medium">서식</th><th aria-label="동작" />
              </tr></thead>
              <tbody>
                {list.map((c, i) => (
                  <tr key={i} className="border-b border-border last:border-b-0">
                    <td className="px-2 py-1 tabular-nums">{c.range}</td>
                    <td className="px-2 py-1">{condLabel(c)}</td>
                    <td className="px-2 py-1 text-xs text-muted-foreground">{c.fill ?? c.color ?? c.bar ?? (c.kind === 'scale' ? '3색' : '')}</td>
                    <td className="px-1 text-right">
                      <button type="button" className={ICON_BTN} title="규칙 삭제" aria-label="규칙 삭제" onClick={() => setList((l) => l.filter((_, k) => k !== i))}><Trash2 className="h-3.5 w-3.5" /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="grid grid-cols-6 items-end gap-2">
          <label className={cn(LABEL, 'col-span-1')}>범위<input className={FIELD} value={draft.range} onChange={(e) => setDraft({ ...draft, range: e.target.value })} /></label>
          <label className={cn(LABEL, 'col-span-1')}>종류
            <select className={FIELD} value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as SheetCond['kind'] })}>
              {COND_KIND.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
          {draft.kind === 'cell' && (
            <label className={LABEL}>조건
              <select className={FIELD} value={draft.op} onChange={(e) => setDraft({ ...draft, op: e.target.value as SheetCond['op'] })}>
                {OPS.map(([o, l]) => <option key={o} value={o}>{l}</option>)}
              </select>
            </label>
          )}
          {(draft.kind === 'cell' || draft.kind === 'text') && (
            <label className={LABEL}>값<input className={FIELD} value={draft.a ?? ''} onChange={(e) => setDraft({ ...draft, a: e.target.value })} /></label>
          )}
          {draft.kind === 'cell' && (draft.op === 'between' || draft.op === 'notbetween') && (
            <label className={LABEL}>~<input className={FIELD} value={draft.b ?? ''} onChange={(e) => setDraft({ ...draft, b: e.target.value })} /></label>
          )}
          {(draft.kind === 'cell' || draft.kind === 'text' || draft.kind === 'dup') && (
            <label className={cn(LABEL, 'col-span-2')}>서식
              <select className={FIELD} value={preset} onChange={(e) => setPreset(Number(e.target.value))}>
                {XL_CF_PRESETS.map((p, i) => <option key={p.label} value={i}>{p.label}</option>)}
              </select>
            </label>
          )}
          <button type="button" className={BTN} disabled={!!bad} title={bad ?? '규칙 추가'} onClick={add}>추가</button>
        </div>
        {bad && <p className="text-xs text-muted-foreground">{bad}</p>}
        <DialogFooter>
          <button type="button" className={BTN} onClick={onClose}>취소</button>
          <button type="button" className={BTN_PRIMARY} onClick={() => { onApply(list); onClose(); }}>확인</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── 데이터 유효성(목록) ─────────────────────────────────────────────────────────
export function CheckDialog({ open, range, current, onClose, onApply }: {
  open: boolean; range: string; current: SheetCheck | undefined; onClose: () => void; onApply: (c: SheetCheck | null) => void;
}) {
  const [items, setItems] = useState('');
  const [source, setSource] = useState('');
  const [strict, setStrict] = useState(true);
  useEffect(() => {
    if (!open) return;
    setItems(current?.items.join(', ') ?? '');
    setSource(current?.source ?? '');
    setStrict(current?.strict ?? true);
  }, [open, current]);
  const list = items.split(',').map((s) => s.trim()).filter(Boolean);
  return (
    <Dialog open={open} onOpenChange={(n) => { if (!n) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>데이터 유효성 · {current?.range ?? range}</DialogTitle></DialogHeader>
        <label className={LABEL}>목록 (쉼표로 구분)<input className={FIELD} value={items} placeholder="정상, 경고, 위험" onChange={(e) => setItems(e.target.value)} /></label>
        <label className={LABEL}>또는 원본 범위<input className={FIELD} value={source} placeholder="목록!A1:A10" onChange={(e) => setSource(e.target.value)} /></label>
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input type="checkbox" checked={strict} onChange={(e) => setStrict(e.target.checked)} /> 목록 밖 값 거부
        </label>
        <DialogFooter>
          {current && <button type="button" className={BTN} onClick={() => { onApply(null); onClose(); }}>모두 지우기</button>}
          <button type="button" className={BTN} onClick={onClose}>취소</button>
          <button type="button" className={BTN_PRIMARY} disabled={!list.length && !source.trim()}
            onClick={() => { onApply({ range: current?.range ?? range, kind: 'list', items: list, source: source.trim() || undefined, strict }); onClose(); }}>확인</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── 이름 관리자 ─────────────────────────────────────────────────────────────────
const NAME_RE = /^[A-Za-z_ㄱ-힣][A-Za-z0-9_.ㄱ-힣]{0,254}$/;
const LOOKS_LIKE_CELL = /^[A-Za-z]{1,3}\d+$/;

export function NamesDialog({ open, names, suggestRef, onClose, onApply }: {
  open: boolean; names: SheetName[]; suggestRef: string; onClose: () => void; onApply: (n: SheetName[]) => void;
}) {
  const [list, setList] = useState(names);
  const [name, setName] = useState('');
  const [ref, setRef] = useState(suggestRef);
  useEffect(() => { if (open) { setList(names); setName(''); setRef(suggestRef); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const bad = !name ? null : !NAME_RE.test(name) || LOOKS_LIKE_CELL.test(name) ? '이름은 글자로 시작하고 셀 주소(A1)와 달라야 합니다'
    : list.some((n) => n.name.toLowerCase() === name.toLowerCase()) ? '이미 있는 이름입니다' : !ref.trim() ? '참조 범위를 넣어 주세요' : null;
  return (
    <Dialog open={open} onOpenChange={(n) => { if (!n) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>이름 관리자</DialogTitle></DialogHeader>
        {list.length === 0 ? <EmptyState title="정의된 이름 없음" /> : (
          <div className="max-h-56 overflow-auto rounded-md border border-border">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th className="px-2 py-1 font-medium">이름</th><th className="px-2 py-1 font-medium">참조 대상</th><th aria-label="동작" />
              </tr></thead>
              <tbody>
                {list.map((n) => (
                  <tr key={n.name} className="border-b border-border last:border-b-0">
                    <td className="px-2 py-1">{n.name}</td>
                    <td className="px-2 py-1 text-muted-foreground">={n.ref}</td>
                    <td className="px-1 text-right">
                      <button type="button" className={ICON_BTN} title="이름 삭제" aria-label={`${n.name} 삭제`} onClick={() => setList((l) => l.filter((x) => x !== n))}><Trash2 className="h-3.5 w-3.5" /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="grid grid-cols-[1fr_1.4fr_auto] items-end gap-2">
          <label className={LABEL}>이름<input className={FIELD} value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label className={LABEL}>참조 대상<input className={FIELD} value={ref} onChange={(e) => setRef(e.target.value)} /></label>
          <button type="button" className={BTN} disabled={!name || !!bad}
            onClick={() => { setList((l) => [...l, { name, ref: ref.replace(/^=/, '').trim() }]); setName(''); }}>추가</button>
        </div>
        {bad && <p className="text-xs text-status-critical">{bad}</p>}
        <DialogFooter>
          <button type="button" className={BTN} onClick={onClose}>취소</button>
          <button type="button" className={BTN_PRIMARY} onClick={() => { onApply(list); onClose(); }}>확인</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── 피벗 ───────────────────────────────────────────────────────────────────────
export function PivotDialog({ open, range, headers, onClose, onApply }: {
  open: boolean; range: Range; headers: string[]; onClose: () => void; onApply: (spec: PivotSpec) => void;
}) {
  const [spec, setSpec] = useState<PivotSpec>({ rows: 0, cols: null, value: Math.min(1, headers.length - 1), agg: 'sum' });
  useEffect(() => { if (open) setSpec({ rows: 0, cols: null, value: Math.min(1, Math.max(0, headers.length - 1)), agg: 'sum' }); }, [open, headers.length]);
  const opts = headers.map((h, i) => <option key={`${h}${i}`} value={i}>{h || colName(range.c0 + i)}</option>);
  return (
    <Dialog open={open} onOpenChange={(n) => { if (!n) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>피벗 테이블</DialogTitle><DialogDescription>{rangeA1(range)} · 새 시트</DialogDescription></DialogHeader>
        {headers.length < 2 ? <EmptyState title="머리글 행이 있는 두 열 이상을 선택하세요" /> : (
          <div className="grid grid-cols-2 gap-3">
            <label className={LABEL}>행<select className={FIELD} value={spec.rows} onChange={(e) => setSpec({ ...spec, rows: Number(e.target.value) })}>{opts}</select></label>
            <label className={LABEL}>열
              <select className={FIELD} value={spec.cols ?? ''} onChange={(e) => setSpec({ ...spec, cols: e.target.value === '' ? null : Number(e.target.value) })}>
                <option value="">(없음)</option>{opts}
              </select>
            </label>
            <label className={LABEL}>값<select className={FIELD} value={spec.value} onChange={(e) => setSpec({ ...spec, value: Number(e.target.value) })}>{opts}</select></label>
            <label className={LABEL}>계산
              <select className={FIELD} value={spec.agg} onChange={(e) => setSpec({ ...spec, agg: e.target.value as PivotAgg })}>
                {AGGS.map(([a, l]) => <option key={a} value={a}>{l}</option>)}
              </select>
            </label>
          </div>
        )}
        <DialogFooter>
          <button type="button" className={BTN} onClick={onClose}>취소</button>
          <button type="button" className={BTN_PRIMARY} disabled={headers.length < 2} onClick={() => { onApply(spec); onClose(); }}>만들기</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── 차트 삽입 ──────────────────────────────────────────────────────────────────
export function ChartDialog({ open, range, onClose, onApply }: {
  open: boolean; range: string; onClose: () => void; onApply: (c: { kind: SheetChart['kind']; title: string; range: string }) => void;
}) {
  const [kind, setKind] = useState<SheetChart['kind']>('col');
  const [title, setTitle] = useState('');
  const [rg, setRg] = useState(range);
  useEffect(() => { if (open) { setRg(range); setTitle(''); } }, [open, range]);
  const ok = !!parseRangeA1(rg.toUpperCase());
  return (
    <Dialog open={open} onOpenChange={(n) => { if (!n) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>차트 삽입</DialogTitle></DialogHeader>
        <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="차트 종류">
          {CHART_KINDS.map(([k, l]) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)}
              className={cn(BTN, kind === k && 'border-primary text-primary')}>{l}</button>
          ))}
        </div>
        <label className={LABEL}>데이터 범위<input className={FIELD} value={rg} onChange={(e) => setRg(e.target.value)} /></label>
        <label className={LABEL}>제목<input className={FIELD} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} /></label>
        <DialogFooter>
          <button type="button" className={BTN} onClick={onClose}>취소</button>
          <button type="button" className={BTN_PRIMARY} disabled={!ok} title={ok ? undefined : '범위가 셀 주소가 아닙니다'}
            onClick={() => { onApply({ kind, title: title.trim(), range: rg.toUpperCase() }); onClose(); }}>삽입</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── PEP 데이터 가져오기 ─────────────────────────────────────────────────────────
const SOURCES: [string, string][] = [['clusters', '클러스터 목록'], ['nodes', '노드 목록']];

export function PepDataDialog({ open, onClose, load, onApply }: {
  open: boolean; onClose: () => void; load: (kind: string) => Promise<SheetSource>; onApply: (s: SheetSource) => void;
}) {
  const [kind, setKind] = useState('clusters');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<SheetSource | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (open) { setPreview(null); setError(null); } }, [open]);
  useEffect(() => {
    if (!open) return;
    let live = true;
    setBusy(true);
    setError(null);
    load(kind).then((s) => { if (live) setPreview(s); }).catch((e: Error) => { if (live) { setPreview(null); setError(e.message); } })
      .finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, [open, kind, load]);
  const shown = useMemo(() => preview?.rows.slice(0, 8) ?? [], [preview]);
  return (
    <Dialog open={open} onOpenChange={(n) => { if (!n) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader><DialogTitle>PEP 데이터</DialogTitle><DialogDescription>새 시트로 가져오기 · 읽기 전용 사본</DialogDescription></DialogHeader>
        <div className="flex gap-1.5" role="radiogroup" aria-label="데이터">
          {SOURCES.map(([k, l]) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)} className={cn(BTN, kind === k && 'border-primary text-primary')}>{l}</button>
          ))}
        </div>
        {busy ? <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="읽는 중" /></div>
          : error ? <p className="text-sm text-status-critical">{error}</p>
            : preview && preview.rows.length === 0 ? <EmptyState title="볼 수 있는 행 없음" />
              : preview && (
                <div className="max-h-64 overflow-auto rounded-md border border-border">
                  <table className="w-full text-xs">
                    <thead><tr className="border-b border-border text-left text-muted-foreground">{preview.columns.map((c) => <th key={c} className="px-2 py-1 font-medium">{c}</th>)}</tr></thead>
                    <tbody>
                      {shown.map((row, i) => (
                              <tr key={i} className="border-b border-border last:border-b-0">{row.map((v, j) => <td key={preview.columns[j]} className="px-2 py-1">{v === null ? '' : String(v)}</td>)}</tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="px-2 py-1 text-xs text-muted-foreground">{preview.rows.length.toLocaleString()}행{preview.truncated ? ' (잘림)' : ''}</p>
                </div>
              )}
        <DialogFooter>
          <button type="button" className={BTN} onClick={onClose}>취소</button>
          <button type="button" className={BTN_PRIMARY} disabled={!preview || busy} onClick={() => { if (preview) onApply(preview); onClose(); }}>새 시트로</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
