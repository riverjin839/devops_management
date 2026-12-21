/** unified diff 텍스트 — 줄 머리(+/−/@@)로 색만 입힌다. */
export function DiffText({ text, truncated }: { text: string; truncated?: boolean }) {
  const lines = text.split('\n').filter((l) => !l.startsWith('--- ') && !l.startsWith('+++ '));
  return (
    <div className="max-h-[60vh] overflow-auto rounded-xl border border-border font-mono text-xs leading-relaxed">
      {lines.map((l, i) => (
        <div key={i} className={
          l.startsWith('+') ? 'whitespace-pre bg-status-healthy/10 px-3'
            : l.startsWith('-') ? 'whitespace-pre bg-status-critical/10 px-3'
              : l.startsWith('@@') ? 'whitespace-pre bg-secondary/60 px-3 text-muted-foreground'
                : 'whitespace-pre px-3'
        }>{l || ' '}</div>
      ))}
      {truncated && <div className="px-3 py-1 text-muted-foreground">…</div>}
    </div>
  );
}
