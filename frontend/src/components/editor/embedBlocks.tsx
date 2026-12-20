import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Node, mergeAttributes } from '@tiptap/core';
import Image from '@tiptap/extension-image';
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import { cn } from '@/lib/utils';
import { DrawioEditorDialog } from './DrawioEditorDialog';
import { readDrawioFile, renderMermaid } from './blockUtils';

/**
 * 편집기 삽입 블록(D-283) — 크기 조절 이미지·HTML 임베드·Mermaid(UML)·draw.io.
 * 크기는 드래그(오른쪽·오른쪽 아래 손잡이) 또는 W·H 숫자 입력으로 바꾸고 `data-width`·`data-height` 로 저장한다.
 * 읽기 화면은 `RichContent` 가 같은 data 속성을 보고 그린다(HTML 은 sandbox iframe, draw.io 는 SVG 이미지).
 */

const MIN = 40;
const num = (v: unknown) => (v == null || v === '' ? null : Math.max(MIN, Math.round(Number(v)) || MIN));
const sizeAttrs = (defaultHeight: number | null) => ({
  width: {
    default: null as number | null,
    parseHTML: (el: HTMLElement) => num(el.getAttribute('data-width')),
    renderHTML: (a: Record<string, unknown>) => (a.width ? { 'data-width': a.width } : {}),
  },
  height: {
    default: defaultHeight,
    parseHTML: (el: HTMLElement) => num(el.getAttribute('data-height')) ?? defaultHeight,
    renderHTML: (a: Record<string, unknown>) => (a.height ? { 'data-height': a.height } : {}),
  },
});

const btn = 'inline-flex h-6 items-center rounded px-1.5 text-xs hover:bg-secondary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary';

function SizeInput({ label, value, onChange, placeholder }: {
  label: string; value: number | null; onChange: (v: number | null) => void; placeholder: string;
}) {
  return (
    <label className="inline-flex items-center gap-1 text-xs text-muted-foreground">
      {label}
      <input
        type="number" min={MIN} value={value ?? ''} placeholder={placeholder}
        onChange={(e) => onChange(num(e.target.value))}
        className="h-6 w-16 rounded border border-border bg-card px-1 text-right text-xs tabular-nums text-foreground"
      />
    </label>
  );
}

/** 선택하면 위에 크기 막대, 오른쪽·아래에 손잡이가 붙는 틀. 높이 없음(null) = 내용 높이. */
function ResizeFrame({ props, kind, keepRatio, children, tools }: {
  props: NodeViewProps; kind: string; keepRatio?: boolean; children: ReactNode; tools?: ReactNode;
}) {
  const { node, selected, updateAttributes, editor } = props;
  const width = node.attrs.width as number | null;
  const height = node.attrs.height as number | null;
  const boxRef = useRef<HTMLDivElement>(null);
  const editable = editor.isEditable;

  const startDrag = (e: ReactPointerEvent, axis: 'x' | 'xy' | 'y') => {
    e.preventDefault();
    const box = boxRef.current;
    if (!box) return;
    const rect = box.getBoundingClientRect();
    const sx = e.clientX; const sy = e.clientY;
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    // 손을 따라가는 조작 — 전환 없이 즉시 반영(D-268). 비율 유지(이미지)는 너비만 바꾼다.
    const move = (ev: PointerEvent) => {
      const w = axis === 'y' ? width : num(rect.width + ev.clientX - sx);
      const h = axis === 'x' || keepRatio ? height : num(rect.height + ev.clientY - sy);
      updateAttributes({ width: w, height: h });
    };
    const up = () => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
  };

  const handle = 'absolute z-10 h-2.5 w-2.5 rounded-sm border-2 border-primary bg-card';
  return (
    <NodeViewWrapper className="my-3" data-drag-handle>
      {selected && editable && (
        <div contentEditable={false} className="mb-1 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card px-2 py-1">
          <span className="rounded bg-primary/10 px-1.5 text-xs font-semibold text-primary">{kind}</span>
          <SizeInput label="W" value={width} placeholder="100%" onChange={(v) => updateAttributes({ width: v })} />
          {!keepRatio && <SizeInput label="H" value={height} placeholder="auto" onChange={(v) => updateAttributes({ height: v })} />}
          <span className="text-xs text-muted-foreground">px</span>
          <button type="button" className={btn} onClick={() => updateAttributes({ width: null })} title="본문 너비에 맞춤">맞춤</button>
          {tools}
        </div>
      )}
      <div
        ref={boxRef}
        contentEditable={false}
        className={cn('relative max-w-full', selected && editable ? 'outline outline-2 outline-primary' : 'outline outline-1 outline-transparent')}
        style={{ width: width ? `${width}px` : '100%', height: !keepRatio && height ? `${height}px` : undefined }}
      >
        {children}
        {selected && editable && (
          <>
            <span aria-hidden onPointerDown={(e) => startDrag(e, 'x')} className={cn(handle, '-right-1.5 top-1/2 -translate-y-1/2 cursor-ew-resize')} />
            <span aria-hidden onPointerDown={(e) => startDrag(e, 'xy')} className={cn(handle, '-bottom-1.5 -right-1.5 cursor-nwse-resize')} />
            {!keepRatio && <span aria-hidden onPointerDown={(e) => startDrag(e, 'y')} className={cn(handle, '-bottom-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize')} />}
          </>
        )}
      </div>
    </NodeViewWrapper>
  );
}

// ── 이미지: 기존 <img> 에 width 만 더한다(높이는 비율 유지) ──────────────────────────
function ImageView(props: NodeViewProps) {
  return (
    <ResizeFrame props={props} kind="이미지" keepRatio>
      <img src={props.node.attrs.src as string} alt={(props.node.attrs.alt as string) ?? ''} className="block h-auto w-full rounded-lg" />
    </ResizeFrame>
  );
}

export const ResizableImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: null,
        parseHTML: (el: HTMLElement) => num(el.getAttribute('data-width') ?? el.style.width?.replace('px', '')),
        // 읽기 화면은 style width 로 그린다(RichContent 가 width·max-width 만 허용).
        renderHTML: (a: Record<string, unknown>) => (a.width ? { 'data-width': a.width, style: `width: ${a.width}px; max-width: 100%` } : {}),
      },
    };
  },
  addNodeView() {
    return ReactNodeViewRenderer(ImageView);
  },
});

// ── HTML 임베드: 코드를 sandbox iframe(스크립트 허용·같은 출처 아님)에서 그린다 ──────────
export const HTML_EMBED_SANDBOX = 'allow-scripts allow-popups';

function HtmlEmbedView(props: NodeViewProps) {
  const html = props.node.attrs.html as string;
  const [mode, setMode] = useState<'view' | 'code'>(html ? 'view' : 'code');
  const fileRef = useRef<HTMLInputElement>(null);
  const tools = (
    <>
      <span className="inline-flex rounded bg-secondary p-0.5">
        {(['code', 'view'] as const).map((m) => (
          <button key={m} type="button" onClick={() => setMode(m)} aria-pressed={mode === m}
            className={cn(btn, 'h-5', mode === m && 'bg-card font-semibold')}>
            {m === 'code' ? '코드' : '보기'}
          </button>
        ))}
      </span>
      <button type="button" className={btn} onClick={() => fileRef.current?.click()}>파일</button>
      <input ref={fileRef} type="file" accept=".html,.htm,text/html" className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) { props.updateAttributes({ html: await f.text() }); setMode('view'); }
          e.target.value = '';
        }} />
    </>
  );
  return (
    <ResizeFrame props={props} kind="HTML" tools={tools}>
      {mode === 'code' && props.editor.isEditable ? (
        <textarea
          value={html}
          onChange={(e) => props.updateAttributes({ html: e.target.value })}
          placeholder="<div>HTML 코드</div>"
          spellCheck={false}
          className="h-full min-h-[160px] w-full resize-none rounded-lg border border-border bg-secondary/40 p-2 font-mono text-xs"
        />
      ) : (
        <iframe title="HTML 임베드" sandbox={HTML_EMBED_SANDBOX} srcDoc={html} className="h-full min-h-[120px] w-full rounded-lg border border-border bg-card" />
      )}
    </ResizeFrame>
  );
}

export const HtmlEmbed = Node.create({
  name: 'htmlEmbed',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      html: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-html') ?? '',
        renderHTML: (a) => ({ 'data-html': a.html }),
      },
      ...sizeAttrs(240),
    };
  },
  parseHTML() { return [{ tag: 'div[data-html-embed]' }]; },
  renderHTML({ HTMLAttributes }) { return ['div', mergeAttributes(HTMLAttributes, { 'data-html-embed': '' })]; },
  addNodeView() { return ReactNodeViewRenderer(HtmlEmbedView); },
});

// ── Mermaid(UML): 코드 ⇄ 그림 ─────────────────────────────────────────────────────
export function MermaidPreview({ code }: { code: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => {
      void renderMermaid(code).then((res) => {
        if (!alive || !ref.current) return;
        if (res.ok) { ref.current.innerHTML = res.svg; setError(''); } else { ref.current.innerHTML = ''; setError(res.error); }
      });
    }, 250);
    return () => { alive = false; clearTimeout(t); };
  }, [code]);
  return (
    <div className="h-full overflow-auto">
      <div ref={ref} className="flex justify-center [&_svg]:h-auto [&_svg]:max-w-full" />
      {error && <p role="alert" className="text-xs text-status-critical">Mermaid 오류 — {error}</p>}
    </div>
  );
}

function MermaidView(props: NodeViewProps) {
  const code = props.node.attrs.code as string;
  const editing = props.selected && props.editor.isEditable;
  return (
    <ResizeFrame props={props} kind="Mermaid">
      <div className={cn('grid h-full gap-2 rounded-lg border border-border bg-card p-2', editing && 'grid-cols-2')}>
        {editing && (
          <textarea
            value={code}
            onChange={(e) => props.updateAttributes({ code: e.target.value })}
            spellCheck={false}
            className="h-full min-h-[160px] w-full resize-none rounded-lg bg-secondary/40 p-2 font-mono text-xs"
          />
        )}
        <MermaidPreview code={code} />
      </div>
    </ResizeFrame>
  );
}

export const MERMAID_SAMPLE = 'sequenceDiagram\n  사용자->>Keycloak: 로그인\n  Keycloak-->>사용자: id_token\n  사용자->>API: kubectl (OIDC)';

export const MermaidBlock = Node.create({
  name: 'mermaidBlock',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      code: {
        default: MERMAID_SAMPLE,
        parseHTML: (el) => el.getAttribute('data-code') ?? '',
        renderHTML: (a) => ({ 'data-code': a.code }),
      },
      ...sizeAttrs(null),
    };
  },
  parseHTML() { return [{ tag: 'div[data-mermaid]' }]; },
  renderHTML({ HTMLAttributes }) { return ['div', mergeAttributes(HTMLAttributes, { 'data-mermaid': '' })]; },
  addNodeView() { return ReactNodeViewRenderer(MermaidView); },
});

// ── draw.io: 원본 XML + 그림(SVG data URL). 편집은 설정한 draw.io 주소(embed 모드) ─────────
function DrawioView(props: NodeViewProps) {
  const { xml, svg } = props.node.attrs as { xml: string; svg: string };
  const [open, setOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([xml], { type: 'application/xml' }));
    a.download = 'diagram.drawio';
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const tools = (
    <>
      <button type="button" className={cn(btn, 'text-primary')} onClick={() => setOpen(true)}>편집</button>
      <button type="button" className={btn} onClick={() => fileRef.current?.click()}>가져오기</button>
      {xml && <button type="button" className={btn} onClick={download}>.drawio 받기</button>}
      <input ref={fileRef} type="file" accept=".drawio,.xml,.svg,image/svg+xml" className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          props.updateAttributes(await readDrawioFile(f));
        }} />
    </>
  );
  return (
    <ResizeFrame props={props} kind="draw.io" tools={tools}>
      {svg ? (
        <img src={svg} alt="draw.io 다이어그램" className="block h-full w-full rounded-lg bg-card object-contain" />
      ) : (
        <div className="flex h-full min-h-[120px] items-center justify-center rounded-lg border border-dashed border-border text-sm text-muted-foreground">
          {xml ? '그림 없음 — 편집에서 저장하면 그려집니다' : '빈 다이어그램 — 편집 또는 가져오기'}
        </div>
      )}
      {open && (
        <DrawioEditorDialog
          xml={xml}
          onClose={() => setOpen(false)}
          onSave={(next) => { props.updateAttributes(next); setOpen(false); }}
        />
      )}
    </ResizeFrame>
  );
}

export const DrawioBlock = Node.create({
  name: 'drawioBlock',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      xml: { default: '', parseHTML: (el) => el.getAttribute('data-xml') ?? '', renderHTML: (a) => ({ 'data-xml': a.xml }) },
      svg: { default: '', parseHTML: (el) => el.getAttribute('data-svg') ?? '', renderHTML: (a) => ({ 'data-svg': a.svg }) },
      ...sizeAttrs(320),
    };
  },
  parseHTML() { return [{ tag: 'div[data-drawio]' }]; },
  renderHTML({ HTMLAttributes }) { return ['div', mergeAttributes(HTMLAttributes, { 'data-drawio': '' })]; },
  addNodeView() { return ReactNodeViewRenderer(DrawioView); },
});
