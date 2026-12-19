import { useId, useState } from 'react';
import { useModalA11y } from '@/components/common';
import { fieldClass } from '@/components/ui/input';
import { cn } from '@/lib/utils';

// ── 한 줄 입력 다이얼로그 (native prompt 대체, 15차 A-11) ─────────────────────
interface TextInputDialogProps {
  open: boolean;
  title: string;
  label: string;
  initialValue: string;
  placeholder?: string;
  type?: 'text' | 'url';
  /** true = 빈 값 저장 불가(제목 등). false 면 빈 값 = 해제(`null`). */
  required?: boolean;
  hint?: string;
  busy?: boolean;
  onSubmit: (value: string) => void;
  onCancel: () => void;
}

export function TextInputDialog({
  open, title, label, initialValue, placeholder, type = 'text', required = false, hint, busy = false, onSubmit, onCancel,
}: TextInputDialogProps) {
  const [value, setValue] = useState(initialValue);
  const fid = useId();
  const dismiss = () => { if (!busy) onCancel(); };
  const dialogRef = useModalA11y(open, dismiss);
  if (!open) return null;

  const empty = !value.trim();
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || (required && empty)) return;
    onSubmit(value.trim());
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/50" onClick={dismiss} />
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={`${fid}-title`}
        className="relative bg-card border border-border rounded-md p-5 w-full max-w-md mx-4 shadow-card">
        <h2 id={`${fid}-title`} className="text-sm font-semibold mb-3">{title}</h2>
        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label htmlFor={`${fid}-input`} className="block text-sm font-medium text-muted-foreground mb-1">{label}</label>
            <input
              id={`${fid}-input`}
              type={type}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={placeholder}
              required={required}
              aria-invalid={required && empty ? true : undefined}
              aria-describedby={hint || (required && empty) ? `${fid}-hint` : undefined}
              data-autofocus
              className={cn(fieldClass, 'w-full h-8 px-3 text-sm')}
            />
            {(hint || (required && empty)) && (
              <p id={`${fid}-hint`} className="mt-1 text-xs text-muted-foreground">
                {required && empty ? '빈 값은 저장할 수 없습니다.' : hint}
              </p>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onCancel}
              className="inline-flex items-center h-8 px-3.5 text-sm font-medium bg-secondary hover:bg-secondary/80 border border-border rounded-xl transition-colors">
              취소
            </button>
            <button type="submit" disabled={busy || (required && empty)} aria-busy={busy || undefined}
              className="inline-flex items-center h-8 px-3.5 text-sm font-semibold bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl transition-colors disabled:opacity-60">
              {busy ? '저장 중…' : '저장'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
