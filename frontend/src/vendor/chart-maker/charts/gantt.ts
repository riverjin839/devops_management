/**
 * 간트 차트 — 변경 작업 타임라인.
 * 색 = 작업 유형, 빗금 = 진행 중, 실패 = 아이콘 + 글자 (상태를 색만으로 구분하지 않음).
 * 유지보수와 배포가 겹치는 시간대는 배경 띠 + 메모로 경고한다.
 */
import * as d3 from 'd3';
import { absoluteRange, type GanttSpec, type GanttTask, type ChartData } from '../core/spec';
import { createFrame, iconSvg, pointerIn, type ChartHandle, type NotePart } from '../core/frame';
import { seriesColor, v } from '../core/theme';
import { fmtDateTime, fmtDuration, fmtTime } from '../core/format';
import { findConflicts } from '../transforms/intervals';

type Data = ChartData['gantt'];

const CATS: Record<GanttTask['category'], { label: string; slot: number }> = {
  job: { label: 'Job · CronJob', slot: 0 },
  maintenance: { label: '노드 유지보수', slot: 1 },
  deploy: { label: '배포 (Argo CD)', slot: 2 },
};
const STATUS_KO: Record<GanttTask['status'], string> = { succeeded: '완료', failed: '실패', running: '진행 중' };

const ROW_H = 28;
const BAR_H = 16;
const AXIS_H = 26;

/** 텍스트 폭 추정 (한글 ≈ 12px, 그 외 ≈ 7px @12px) — 레이아웃 계산을 DOM 측정 없이 하기 위함 */
const charW = (ch: string) => (/[ㄱ-힝]/.test(ch) ? 12 : 7);
const textWidth = (s: string) => [...s].reduce((w, ch) => w + charW(ch), 0);
/** 폭을 넘으면 말줄임 (전체 이름은 툴팁·표에 있음) */
function fit(s: string, max: number): string {
  if (textWidth(s) <= max) return s;
  let w = 10;
  let out = '';
  for (const ch of s) {
    if (w + charW(ch) > max) break;
    w += charW(ch);
    out += ch;
  }
  return `${out}…`;
}

export function renderGantt(
  container: HTMLElement,
  data: Data,
  spec: Pick<GanttSpec, 'title' | 'subtitle' | 'range' | 'options'>,
): ChartHandle<Data> {
  let current = data;
  const uid = `cm-g-${Math.random().toString(36).slice(2, 8)}`;

  const frame = createFrame(container, { title: spec.title, subtitle: spec.subtitle }, draw);

  function draw(width: number) {
    const { tasks, now } = current;
    // 상대 기간(last)은 서버가 데이터를 만든 시각(now) 기준
    const range = absoluteRange(spec.range, now);
    const body = frame.body;
    body.replaceChildren();

    // 좁은 화면에서는 이름 영역을 폭의 40% 로 제한
    const labelMax = Math.min(280, Math.max(80, width * 0.4 - 16));
    const labelW = Math.min(labelMax, Math.max(80, d3.max(tasks, (t) => textWidth(t.label)) ?? 80)) + 16;
    const m = { left: labelW, right: 24 };
    const innerW = Math.max(120, width - m.left - m.right);
    const x = d3.scaleTime().domain([range.start, range.end]).range([0, innerW]);
    const ticks = x.ticks(Math.max(2, Math.floor(innerW / 90)));

    // 고정 머리 축 + 스크롤되는 본문
    const axisSvg = d3.select(body).append('svg').attr('width', width).attr('height', AXIS_H);
    axisSvg
      .append('g')
      .attr('class', 'cm-axis')
      .attr('transform', `translate(${m.left},${AXIS_H - 4})`)
      .call(d3.axisTop<Date>(x).tickValues(ticks.map((t) => new Date(t))).tickFormat((d) => fmtTime(+d)).tickSizeOuter(0));

    const maxRows = spec.options.maxVisibleRows;
    const scroller = d3.select(body).append('div').attr('class', 'cm-scroll').style('max-height', `${maxRows * ROW_H + 8}px`);
    const NOW_H = 18; // 하단 '현재' 라벨 자리
    const height = tasks.length * ROW_H + 8 + NOW_H;
    const svg = scroller.append('svg').attr('width', width).attr('height', height).attr('role', 'img').attr('aria-label', `작업 ${tasks.length}건 타임라인`);

    // 진행 중 표시용 빗금 패턴 (유형별)
    const defs = svg.append('defs');
    for (const [key, c] of Object.entries(CATS)) {
      const p = defs
        .append('pattern')
        .attr('id', `${uid}-run-${key}`)
        .attr('patternUnits', 'userSpaceOnUse')
        .attr('width', 6)
        .attr('height', 6)
        .attr('patternTransform', 'rotate(45)');
      p.append('rect').attr('width', 6).attr('height', 6).style('fill', seriesColor(c.slot)).style('fill-opacity', 0.35);
      p.append('rect').attr('width', 2.5).attr('height', 6).style('fill', seriesColor(c.slot));
    }

    const g = svg.append('g').attr('transform', `translate(${m.left},4)`);

    // 충돌 구간 배경
    const conflicts = findConflicts(tasks, now);
    g.append('g')
      .selectAll('rect')
      .data(conflicts)
      .join('rect')
      .attr('x', (c) => x(Math.max(c.start, range.start)))
      .attr('width', (c) => Math.max(2, x(Math.min(c.end, range.end)) - x(Math.max(c.start, range.start))))
      .attr('y', -4)
      .attr('height', height)
      .style('fill', v('--cm-warning'))
      .style('fill-opacity', 0.18);

    g.append('g')
      .attr('class', 'cm-grid')
      .selectAll('line')
      .data(ticks)
      .join('line')
      .attr('x1', (t) => x(t))
      .attr('x2', (t) => x(t))
      .attr('y1', -4)
      .attr('y2', height - 4);

    const rows = g
      .selectAll<SVGGElement, GanttTask>('g.row')
      .data(tasks, (t) => t.id)
      .join('g')
      .attr('class', 'row')
      .attr('transform', (_, i) => `translate(0,${i * ROW_H})`);

    rows
      .append('text')
      .attr('class', 'cm-label')
      .attr('x', -12)
      .attr('y', ROW_H / 2)
      .attr('dy', '0.35em')
      .attr('text-anchor', 'end')
      .text((t) => fit(t.label, labelW - 16));

    const endOf = (t: GanttTask) => Math.min(t.end ?? now, range.end);
    const startOf = (t: GanttTask) => Math.max(t.start, range.start);

    rows
      .append('rect')
      .attr('x', (t) => x(startOf(t)))
      .attr('y', (ROW_H - BAR_H) / 2)
      .attr('width', (t) => Math.max(3, x(endOf(t)) - x(startOf(t))))
      .attr('height', BAR_H)
      .attr('rx', 3)
      .style('fill', (t) => (t.status === 'running' ? `url(#${uid}-run-${t.category})` : seriesColor(CATS[t.category].slot)));

    const failed = rows.filter((t) => t.status === 'failed');
    failed.each(function (t) {
      const icon = iconSvg(this.ownerDocument, 'fail', v('--cm-critical'), 13);
      icon.setAttribute('x', String(x(endOf(t)) + 6));
      icon.setAttribute('y', String(ROW_H / 2 - 6.5));
      this.appendChild(icon);
    });
    failed
      .append('text')
      .attr('x', (t) => x(endOf(t)) + 23)
      .attr('y', ROW_H / 2)
      .attr('dy', '0.35em')
      .style('fill', v('--cm-critical'))
      .style('font-weight', 600)
      .text('실패');

    // 현재 시각
    if (now >= range.start && now <= range.end) {
      g.append('line')
        .attr('x1', x(now))
        .attr('x2', x(now))
        .attr('y1', -4)
        .attr('y2', height - NOW_H - 4)
        .style('stroke', v('--cm-text'))
        .style('stroke-width', 1.5)
        .style('stroke-dasharray', '4 3');
      const nearRight = x(now) > innerW - 70;
      g.append('text')
        .attr('class', 'cm-strong')
        .attr('x', x(now) + (nearRight ? -4 : 4))
        .attr('y', height - NOW_H + 6)
        .attr('text-anchor', nearRight ? 'end' : 'start')
        .text(`현재 ${fmtTime(now)}`);
    }

    // 행 단위 hover (막대보다 넓은 히트 영역)
    rows
      .append('rect')
      .attr('x', -m.left)
      .attr('width', innerW + m.left)
      .attr('height', ROW_H)
      .style('fill', 'transparent')
      .on('mousemove', (ev: MouseEvent, t) => {
        const dur = (t.end ?? now) - t.start;
        frame.showTip(
          {
            title: t.label,
            rows: [
              ['유형', CATS[t.category].label],
              ['상태', STATUS_KO[t.status]],
              ['시작', fmtDateTime(t.start)],
              ['종료', t.end ? fmtDateTime(t.end) : '진행 중'],
              ['소요', fmtDuration(dur)],
              ...(t.namespace ? ([['네임스페이스', t.namespace]] as [string, string][]) : []),
              ...(t.detail ? ([['상세', t.detail]] as [string, string][]) : []),
            ],
          },
          pointerIn(frame.root, ev),
        );
      })
      .on('mouseleave', () => frame.hideTip());

    const notes: NotePart[] = [
      ...(conflicts.length
        ? [
            {
              warn: true,
              text:
                `유지보수와 배포가 겹치는 구간 ${conflicts.length}곳: ` +
              conflicts
                .slice(0, 3)
                .map((c) => `${c.maintenance.label} × ${c.deploy.label} (${fmtTime(c.start)}–${fmtTime(c.end)})`)
                .join(', ') +
                (conflicts.length > 3 ? ' 외' : ''),
            },
          ]
        : []),
      ...(current.warnings ?? []),
    ];
    frame.setNote(notes.length ? notes : null);
  }

  function updateSide() {
    const present = new Set(current.tasks.map((t) => t.category));
    frame.setLegend([
      ...(Object.keys(CATS) as GanttTask['category'][])
        .filter((k) => present.has(k))
        .map((k) => ({ label: CATS[k].label, color: seriesColor(CATS[k].slot) })),
      { label: '진행 중', color: v('--cm-text-2'), shape: 'stripe' as const },
      { label: '실패', color: v('--cm-critical'), shape: 'icon' as const, icon: 'fail' as const },
      { label: '유지보수·배포 겹침', color: v('--cm-warning') },
    ]);
    frame.setTable({
      columns: [{ label: '작업' }, { label: '유형' }, { label: '상태' }, { label: '시작' }, { label: '종료' }, { label: '소요', numeric: true }],
      rows: current.tasks.map((t) => [
        t.label,
        CATS[t.category].label,
        STATUS_KO[t.status],
        fmtDateTime(t.start),
        t.end ? fmtDateTime(t.end) : '진행 중',
        fmtDuration((t.end ?? current.now) - t.start),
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
