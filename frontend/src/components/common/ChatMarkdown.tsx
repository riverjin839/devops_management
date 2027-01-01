import { Children, isValidElement, memo, useMemo } from 'react';
import type { ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import type { Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { marked } from 'marked';
import remend from 'remend';
import { Copy } from 'lucide-react';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';
import { useSmoothText } from '@/hooks/useSmoothText';
import { cn } from '@/lib/utils';
import { useToast } from './Toast';

function CodeBlock({ children, streaming }: { children?: ReactNode; streaming: boolean }) {
  const toast = useToast();
  const code = Children.toArray(children).find((c) => isValidElement<{ className?: string; children?: ReactNode }>(c));
  const props = isValidElement<{ className?: string; children?: ReactNode }>(code) ? code.props : {};
  const text = String(props.children ?? '').replace(/\n$/, '');
  const copy = () => {
    navigator.clipboard?.writeText(text).then(
      () => toast.success('복사됨'),
      () => toast.error('복사 실패', '브라우저가 클립보드 쓰기를 막았습니다. 글자를 직접 선택해 복사하세요.'),
    );
  };
  return (
    <div className="overflow-hidden rounded-lg border border-border">
      <div className="flex items-center justify-between bg-surface-container-high py-0.5 pl-3 pr-1 text-xs text-muted-foreground">
        <span>{/language-(\S+)/.exec(props.className ?? '')?.[1] ?? ''}</span>
        <button type="button" onClick={copy} disabled={streaming} title="복사" aria-label="코드 복사"
          className="flex h-7 w-7 items-center justify-center rounded-xl hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40">
          <Copy className="h-3.5 w-3.5" />
        </button>
      </div>
      <pre className="overflow-x-auto px-3 py-2.5 font-mono text-xs leading-relaxed">{children}</pre>
    </div>
  );
}

const BASE: Components = {
  table: ({ node: _node, ...p }) => <div className="overflow-x-auto"><table className="w-full leading-snug" {...p} /></div>,
  th: ({ node: _node, ...p }) => <th className={cn(SHEET_TH, 'text-left')} {...p} />,
  td: ({ node: _node, ...p }) => <td className={SHEET_TD} {...p} />,
};

const Block = memo(function Block({ text, streaming, components }: {
  text: string; streaming: boolean; components?: Components;
}) {
  // pre 가 렌더마다 새 컴포넌트면 코드 블록 DOM 이 다시 만들어진다(가로 스크롤·선택이 풀린다).
  const merged = useMemo<Components>(() => ({
    ...BASE,
    pre: ({ children }) => <CodeBlock streaming={streaming}>{children}</CodeBlock>,
    ...components,
  }), [streaming, components]);
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={merged}>
      {text}
    </ReactMarkdown>
  );
});

/** 최상위 블록으로 나눈다 — 끝난 블록은 다시 파싱하지 않는다. 참조 정의가 있으면 블록끼리 이어져 있어 통째로 둔다. */
function splitBlocks(text: string): string[] {
  const tokens = marked.lexer(text);
  if (tokens.some((t) => t.type === 'def')) return [text];
  return tokens.filter((t) => t.type !== 'space').map((t) => t.raw);
}

/**
 * 채팅 답·문서 본문의 마크다운. ``streaming`` 이면 고르게 흘려 보이며 마지막 블록의 덜 닫힌 기호를 닫는다.
 * react-markdown 은 HTML 을 렌더하지 않는다(XSS 없음). ``components`` 는 memo 가 깨지지 않게 고정해 넘긴다.
 */
export function ChatMarkdown({ content, streaming = false, transform, components, className }: {
  content: string;
  streaming?: boolean;
  transform?: (text: string) => string;
  components?: Components;
  className?: string;
}) {
  const shown = useSmoothText(content, streaming);
  // 끝에 걸린 근거 번호 「[1」 은 닫히기 전까지 숨긴다.
  const raw = streaming ? shown.replace(/\[\d{0,2}$/, '') : shown;
  const text = transform ? transform(raw) : raw;
  const blocks = useMemo(() => splitBlocks(text), [text]);
  return (
    <div className={cn(
      'min-w-0 break-keep text-sm leading-7 text-foreground [overflow-wrap:anywhere] [&>*+*]:mt-2.5',
      '[&_h1]:text-base [&_h1]:font-semibold [&_h2]:text-base [&_h2]:font-semibold [&_h3]:text-sm [&_h3]:font-semibold [&>h1+*]:mt-1.5 [&>h2+*]:mt-1.5 [&>h3+*]:mt-1.5 [&>*+h1]:mt-5 [&>*+h2]:mt-5 [&>*+h3]:mt-4',
      '[&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5 [&_a]:text-primary [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_hr]:border-border',
      '[&_:not(pre)>code]:rounded [&_:not(pre)>code]:bg-surface-container-high [&_:not(pre)>code]:px-1 [&_:not(pre)>code]:py-0.5 [&_:not(pre)>code]:font-mono [&_:not(pre)>code]:text-xs',
      streaming && "[&>p:last-child]:after:ml-0.5 [&>p:last-child]:after:animate-pulse [&>p:last-child]:after:content-['▍']",
      className,
    )}>
      {blocks.map((b, i) => {
        const open = streaming && i === blocks.length - 1;
        return <Block key={i} streaming={open} components={components}
          text={open ? remend(b, { linkMode: 'text-only' }) : b} />;
      })}
    </div>
  );
}
