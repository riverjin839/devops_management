// 노드가 보낸 원문 — 메트릭이 읽는 줄만 보이고, 「전체」 로 나머지를 편다. `onPick` 을 주면 숫자를 눌러 꺼낼 값으로 넣는다.
import { useState } from 'react';
import type { NodeMetricField, NodeMetricRawItem } from '@/types';

/** 누른 숫자를 다시 찾을 조건 — 그 줄이 처음으로 맞는 가장 짧은 줄 머리와 몇 번째 값인지. */
function locate(lines: string[], lineNo: number, word: number): NodeMetricField {
  const text = lines[lineNo];
  let line = '';
  if (lineNo > 0 || word > 1) {
    for (const m of text.matchAll(/\S+\s*/g)) {
      line = text.slice(0, m.index + m[0].length);
      if (lines.findIndex((l) => l.startsWith(line)) === lineNo) break;
    }
    // 줄 머리에 값 자체가 들어가면(값은 매번 바뀐다) 첫 줄 조건으로 둔다
    if (lineNo === 0 && /^[\d.]/.test(text)) line = '';
  }
  const label = word > 1 ? /[a-z][a-z0-9_]*/.exec(text.split(/\s+/)[0].toLowerCase().split('.').pop() ?? '')?.[0] : undefined;
  return { name: (label ?? 'value').slice(0, 32), line: line.replace(/\s+$/, ' '), word, sep: '' };
}

const matched = (lines: string[], f: NodeMetricField) => (f.word === 0
  ? lines.flatMap((l, n) => (l.startsWith(f.line) ? [n] : []))
  : [lines.findIndex((l) => l.startsWith(f.line))]);

export function RawText({ items, fields, perLine, onPick }: {
  items: NodeMetricRawItem[];
  fields: NodeMetricField[];
  /** 줄마다 값을 내는 메트릭 — 모든 줄을 읽고, 누른 숫자는 줄 머리 없이 번째만 넣는다. */
  perLine?: boolean;
  onPick?: (f: NodeMetricField) => void;
}) {
  const [target, setTarget] = useState('');
  const [all, setAll] = useState(false);
  const item = items.find((i) => i.target === target) ?? items[0];
  if (!item) return null;
  const lines = (item.raw ?? '').replace(/\n$/, '').split('\n');
  const used = new Set(perLine ? lines.keys() : fields.flatMap((f) => matched(lines, f)));
  const partial = !all && used.size > 0 && !used.has(-1) && lines.length > used.size;
  return (
    <div className="space-y-1">
      {items.length > 1 && (
        <select className="h-7 max-w-full rounded-xl border border-border bg-background px-2 text-xs" aria-label="대상" value={item.target}
          onChange={(e) => setTarget(e.target.value)}>
          {items.map((i) => <option key={i.target} value={i.target}>{i.instance || i.target}</option>)}
        </select>
      )}
      {item.raw == null ? <p className="text-sm text-status-warning">{item.error}</p> : !item.raw ? <p className="text-sm text-muted-foreground">해당 없음</p> : (
        <pre className="max-h-56 overflow-auto rounded-xl border border-border bg-background p-2 font-mono text-xs leading-5">
          {lines.map((l, n) => {
            if (partial && !used.has(n)) return null;
            let word = 0;
            return (
              <div key={n} className={used.has(n) ? 'text-foreground' : 'text-muted-foreground'}>
                {onPick ? l.split(/(\s+)/).map((t, i) => {
                  if (!t.trim()) return t;
                  word += 1;
                  const at = word;
                  return /^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(t)
                    ? <button key={i} type="button" className="rounded underline decoration-dotted underline-offset-2 hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        title={`${at}번째 값 꺼내기`} onClick={() => onPick(perLine ? { name: 'value', line: '', word: at, sep: '' } : locate(lines, n, at))}>{t}</button>
                    : t;
                }) : l || ' '}
              </div>
            );
          })}
        </pre>
      )}
      {item.raw != null && used.size > 0 && !used.has(-1) && lines.length > used.size && (
        <button type="button" className="text-xs text-primary hover:underline" onClick={() => setAll((v) => !v)} aria-expanded={all}>
          {all ? '읽는 줄만' : `전체 ${lines.length}줄`}
        </button>
      )}
    </div>
  );
}
