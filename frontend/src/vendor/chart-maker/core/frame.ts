/**
 * 모든 차트가 공유하는 틀: 제목, 동작 버튼, 그리기 영역, 범례, 표 보기, 툴팁, 크기 변화 대응.
 * 차트별 모듈은 draw(width) 만 구현한다.
 */
import { ensureStyles } from './theme';

const SVGNS = 'http://www.w3.org/2000/svg';

export type LegendShape = 'square' | 'line' | 'dash' | 'circle' | 'stripe' | 'glyph' | 'icon';
export interface LegendItem {
  label: string;
  color: string;
  shape?: LegendShape;
  /** shape 'glyph' — 도형 문자(■ ● ○). 상태 표시(⚠ ✕)는 문자 대신 icon */
  glyph?: string;
  /** shape 'icon' */
  icon?: IconName;
}

/** 메모 한 조각 — warn 이면 경고 아이콘을 붙이고, hint 는 마우스를 올리면 보이는 설명 */
export type NotePart = string | { text: string; warn?: boolean; hint?: string };

/* 상태 아이콘 — 문자(⚠ ✕) 대신 선 아이콘(lucide triangle-alert · circle-x 와 같은 모양) */
export type IconName = 'warn' | 'fail';
const ICON_PATHS: Record<IconName, string[]> = {
  warn: ['m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3', 'M12 9v4', 'M12 17h.01'],
  fail: ['M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20', 'm15 9-6 6', 'm9 9 6 6'],
};
/** HTML 안에도, 다른 SVG 안(x·y 지정)에도 넣을 수 있는 아이콘 */
export function iconSvg(doc: Document, name: IconName, color: string, size = 14): SVGSVGElement {
  const svg = doc.createElementNS(SVGNS, 'svg') as SVGSVGElement;
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', `cm-icon cm-icon-${name}`);
  svg.style.fill = 'none';
  svg.style.stroke = color;
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  for (const d of ICON_PATHS[name]) {
    const path = doc.createElementNS(SVGNS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}

export interface TableView {
  columns: { label: string; numeric?: boolean }[];
  rows: (string | number)[][];
}

export interface TooltipContent {
  title: string;
  rows: [label: string, value: string][];
}

export interface FrameAction {
  label: string;
  pressed?: boolean;
  onClick: () => void;
}

export interface Frame {
  root: HTMLDivElement;
  body: HTMLDivElement;
  showTip(content: TooltipContent, anchor: { x: number; y: number }): void;
  hideTip(): void;
  setLegend(items: LegendItem[]): void;
  setNote(note: NotePart | NotePart[] | null): void;
  setTable(table: TableView): void;
  setActions(actions: FrameAction[]): void;
  /** 데이터·옵션이 바뀌었을 때 현재 폭으로 다시 그림 */
  redraw(): void;
  destroy(): void;
}

export interface ChartHandle<D> {
  update(data: D): void;
  destroy(): void;
  readonly root: HTMLElement;
}


function legendSwatch(doc: Document, item: LegendItem): Element {
  if (item.shape === 'icon') return iconSvg(doc, item.icon ?? 'warn', item.color, 13);
  if (item.shape === 'glyph') {
    const s = doc.createElement('b');
    s.textContent = item.glyph ?? '●';
    s.style.color = item.color;
    s.setAttribute('aria-hidden', 'true');
    return s;
  }
  const svg = doc.createElementNS(SVGNS, 'svg');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '12');
  svg.setAttribute('aria-hidden', 'true');
  const shape = item.shape ?? 'square';
  let el: Element;
  if (shape === 'line' || shape === 'dash') {
    el = doc.createElementNS(SVGNS, 'line');
    el.setAttribute('x1', '1');
    el.setAttribute('x2', '15');
    el.setAttribute('y1', '6');
    el.setAttribute('y2', '6');
    el.setAttribute('stroke-width', '2');
    if (shape === 'dash') el.setAttribute('stroke-dasharray', '4 2');
    (el as SVGElement).style.stroke = item.color;
  } else if (shape === 'circle') {
    el = doc.createElementNS(SVGNS, 'circle');
    el.setAttribute('cx', '8');
    el.setAttribute('cy', '6');
    el.setAttribute('r', '4');
    (el as SVGElement).style.fill = item.color;
  } else {
    el = doc.createElementNS(SVGNS, 'rect');
    el.setAttribute('x', '2');
    el.setAttribute('y', '1');
    el.setAttribute('width', '12');
    el.setAttribute('height', '10');
    el.setAttribute('rx', '2');
    (el as SVGElement).style.fill = item.color;
    if (shape === 'stripe') {
      (el as SVGElement).style.fillOpacity = '0.45';
      const l = doc.createElementNS(SVGNS, 'path');
      l.setAttribute('d', 'M2 11 L12 1 M7 11 L14 4');
      l.setAttribute('stroke-width', '1.5');
      (l as SVGElement).style.stroke = item.color;
      svg.appendChild(el);
      svg.appendChild(l);
      return svg;
    }
  }
  svg.appendChild(el);
  return svg;
}

export function createFrame(
  container: HTMLElement,
  opts: { title: string; subtitle?: string; ariaLabel?: string },
  draw: (width: number) => void,
): Frame {
  const doc = container.ownerDocument;
  ensureStyles(doc);

  const root = doc.createElement('div');
  root.className = 'cm-root';
  root.setAttribute('role', 'figure');
  root.setAttribute('aria-label', opts.ariaLabel ?? opts.title);

  const head = doc.createElement('div');
  head.className = 'cm-head';
  const titles = doc.createElement('div');
  const h = doc.createElement('h3');
  h.className = 'cm-title';
  h.textContent = opts.title;
  titles.appendChild(h);
  if (opts.subtitle) {
    const s = doc.createElement('div');
    s.className = 'cm-sub';
    s.textContent = opts.subtitle;
    titles.appendChild(s);
  }
  const actions = doc.createElement('div');
  actions.className = 'cm-actions';
  head.append(titles, actions);

  const body = doc.createElement('div');
  body.className = 'cm-body';
  const legend = doc.createElement('div');
  legend.className = 'cm-legend';
  const note = doc.createElement('div');
  note.className = 'cm-note';
  note.hidden = true;
  const tableWrap = doc.createElement('div');
  tableWrap.hidden = true;
  const tip = doc.createElement('div');
  tip.className = 'cm-tip';
  tip.setAttribute('role', 'status');

  root.append(head, body, note, legend, tableWrap, tip);
  container.appendChild(root);

  let userActions: FrameAction[] = [];
  const tableBtn = (): FrameAction => ({
    label: '표로 보기',
    pressed: !tableWrap.hidden,
    onClick: () => {
      tableWrap.hidden = !tableWrap.hidden;
      renderActions();
    },
  });
  function renderActions() {
    actions.replaceChildren(
      ...[...userActions, tableBtn()].map((a) => {
        const b = doc.createElement('button');
        b.type = 'button';
        b.className = 'cm-btn';
        b.textContent = a.label;
        if (a.pressed !== undefined) b.setAttribute('aria-pressed', String(a.pressed));
        b.addEventListener('click', a.onClick);
        return b;
      }),
    );
  }
  renderActions();

  let lastWidth = -1;
  const redraw = () => {
    const w = Math.floor(body.clientWidth || container.clientWidth || 800);
    if (w === lastWidth) return;
    lastWidth = w;
    draw(w);
  };
  const RO = (doc.defaultView as (Window & typeof globalThis) | null)?.ResizeObserver;
  const ro = RO ? new RO(() => redraw()) : null;
  ro?.observe(body);

  const frame: Frame = {
    root,
    body,
    showTip(content, anchor) {
      const t = doc.createElement('b');
      t.textContent = content.title;
      const rows = content.rows.map(([k, val]) => {
        const d = doc.createElement('div');
        const a = doc.createElement('span');
        a.textContent = k;
        const b = doc.createElement('span');
        b.textContent = val;
        d.append(a, b);
        return d;
      });
      tip.replaceChildren(t, ...rows);
      const rw = root.clientWidth || 800;
      const tw = tip.offsetWidth || 200;
      const x = anchor.x + 14 + tw > rw ? anchor.x - 14 - tw : anchor.x + 14;
      tip.style.left = `${Math.max(4, x)}px`;
      tip.style.top = `${Math.max(4, anchor.y - 10)}px`;
      tip.style.opacity = '1';
    },
    hideTip() {
      tip.style.opacity = '0';
    },
    setLegend(items) {
      legend.hidden = items.length === 0;
      legend.replaceChildren(
        ...items.map((it) => {
          const s = doc.createElement('span');
          s.append(legendSwatch(doc, it), doc.createTextNode(it.label));
          return s;
        }),
      );
    },
    setNote(value) {
      const parts = (value == null ? [] : Array.isArray(value) ? value : [value])
        .map((p) => (typeof p === 'string' ? { text: p } : p))
        .filter((p) => p.text);
      note.hidden = parts.length === 0;
      note.replaceChildren();
      parts.forEach((p, i) => {
        if (i) note.append(doc.createTextNode(' · '));
        const span = doc.createElement('span');
        if (p.warn) {
          span.className = 'cm-warn';
          span.append(iconSvg(doc, 'warn', 'currentColor', 13));
        }
        span.append(doc.createTextNode(p.text));
        if (p.hint) {
          span.title = p.hint;
          span.classList.add('cm-hint');
        }
        note.append(span);
      });
    },
    setTable(table) {
      const t = doc.createElement('table');
      t.className = 'cm-table';
      const thead = t.createTHead().insertRow();
      for (const c of table.columns) {
        const th = doc.createElement('th');
        th.scope = 'col';
        th.textContent = c.label;
        thead.appendChild(th);
      }
      const tb = t.createTBody();
      for (const r of table.rows) {
        const tr = tb.insertRow();
        r.forEach((cell, i) => {
          const td = tr.insertCell();
          td.textContent = String(cell);
          if (table.columns[i]?.numeric) td.className = 'num';
        });
      }
      tableWrap.replaceChildren(t);
    },
    setActions(a) {
      userActions = a;
      renderActions();
    },
    redraw() {
      lastWidth = -1;
      redraw();
    },
    destroy() {
      ro?.disconnect();
      root.remove();
    },
  };
  return frame;
}

/** 컨테이너 기준 포인터 좌표 */
export function pointerIn(root: HTMLElement, ev: MouseEvent): { x: number; y: number } {
  const r = root.getBoundingClientRect();
  return { x: ev.clientX - r.left, y: ev.clientY - r.top };
}
