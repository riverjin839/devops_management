// 인벤토리와 extra vars 원문 — 검사 결과의 줄 번호를 보이고, 누르면 그 줄로 간다. 신규 구축과 구성 탭이 함께 쓴다.
import { forwardRef, useImperativeHandle, useRef } from 'react';
import { SegTabs } from '@/components/common';
import { MacCard } from '@/components/ui/MacCard';
import { cn, formatNumber } from '@/lib/utils';
import type { BuildPlanCheck } from '@/types';

export type SourceFile = 'inventory' | 'extra_vars';
export interface SourceEditorHandle { goTo: (line: number) => void }

const LINE = 20;    // leading-5 — 줄 번호와 글상자의 줄 높이
const NAMES: Record<SourceFile, string> = { inventory: 'inventory.ini', extra_vars: 'extravars.yml' };

interface Props {
  file: SourceFile; onFile: (f: SourceFile) => void; text: string; onText: (t: string) => void;
  issues: BuildPlanCheck['issues']; names?: Record<SourceFile, string>; only?: SourceFile;
}

export const SourceEditor = forwardRef<SourceEditorHandle, Props>(function SourceEditor({ file, onFile, text, onText, issues, names = NAMES, only }, ref) {
  const area = useRef<HTMLTextAreaElement>(null);
  const gutter = useRef<HTMLPreElement>(null);
  const goTo = (line: number) => {
    const el = area.current;
    if (!el) return;
    const lines = el.value.split('\n');
    const at = lines.slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0);
    el.focus();
    el.setSelectionRange(at, at + (lines[line - 1]?.length ?? 0));
    el.scrollTop = Math.max(0, (line - 6) * LINE);
  };
  useImperativeHandle(ref, () => ({ goTo }));
  const bad = new Set(issues.filter((i) => i.file === file).map((i) => i.line));
  const jump = (i: BuildPlanCheck['issues'][number]) => {
    onFile(i.file);
    // 파일을 바꿨으면 새 글이 그려진 뒤에 옮긴다
    if (i.line) setTimeout(() => goTo(i.line!), 0);
  };
  const files = (['inventory', 'extra_vars'] as const).filter((f) => !only || f === only);
  return (
    <MacCard title="원문" bodyPadding="p-0" actions={<SegTabs mode="tabs" label="파일" value={file} onChange={onFile} options={files.map((f) => [f, names[f].split('/').pop()!, names[f]] as const)} />}>
      {issues.length > 0 && (
        <ul className="max-h-32 overflow-auto border-b border-border px-2 py-1" aria-label="고칠 곳">
          {issues.map((i, n) => (
            <li key={n}><button type="button" className="w-full rounded-xl px-2 py-1 text-left text-sm text-status-critical hover:bg-row-hover" onClick={() => jump(i)}>
              {i.file !== file && `${names[i.file].split('/').pop()} `}{i.line && `${formatNumber(i.line)}행 — `}{i.text}</button></li>
          ))}
        </ul>
      )}
      <div className="flex h-[32rem]">
        <pre ref={gutter} aria-hidden className="w-12 flex-none select-none overflow-hidden border-r border-border bg-surface-container-high py-2 pr-2 text-right font-mono text-xs leading-5 text-muted-foreground">
          {text.split('\n').map((_, i) => <span key={i} className={cn('block', bad.has(i + 1) && 'font-semibold text-status-critical')}>{i + 1}</span>)}
        </pre>
        <textarea ref={area} aria-label={names[file]} spellCheck={false} wrap="off" value={text} onChange={(e) => onText(e.target.value)} onScroll={(e) => { if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop; }}
          className="min-w-0 flex-1 resize-none overflow-auto bg-card px-3 py-2 font-mono text-xs leading-5 text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary" />
      </div>
    </MacCard>
  );
});
