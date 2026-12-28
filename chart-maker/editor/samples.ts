/** 샘플 데이터 미리보기 — 스펙의 쿼리와 관계없는 예시 데이터 (화면에 그렇게 표시) */
import type { ChartData, ChartSpec } from '../src/core/spec';
import { sampleArc, sampleCandles, sampleCartogram, sampleChord, sampleDocClusters, sampleDual, sampleGantt, sampleHorizon, sampleResidual, sampleResourceTree } from '../demo/sample';

export function sampleFor(spec: ChartSpec): ChartData[ChartSpec['chart']] {
  switch (spec.chart) {
    case 'gantt':
      return sampleGantt();
    case 'candlestick': {
      const d = sampleCandles();
      // 기준선은 스펙에 적힌 고정값을 그대로 쓴다 (PromQL 기준선은 샘플 값)
      const refs = spec.referenceLines.map((r, i) => ({ label: r.label, value: r.value ?? d.references[i]?.value ?? d.references[0]?.value ?? 0 }));
      // 단위는 샘플 값(cores)에 맞춘다 — 스펙 단위(bytes 등)로 표시하면 샘플 값이 엉뚱하게 보임
      return { ...d, references: refs };
    }
    case 'dualAxis':
      return sampleDual();
    case 'residual':
      return sampleResidual();
    case 'horizon':
      return sampleHorizon();
    case 'dendrogram':
      return spec.source.kind === 'documents' ? sampleDocClusters(spec.source.cutHeight ?? 0.85) : sampleResourceTree();
    case 'arc':
      return sampleArc();
    case 'chord':
      return sampleChord();
    case 'cartogram':
      return sampleCartogram();
  }
}

/** 샘플 데이터의 "지금" — 간트 상대 기간을 샘플 시각에 맞춘다 */
export function sampleNow(): number {
  return sampleGantt().now;
}
