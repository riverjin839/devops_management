export * from './core/spec';
export { formatValue } from './core/format';
export type { ChartHandle } from './core/frame';
export { renderGantt } from './charts/gantt';
export { renderCandlestick } from './charts/candlestick';
export { renderDualAxis } from './charts/dualAxis';
export { renderResidual } from './charts/residual';
export { renderHorizon } from './charts/horizon';
export { renderDendrogram } from './charts/dendrogram';
export { renderArc } from './charts/arc';
export { renderChord } from './charts/chord';
export { renderCartogram } from './charts/cartogram';
export { REGION_COORDS } from './transforms/regions';

import type { ChartData, ChartSpec, DataFor } from './core/spec';
import type { ChartHandle } from './core/frame';
import { renderGantt } from './charts/gantt';
import { renderCandlestick } from './charts/candlestick';
import { renderDualAxis } from './charts/dualAxis';
import { renderResidual } from './charts/residual';
import { renderHorizon } from './charts/horizon';
import { renderDendrogram } from './charts/dendrogram';
import { renderArc } from './charts/arc';
import { renderChord } from './charts/chord';
import { renderCartogram } from './charts/cartogram';

/** 스펙 종류에 맞는 렌더러로 그린다 (서버 /api/charts/data 응답의 data 를 그대로 넘기면 됨) */
export function renderChart<S extends ChartSpec>(container: HTMLElement, spec: S, data: DataFor<S>): ChartHandle<DataFor<S>> {
  const d = data as unknown;
  let h: ChartHandle<never>;
  switch (spec.chart) {
    case 'gantt':
      h = renderGantt(container, d as ChartData['gantt'], spec);
      break;
    case 'candlestick':
      h = renderCandlestick(container, d as ChartData['candlestick'], spec);
      break;
    case 'dualAxis':
      h = renderDualAxis(container, d as ChartData['dualAxis'], spec);
      break;
    case 'residual':
      h = renderResidual(container, d as ChartData['residual'], spec);
      break;
    case 'horizon':
      h = renderHorizon(container, d as ChartData['horizon'], spec);
      break;
    case 'dendrogram':
      h = renderDendrogram(container, d as ChartData['dendrogram'], spec);
      break;
    case 'arc':
      h = renderArc(container, d as ChartData['arc'], spec);
      break;
    case 'chord':
      h = renderChord(container, d as ChartData['chord'], spec);
      break;
    case 'cartogram':
      h = renderCartogram(container, d as ChartData['cartogram'], spec);
      break;
  }
  return h as unknown as ChartHandle<DataFor<S>>;
}
