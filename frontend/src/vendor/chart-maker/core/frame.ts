/**
 * 모든 차트가 공유하는 틀: 제목, 동작 버튼, 그리기 영역, 범례, 표 보기, 툴팁, 크기 변화 대응.
 * 차트별 모듈은 draw(width) 만 구현한다.
 */
import { ensureStyles } from './theme';

export type LegendShape = 'square' | 'line' | 'dash' | 'circle' | 'stripe' | 'glyph';
export interface LegendItem {
  label: string;
  color: string;
  shape?: LegendShape;
  glyph?: string;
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
  setNote(text: string | null): void;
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

const SVGNS = 'http://www.w3.org/2000/svg';

function legendSwatch(doc: Document, item: LegendItem): Element {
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
    setNote(text) {
      note.hidden = !text;
      note.textContent = text ?? '';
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
