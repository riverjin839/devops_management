/**
 * 코드 다이어그램 — 네임스페이스 간 트래픽.
 * 바깥 호 = 이름별 총 송신량, 리본 = 출발 → 도착 흐름(화살표, 출발 쪽 색).
 * 범주색은 7개까지, 그 이상과 "기타" 는 회색. Ingress NetworkPolicy 가 없는 도착지는 경고 아이콘.
 */
import * as d3 from 'd3';
import type { ChartData, ChordSpec } from '../core/spec';
import { createFrame, iconSvg, pointerIn, type ChartHandle, type NotePart } from '../core/frame';
import { seriesColor, v } from '../core/theme';
import { formatValue } from '../core/format';
import { OTHER } from '../transforms/flows';

type Data = ChartData['chord'];

const MAX_COLORED = 7;
const ARC_W = 14;

const charW = (ch: string) => (/[ㄱ-힝]/.test(ch) ? 11 : 6.5);
const textW = (s: string) => [...s].reduce((w, ch) => w + charW(ch), 0);

export function renderChord(container: HTMLElement, data: Data, spec: Pick<ChordSpec, 'title' | 'subtitle'>): ChartHandle<Data> {
  let current = data;
  const frame = createFrame(container, { title: spec.title, subtitle: spec.subtitle }, draw);

  const colorOf = (i: number) => (current.names[i] === OTHER || i >= MAX_COLORED ? v('--cm-text-2') : seriesColor(i));
  const isWarn = (name: string) => current.unprotected?.includes(name) ?? false;
  const fmt = (x: number) => formatValue(x, current.unit);

  function flows() {
    const out: { s: number; t: number; value: number }[] = [];
    current.matrix.forEach((row, s) => row.forEach((value, t) => value > 0 && out.push({ s, t, value })));
    return out.sort((a, b) => b.value - a.value);
  }

  function draw(width: number) {
    const { names, matrix } = current;
    frame.body.replaceChildren();
    const all = flows();
    if (!all.length) {
      d3.select(frame.body).append('p').attr('class', 'cm-note').text('흐름 없음');
      return;
    }

    // 라벨은 가로 글씨로 호 바깥에 — 좌우 여백은 가장 긴 라벨 기준
    const labelW = Math.min(130, (d3.max(names, (n) => textW(n) + (isWarn(n) ? 16 : 0)) ?? 60) + 14);
    // 좁은 화면: 라벨 대신 원을 키우고 이름은 범례·툴팁으로
    const showLabels = (width - 2 * labelW) / 2 >= 110;
    const outer = showLabels ? Math.min(230, (width - 2 * labelW) / 2) : Math.max(60, Math.min(230, width / 2 - 12));
    const inner = outer - ARC_W;
    const H = 2 * outer + (showLabels ? 56 : 16);

    const chords = d3.chordDirected().padAngle(Math.min(0.06, 12 / outer)).sortSubgroups(d3.descending).sortChords(d3.descending)(matrix);
    const arcGen = d3.arc<d3.ChordGroup>().innerRadius(inner).outerRadius(outer);
    const ribbon = d3.ribbonArrow<d3.Chord, d3.ChordSubgroup>().radius(inner - 1).padAngle(1 / inner).headRadius(Math.min(12, inner * 0.08));

    const inTotal = names.map((_, j) => d3.sum(matrix, (row) => row[j] ?? 0));
    const outTotal = matrix.map((row) => d3.sum(row));

    const svg = d3
      .select(frame.body)
      .append('svg')
      .attr('width', width)
      .attr('height', H)
      .attr('role', 'img')
      .attr('aria-label', `${spec.title}, ${names.length}개 그룹, 흐름 ${all.length}개. 가장 큰 흐름 ${names[all[0]!.s]} → ${names[all[0]!.t]} ${fmt(all[0]!.value)}`);
    const g = svg.append('g').attr('transform', `translate(${width / 2},${H / 2})`);

    const ribbons = g
      .append('g')
      .selectAll('path')
      .data(chords)
      .join('path')
      .attr('d', (c) => ribbon(c) as unknown as string)
      .style('fill', (c) => colorOf(c.source.index))
      .style('fill-opacity', 0.7)
      .style('stroke', v('--cm-surface'))
      .style('stroke-width', 0.5)
      .on('mousemove', (ev: MouseEvent, c) => {
        const s = c.source.index;
        const t = c.target.index;
        ribbons.classed('cm-dim', (o) => o !== c);
        const back = matrix[t]?.[s] ?? 0;
        frame.showTip(
          {
            title: `${names[s]} → ${names[t]}`,
            rows: [
              ['흐름', fmt(c.source.value)],
              [`역방향 (${names[t]} → ${names[s]})`, back ? fmt(back) : '없음'],
              ...(isWarn(names[t]!) ? ([['도착지 정책', 'Ingress NetworkPolicy 없음']] as [string, string][]) : []),
            ],
          },
          pointerIn(frame.root, ev),
        );
      })
      .on('mouseleave', () => {
        ribbons.classed('cm-dim', false);
        frame.hideTip();
      });

    const groups = g.append('g').selectAll('g').data(chords.groups).join('g');
    groups
      .append('path')
      .attr('d', arcGen)
      .style('fill', (d) => colorOf(d.index))
      .style('stroke', v('--cm-surface'));

    // 라벨: 호 중앙 각도, 바깥쪽으로. 각도가 너무 좁은 그룹은 생략(툴팁·표로 확인)
    groups
      .filter((d) => showLabels && (d.endAngle - d.startAngle) * outer > 9)
      .append('text')
      .attr('class', (d) => (isWarn(names[d.index]!) ? 'cm-label cm-strong' : 'cm-label'))
      .each(function (d) {
        const a = (d.startAngle + d.endAngle) / 2;
        const r = outer + 8;
        const x = Math.sin(a) * r;
        const y = -Math.cos(a) * r;
        d3.select(this)
          .attr('x', x)
          .attr('y', y)
          .attr('dy', y < -outer * 0.7 ? '-0.1em' : y > outer * 0.7 ? '0.9em' : '0.35em')
          .attr('text-anchor', Math.abs(x) < outer * 0.25 ? 'middle' : x > 0 ? 'start' : 'end');
      })
      .text((d) => names[d.index]!)
      .each(function (d) {
        // 정책 없는 도착지: 이름 앞에 경고 아이콘 (색만으로 구분하지 않음)
        const name = names[d.index]!;
        if (!isWarn(name)) return;
        const t = d3.select(this);
        const x = Number(t.attr('x'));
        const y = Number(t.attr('y'));
        const anchor = t.attr('text-anchor');
        const w = textW(name);
        const left = anchor === 'start' ? x : anchor === 'middle' ? x - w / 2 - 8 : x - w - 16;
        if (anchor === 'start') t.attr('x', x + 16);
        else if (anchor === 'middle') t.attr('x', x + 8);
        const dy = t.attr('dy') === '-0.1em' ? -12 : t.attr('dy') === '0.9em' ? 4 : -6;
        const icon = iconSvg(this.ownerDocument, 'warn', v('--cm-critical'), 12);
        icon.setAttribute('x', String(left));
        icon.setAttribute('y', String(y + dy));
        this.parentNode!.appendChild(icon);
      });

    groups
      .on('mousemove', (ev: MouseEvent, d) => {
        const i = d.index;
        ribbons.classed('cm-dim', (c) => c.source.index !== i && c.target.index !== i);
        const top = all
          .filter((f) => f.s === i || f.t === i)
          .slice(0, 4)
          .map((f) => [f.s === i ? `→ ${names[f.t]}` : `← ${names[f.s]}`, fmt(f.value)] as [string, string]);
        const extra: [string, string][] = names[i] === OTHER && current.folded.length ? [['포함', `${current.folded.slice(0, 4).join(', ')}${current.folded.length > 4 ? ` 외 ${current.folded.length - 4}` : ''}`]] : [];
        frame.showTip({ title: isWarn(names[i]!) ? `${names[i]} · Ingress 정책 없음` : names[i]!, rows: [['송신 합계', fmt(outTotal[i] ?? 0)], ['수신 합계', fmt(inTotal[i] ?? 0)], ...extra, ...top] }, pointerIn(frame.root, ev));
      })
      .on('mouseleave', () => {
        ribbons.classed('cm-dim', false);
        frame.hideTip();
      });

    const total = d3.sum(all, (f) => f.value);
    const parts = all.slice(0, 2).map((f) => `${names[f.s]} → ${names[f.t]} ${fmt(f.value)} (${Math.round((f.value / total) * 100)}%)`);
    const notes: NotePart[] = [`가장 큰 흐름: ${parts.join(', ')}`];
    if (current.unprotected?.length) notes.push({ warn: true, text: `Ingress 정책 없는 도착지: ${current.unprotected.join(', ')}`, hint: 'Ingress NetworkPolicy 가 하나도 없는데 트래픽을 받는 네임스페이스 (K8S 표준 NetworkPolicy 기준)' });
    if (current.folded.length) notes.push(`기타 = ${current.folded.length}개 묶음`);
    frame.setNote(notes);
  }

  function updateSide() {
    const { names } = current;
    frame.setLegend([
      ...names.map((n, i) => ({ label: n === OTHER ? `기타 (${current.folded.length}개)` : n, color: colorOf(i), shape: 'square' as const })),
      ...(current.unprotected?.length ? [{ label: 'Ingress 정책 없음', color: v('--cm-critical'), shape: 'icon' as const, icon: 'warn' as const }] : []),
    ]);
    frame.setTable({
      columns: [{ label: '출발' }, { label: '도착' }, { label: `흐름 (${current.unit})`, numeric: true }, { label: '도착지 Ingress 정책' }],
      rows: flows().map((f) => [
        current.names[f.s]!,
        current.names[f.t]!,
        formatValue(f.value, current.unit),
        current.unprotected == null ? '확인 안 함' : isWarn(current.names[f.t]!) ? '없음' : '',
      ]),
    });
  }

  updateSide();
  frame.redraw();
  return {
    root: frame.root,
    update(next) {
      current = next;
      updateSide();
      frame.redraw();
    },
    destroy: () => frame.destroy(),
  };
}
