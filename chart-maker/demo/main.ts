/**
 * 데모: 기본은 샘플 데이터. ?live 를 붙이면 /api (vite 프록시 → Chart Maker 서버) 에서 실데이터를 받아 그린다.
 */
import { renderArc, renderCandlestick, renderCartogram, renderChord, renderChart, renderDendrogram, renderDualAxis, renderGantt, renderHorizon, renderResidual, type ChartSpec } from '../src/index';
import { DAY_END, DAY_START, sampleArc, sampleCandles, sampleDocClusters, sampleDual, sampleGantt, sampleHorizon, sampleResidual, sampleResourceTree, sampleChord, sampleCartogram } from './sample';

const range = { start: new Date(DAY_START).toISOString(), end: new Date(DAY_END).toISOString() };
const $ = (id: string) => document.getElementById(id)!;

const specs = {
  gantt: { chart: 'gantt', title: '변경 작업 타임라인', subtitle: 'Job · Argo CD 배포 · 노드 유지보수', cluster: 'prod-cluster-01', namespaces: [], range, sources: ['jobs', 'argocd', 'nodeMaintenance'], options: { maxVisibleRows: 20, sort: 'start' } },
  candle: {
    chart: 'candlestick', title: 'payment 네임스페이스 CPU 사용량', subtitle: '1시간 OHLC · 1분 샘플 집계', cluster: 'prod-cluster-01', namespaces: ['payment'], range,
    query: { expr: 'sum(rate(container_cpu_usage_seconds_total{namespace=~"$namespace",container!=""}[5m]))', sampleStepSec: 60, bucketSec: 3600, unit: 'cores' },
    referenceLines: [{ label: 'CPU limit', expr: 'sum(kube_pod_container_resource_limits{namespace=~"$namespace",resource="cpu"})' }], options: { maxCandles: 60 },
  },
  dual: {
    chart: 'dualAxis', title: '요청량과 p95 지연 시간', subtitle: 'api-gateway · 1시간 평균', cluster: 'prod-cluster-01', namespaces: ['api-gateway'], range, stepSec: 3600,
    left: { label: '요청 수', unit: 'rps', mark: 'bar', expr: 'sum(rate(istio_requests_total{destination_workload_namespace=~"$namespace"}[5m]))' },
    right: { label: 'p95 지연', unit: 'ms', mark: 'line', expr: 'histogram_quantile(0.95, sum by (le) (rate(istio_request_duration_milliseconds_bucket{destination_workload_namespace=~"$namespace"}[5m])))' },
    options: { layout: 'split' },
  },
  resid: {
    chart: 'residual', title: '메모리 예측(VPA target) 잔차', subtitle: '실측 = 기간 중 최대 working set', cluster: 'prod-cluster-01', namespaces: [], range,
    prediction: { kind: 'vpa', resource: 'memory' }, options: { sigma: 2, maxPoints: 2000, maxOutlierLabels: 5 },
  },
  horizon: {
    chart: 'horizon', title: '노드별 CPU 사용률', subtitle: '30분 간격 · 3단계 접기 (진할수록 고부하)', cluster: 'prod-cluster-01', namespaces: [], range,
    query: { expr: '100 * (1 - avg by (instance) (rate(node_cpu_seconds_total{mode="idle"}[5m])))', seriesLabel: 'instance', stepSec: 1800, unit: 'percent' },
    scale: { kind: 'percent' }, options: { bands: 3, maxSeries: 50, sort: 'peak', rowHeight: 26 },
  },
  arc: {
    chart: 'arc', title: '운영 문서 상호 참조', subtitle: 'Git 문서 저장소 · 호 두께 = 참조 건수', cluster: 'prod-cluster-01', namespaces: [], range,
    docs: { source: 'git' }, options: { maxNodes: 40, minWeight: 1, order: 'category', categories: [] },
  },
  tree: {
    chart: 'dendrogram', title: '워크로드 계층', subtitle: 'Cluster → Namespace → 워크로드 · 막대 = Pod 수', cluster: 'prod-cluster-01', namespaces: [], range,
    source: { kind: 'resources' }, options: { maxLeaves: 50 },
  },
  docTree: {
    chart: 'dendrogram', title: '문서 유사도 계층 군집', subtitle: 'TF-IDF 코사인 거리 · 평균 연결 · 점선에서 잘라 군집 색', cluster: 'prod-cluster-01', namespaces: [], range,
    source: { kind: 'documents', docs: { source: 'git' }, linkage: 'average', cutHeight: 0.85 }, options: { maxLeaves: 50 },
  },
  chord: {
    chart: 'chord', title: '네임스페이스 간 트래픽', subtitle: 'Istio 요청량 · 24시간 평균 · 화살표 = 호출 방향', cluster: 'prod-cluster-01', namespaces: [], range,
    query: {
      expr: 'sum by (source_workload_namespace, destination_workload_namespace) (rate(istio_requests_total{destination_workload_namespace=~"$namespace"}[$range]))',
      sourceLabel: 'source_workload_namespace', targetLabel: 'destination_workload_namespace', unit: 'rps',
    },
    checkNetworkPolicies: true, options: { maxGroups: 8, includeSelf: false, minValue: 0 },
  },
  carto: {
    chart: 'cartogram', title: '리전별 Pod 분포와 CPU 사용률', subtitle: '원 면적 = Pod 수 · 색 = 노드 평균 CPU 사용률', cluster: 'prod-cluster-01', namespaces: [], range,
    source: {
      kind: 'kubernetes', regionLabel: 'topology.kubernetes.io/region', size: 'pods', colorNodeLabel: 'nodename', colorUnit: 'percent',
      // node_exporter 의 instance 는 "IP:포트" 라 노드 이름과 다르다 → node_uname_info 의 nodename 으로 붙인다
      colorExpr: '100 * (1 - avg by (nodename) (rate(node_cpu_seconds_total{mode="idle"}[5m]) * on (instance) group_left (nodename) node_uname_info))',
    },
    coordinates: {}, options: { colorBins: 4 },
  },
} satisfies Record<string, ChartSpec>;

const live = new URLSearchParams(location.search).has('live');

async function main() {
  if (live) {
    $('mode').textContent = '실데이터';
    for (const [id, spec] of Object.entries(specs)) {
      const res = await fetch('/api/charts/data', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ spec }) });
      const body = await res.json();
      if (!res.ok) {
        $(id).textContent = `${spec.title}: ${body.error ?? res.statusText}`;
        continue;
      }
      renderChart($(id), body.spec, body.data);
    }
    return;
  }
  renderGantt($('gantt'), sampleGantt(), specs.gantt);
  renderCandlestick($('candle'), sampleCandles(), specs.candle);
  renderDualAxis($('dual'), sampleDual(), specs.dual);
  renderResidual($('resid'), sampleResidual(), specs.resid);
  renderHorizon($('horizon'), sampleHorizon(), specs.horizon);
  renderArc($('arc'), sampleArc(), specs.arc);
  renderDendrogram($('tree'), sampleResourceTree(), specs.tree);
  renderDendrogram($('docTree'), sampleDocClusters(0.85), specs.docTree);
  renderChord($('chord'), sampleChord(), specs.chord);
  renderCartogram($('carto'), sampleCartogram(), specs.carto);
}

$('theme').addEventListener('click', () => {
  const dark = document.documentElement.dataset.theme !== 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('theme').textContent = dark ? '라이트 모드' : '다크 모드';
});

main();
