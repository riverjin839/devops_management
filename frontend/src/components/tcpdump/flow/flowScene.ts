// flow.svg 의 움직이는 부품(data-*)에 flowModel 상태를 입힌다. 좌표 변환 값은 그림을 만들 때 <svg data-view> 에 적어 둔다.
import { ease, LANE, NODE_IN, stateAt, X } from './flowModel';

const attr = (el: Element, name: string, value: string) => { if (el.getAttribute(name) !== value) el.setAttribute(name, value); };

/** 구슬이 그려질 층 — x 가 클수록 앞이고, 문형 틀 안에서는 뒷기둥과 앞기둥 사이다. */
function slotOf([x, y]: [number, number]): string {
  const near = 9;
  if (x < X.client - near) return 'load';
  if (x <= X.client + near) return 'client';
  if (x < X.lb - near) return 'g1';
  if (x <= X.lb + near) return 'lb';
  if (x < X.node - near) return 'g2';
  if (x <= X.node + near) return y < LANE.a / 2 ? 'a' : 'b';
  if (x < X.pod - near) return 'g3';
  return x <= X.pod + near ? 'pa' : 'g4';
}

/** 그림을 host 에 넣고, 시각 t 의 장면을 그리는 함수를 돌려준다. */
export function mountFlow(host: HTMLElement, markup: string): (t: number) => void {
  host.innerHTML = markup;
  const svg = host.querySelector('svg')!;
  const part = (name: string) => svg.querySelector<SVGElement>(`[data-part="${name}"]`)!;
  const all = (name: string) => [...svg.querySelectorAll<SVGElement>(`[data-${name}]`)].map((el) => ({ el, key: el.getAttribute(`data-${name}`)! }));
  const [ox, oy, ax, ay, bx, by, cz, rail, lift] = svg.getAttribute('data-view')!.split(' ').map(Number);
  const move = (x: number, y: number, z: number) => `translate(${(x * ax + y * bx).toFixed(2)} ${(x * ay + y * by + z * cz).toFixed(2)})`;
  const point = (x: number, y: number, z: number) => `${(ox + x * ax + y * bx).toFixed(1)} ${(oy + x * ay + y * by + z * cz).toFixed(1)}`;

  const [ball, body, shade, turn, lamp, loss, sheet, scope, look, cause] = ['ball', 'body', 'shade', 'turn', 'lamp', 'loss', 'sheet', 'scope', 'look', 'cause'].map(part);
  const slots = Object.fromEntries(all('slot').map(({ el, key }) => [key, el]));
  const [probes, windows, rows, counts, syns, cols] = ['probe', 'window', 'row', 'count', 'syn', 'col'].map(all);
  const [cx, cy] = point(0, 0, rail).split(' ');
  const branch = Math.atan2(LANE.a, NODE_IN - X.lb);

  return (t) => {
    const s = stateAt(t);
    for (const { el, key } of probes) {
      attr(el, 'transform', move(0, 0, lift * (1 - s.down[key]) + 1.6 * (s.hit[key] ?? 0) * s.down[key]));
    }
    ball.style.display = s.ball ? '' : 'none';
    if (s.ball) {
      const { at, z, drop } = s.ball;
      const slot = slots[slotOf(at)];
      if (ball.parentNode !== slot) slot.append(ball);
      attr(ball, 'transform', move(at[0], at[1], 0));
      attr(body, 'transform', `${move(0, 0, z)} translate(${cx} ${cy}) scale(${1 - 0.75 * drop}) translate(-${cx} -${cy})`);
      body.style.opacity = String(1 - ease(drop));
      shade.style.opacity = String(0.22 * (1 - drop) * (1 - z / 50));
    }
    const a = branch * s.turn;
    const top = rail + 0.9;
    attr(turn, 'd', `M${point(X.lb - 16, 0, top)}L${point(X.lb, 0, top)}L${point(X.lb + 16 * Math.cos(a), 16 * Math.sin(a), top)}`);
    for (const { el } of windows) {
      el.style.opacity = String(0.16 + 0.84 * s.screen);
      for (const text of el.querySelectorAll('text')) text.style.opacity = String(s.screen);
    }
    for (const { el, key } of rows) {
      const [name, i] = key.split(':');
      el.style.opacity = String(s.rows[name][Number(i)]);
    }
    for (const { el, key } of counts) {
      const n = String(s.rows[key].filter((v) => v > 0.5).length);
      if (el.textContent !== n) el.textContent = n;
    }
    lamp.style.opacity = loss.style.opacity = String(s.verdict);
    svg.toggleAttribute('data-lost', s.verdict > 0.5);
    sheet.style.opacity = String(s.sheet);
    for (const { el, key } of syns) {
      const n = `${s.syn(key)}/2`;
      if (el.textContent !== n) el.textContent = n;
    }
    for (const { el, key } of cols) el.style.opacity = String(s.cols[key]);
    attr(scope, 'transform', move(0, 0, (lift / 3) * (1 - s.scope)));
    look.style.opacity = String(s.scope);
    cause.style.opacity = String(s.cause);
    svg.toggleAttribute('data-cause', s.cause > 0.5);
  };
}
