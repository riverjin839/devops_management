import { useId, useState } from 'react';
import { X, Check } from 'lucide-react';
import { useModalA11y } from '@/components/common';
import { fieldClass } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { NODE_COLORS } from './palette';
import { NODE_SHAPES, BORDER_OPTIONS, SIZE_OPTIONS } from './layout';
import type { NodeShape, NodeBorderStyle, NodeSize } from './layout';
import { renderNodeShape } from './renderNodeShape';

// ── Node Editor ──────────────────────────────────────────────────────────────
export interface NodeEditorValue {
  label: string;
  note: string;
  color: string;
  shape: NodeShape;
  borderStyle: NodeBorderStyle;
  size: NodeSize;
}

interface NodeEditorProps {
  initial: NodeEditorValue | null;
  onSave: (value: NodeEditorValue) => void;
  onClose: () => void;
  title: string;
  /** true = 저장 요청 중 — 저장 버튼을 잠그고 Escape·배경 클릭으로 닫히지 않는다. */
  busy?: boolean;
}

const chipClass = (active: boolean) =>
  `rounded-xl border ${active ? 'border-primary bg-primary/10' : 'border-border hover:bg-secondary'}`;

export function NodeEditor({ initial, onSave, onClose, title, busy = false }: NodeEditorProps) {
  const [label, setLabel] = useState(initial?.label ?? '');
  const [note, setNote] = useState(initial?.note ?? '');
  const [color, setColor] = useState(initial?.color ?? '');
  const [shape, setShape] = useState<NodeShape>(initial?.shape ?? 'rounded');
  const [borderStyle, setBorderStyle] = useState<NodeBorderStyle>(initial?.borderStyle ?? 'solid');
  const [size, setSize] = useState<NodeSize>(initial?.size ?? 'md');

  const fid = useId();
  const f = (k: string) => `${fid}-${k}`;
  const dismiss = () => { if (!busy) onClose(); };
  const dialogRef = useModalA11y(true, dismiss);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim() || busy) return;
    onSave({
      label: label.trim(),
      note: note.trim(),
      color,
      shape,
      borderStyle,
      size,
    });
  };

  const inputClass = cn(fieldClass, 'w-full h-8 px-3 text-sm');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={dismiss} />
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={f('title')} className="relative bg-card border border-border rounded-md p-5 w-full max-w-lg shadow-card max-h-[88vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h3 id={f('title')} className="text-sm font-semibold">{title}</h3>
          <button type="button" onClick={onClose} className="p-1.5 hover:bg-secondary rounded-xl text-muted-foreground hover:text-foreground transition-colors" title="닫기" aria-label="닫기">
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label htmlFor={f('label')} className="block text-sm font-medium text-muted-foreground mb-1">노드 이름 *</label>
            <input id={f('label')} type="text" value={label} onChange={(e) => setLabel(e.target.value)}
              placeholder="노드 이름을 입력하세요" className={inputClass} autoFocus required />
          </div>
          <div>
            <label htmlFor={f('note')} className="block text-sm font-medium text-muted-foreground mb-1">메모 (선택 — 비우면 삭제)</label>
            <textarea id={f('note')} value={note} onChange={(e) => setNote(e.target.value)}
              placeholder="부연 설명이나 메모" rows={3} className={cn(inputClass, 'h-auto py-2', 'resize-none')} />
          </div>
          <div role="group" aria-labelledby={f('color')}>
            <p id={f('color')} className="block text-sm font-medium text-muted-foreground mb-1">색상</p>
            <div className="grid grid-cols-5 gap-2">
              {NODE_COLORS.map((c) => (
                <button
                  key={`${c.label}-${c.value}`}
                  type="button"
                  onClick={() => setColor(c.value)}
                  aria-label={c.label}
                  aria-pressed={color === c.value}
                  className={`w-5 h-5 rounded-full border-2 transition-colors ${c.value ? '' : 'bg-muted-foreground'} ${
                    color === c.value ? 'border-foreground' : 'border-transparent opacity-75 hover:opacity-100'
                  }`}
                  style={c.value ? { backgroundColor: c.value } : undefined}
                  title={c.label}
                />
              ))}
            </div>
            <div className="mt-2 flex items-center gap-2">
              <label htmlFor={f('custom')} className="text-sm text-muted-foreground">직접 고르기</label>
              <input id={f('custom')} type="color" value={color || '#6366f1'} onChange={(e) => setColor(e.target.value)} className="w-10 h-6 bg-transparent rounded-xl" />
              <button type="button" onClick={() => setColor('')} aria-pressed={color === ''} className="inline-flex items-center h-7 text-sm px-2 border border-border rounded-xl hover:bg-secondary">기본</button>
            </div>
          </div>

          <div role="group" aria-labelledby={f('shape')}>
            <p id={f('shape')} className="block text-sm font-medium text-muted-foreground mb-1">모양</p>
            <div className="grid grid-cols-4 gap-2">
              {NODE_SHAPES.map((s) => (
                <button
                  key={s.value}
                  type="button"
                  onClick={() => setShape(s.value)}
                  aria-pressed={shape === s.value}
                  className={`p-2 flex flex-col items-center gap-1 text-xs ${chipClass(shape === s.value)}`}
                >
                  <svg width="42" height="24" viewBox="0 0 42 24" aria-hidden="true">
                    <g transform="translate(1,1)">
                      {renderNodeShape(s.value, 40, 22, 'hsl(var(--primary) / 0.15)', 'hsl(var(--primary))', 1.2)}
                    </g>
                  </svg>
                  <span>{s.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div role="group" aria-labelledby={f('border')}>
              <p id={f('border')} className="block text-sm font-medium text-muted-foreground mb-1">테두리</p>
              <div className="flex gap-1">
                {BORDER_OPTIONS.map((b) => (
                  <button key={b.value} type="button" onClick={() => setBorderStyle(b.value)} aria-pressed={borderStyle === b.value}
                    className={`flex-1 px-2 py-1.5 text-sm ${chipClass(borderStyle === b.value)}`}>
                    {b.label}
                  </button>
                ))}
              </div>
            </div>
            <div role="group" aria-labelledby={f('size')}>
              <p id={f('size')} className="block text-sm font-medium text-muted-foreground mb-1">크기</p>
              <div className="flex gap-1">
                {SIZE_OPTIONS.map((o) => (
                  <button key={o.value} type="button" onClick={() => setSize(o.value)} aria-pressed={size === o.value}
                    className={`flex-1 px-2 py-1.5 text-sm ${chipClass(size === o.value)}`}>
                    {o.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose}
              className="inline-flex items-center h-8 px-3.5 text-sm font-medium bg-secondary hover:bg-secondary/80 border border-border rounded-xl transition-colors">
              취소
            </button>
            <button type="submit" disabled={busy || !label.trim()} aria-busy={busy || undefined}
              className="px-3.5 text-sm font-semibold bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl flex h-8 items-center gap-1.5 transition-colors disabled:opacity-60">
              <Check className="w-3.5 h-3.5" /> {busy ? '저장 중…' : '저장'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
