/**
 * 편집 화면 정의: 차트 유형 목록, 유형별 시작 스펙(템플릿), 입력 필드.
 * 필드 경로는 스펙(zod 스키마)의 경로와 같아서 검증 오류를 바로 그 필드 아래에 보여 줄 수 있다.
 */
import type { ChartSpec } from '../core/spec';
import { getAt } from './path';

export type ChartKind = ChartSpec['chart'];

export interface ChartInfo {
  chart: ChartKind;
  name: string;
  /** 이 차트가 답하는 질문 */
  question: string;
  /** 필요한 데이터 */
  needs: string;
  phase: 1 | 2 | 3;
}

export const CHARTS: ChartInfo[] = [
  { chart: 'gantt', name: '간트 차트', question: '언제 어떤 작업이 있었고 서로 겹쳤나', needs: 'Job · CronJob, Argo CD, 노드 Event', phase: 1 },
  { chart: 'candlestick', name: '캔들스틱', question: '구간마다 사용량이 얼마나 출렁였나', needs: 'PromQL 시계열 1개', phase: 1 },
  { chart: 'dualAxis', name: '이중 축 차트', question: '두 지표가 같이 움직이나', needs: 'PromQL 시계열 2개', phase: 1 },
  { chart: 'residual', name: '잔차 플롯', question: '예측(VPA 권고)이 실제와 얼마나 어긋났나', needs: 'VPA 또는 예측·실측 PromQL', phase: 1 },
  { chart: 'horizon', name: '호라이즌 차트', question: '수십 개 노드·파드 중 어디가 언제 높았나', needs: '계열 라벨이 있는 PromQL', phase: 2 },
  { chart: 'dendrogram', name: '덴드로그램', question: '자원 계층 / 비슷한 문서 묶음', needs: 'K8S 소유 관계 또는 문서 원천', phase: 2 },
  { chart: 'arc', name: '아크 다이어그램', question: '문서끼리 어떻게 참조하나, 고립 문서는', needs: '문서 원천 (Git · Confluence)', phase: 2 },
  { chart: 'chord', name: '코드 다이어그램', question: '네임스페이스 사이 트래픽 방향과 양', needs: '출발·도착 라벨이 있는 PromQL', phase: 3 },
  { chart: 'cartogram', name: '카토그램', question: '리전별 규모와 부하', needs: '노드 region 라벨 또는 PromQL', phase: 3 },
];

export const chartInfo = (c: ChartKind) => CHARTS.find((x) => x.chart === c)!;

/* ───────────── 시작 스펙 ───────────── */

const common = (title: string, subtitle?: string) => ({
  title,
  ...(subtitle ? { subtitle } : {}),
  cluster: 'default',
  namespaces: [] as string[],
  range: { last: '24h' },
});

/** 유형별 시작 스펙 — 흔히 쓰는 쿼리로 채워 바로 그려 볼 수 있게 */
export function template(chart: ChartKind): ChartSpec {
  switch (chart) {
    case 'gantt':
      return { ...common('변경 작업 타임라인', 'Job · Argo CD 배포 · 노드 유지보수'), chart, sources: ['jobs', 'argocd', 'nodeMaintenance'], options: { maxVisibleRows: 20, sort: 'start' } };
    case 'candlestick':
      return {
        ...common('네임스페이스 CPU 사용량', '1시간 OHLC'),
        chart,
        query: { expr: 'sum(rate(container_cpu_usage_seconds_total{namespace=~"$namespace",container!=""}[5m]))', sampleStepSec: 60, bucketSec: 3600, unit: 'cores' },
        referenceLines: [{ label: 'CPU limit', expr: 'sum(kube_pod_container_resource_limits{namespace=~"$namespace",resource="cpu"})' }],
        options: { maxCandles: 60 },
      };
    case 'dualAxis':
      return {
        ...common('요청량과 p95 지연 시간', '1시간 평균'),
        chart,
        left: { label: '요청 수', unit: 'rps', mark: 'bar', expr: 'sum(rate(istio_requests_total{destination_workload_namespace=~"$namespace"}[5m]))' },
        right: {
          label: 'p95 지연',
          unit: 'ms',
          mark: 'line',
          expr: 'histogram_quantile(0.95, sum by (le) (rate(istio_request_duration_milliseconds_bucket{destination_workload_namespace=~"$namespace"}[5m])))',
        },
        stepSec: 3600,
        options: { layout: 'split' },
      };
    case 'residual':
      return { ...common('메모리 예측(VPA target) 잔차', '실측 = 기간 중 최대 working set'), chart, prediction: { kind: 'vpa', resource: 'memory' }, options: { sigma: 2, maxPoints: 2000, maxOutlierLabels: 5 } };
    case 'horizon':
      return {
        ...common('노드별 CPU 사용률', '진할수록 고부하'),
        chart,
        query: { expr: '100 * (1 - avg by (instance) (rate(node_cpu_seconds_total{mode="idle"}[5m])))', seriesLabel: 'instance', stepSec: 1800, unit: 'percent' },
        scale: { kind: 'percent' },
        options: { bands: 3, maxSeries: 50, sort: 'peak', rowHeight: 26 },
      };
    case 'dendrogram':
      return { ...common('워크로드 계층', 'Cluster → Namespace → 워크로드 · 막대 = 파드 수'), chart, source: { kind: 'resources' }, options: { maxLeaves: 50 } };
    case 'arc':
      return { ...common('운영 문서 상호 참조', '호 두께 = 참조 건수'), chart, docs: { source: 'git' }, options: { maxNodes: 40, minWeight: 1, order: 'category', categories: [] } };
    case 'chord':
      return {
        ...common('네임스페이스 간 트래픽', '화살표 = 호출 방향'),
        chart,
        query: {
          expr: 'sum by (source_workload_namespace, destination_workload_namespace) (rate(istio_requests_total{destination_workload_namespace=~"$namespace"}[$range]))',
          sourceLabel: 'source_workload_namespace',
          targetLabel: 'destination_workload_namespace',
          unit: 'rps',
        },
        checkNetworkPolicies: true,
        options: { maxGroups: 8, includeSelf: false, minValue: 0 },
      };
    case 'cartogram':
      return {
        ...common('리전별 파드 분포와 CPU 사용률', '원 면적 = 파드 수 · 색 = 노드 평균 CPU 사용률'),
        chart,
        source: {
          kind: 'kubernetes',
          regionLabel: 'topology.kubernetes.io/region',
          size: 'pods',
          colorExpr: '100 * (1 - avg by (nodename) (rate(node_cpu_seconds_total{mode="idle"}[5m]) * on (instance) group_left (nodename) node_uname_info))',
          colorNodeLabel: 'nodename',
          colorUnit: 'percent',
        },
        coordinates: {},
        options: { colorBins: 4 },
      };
  }
}

/* ───────────── 필드 ───────────── */

export type Group = 'data' | 'mapping' | 'options';
export const GROUP_LABEL: Record<Group, string> = { data: '데이터', mapping: '필드 매핑', options: '표시 옵션' };

interface Opt {
  value: string | number;
  label: string;
}

interface FieldBase {
  path: string;
  label: string;
  group: Group;
  help?: string;
  /** 스펙 상태에 따라 보일지 */
  showIf?: (spec: ChartSpec) => boolean;
}

export type Field =
  | (FieldBase & { kind: 'text'; placeholder?: string; optional?: boolean; mono?: boolean; suggestions?: string[] })
  /** PromQL — 라벨 확인 버튼이 붙는다 */
  | (FieldBase & { kind: 'promql'; optional?: boolean })
  | (FieldBase & { kind: 'number'; min?: number; max?: number; step?: number; optional?: boolean })
  | (FieldBase & { kind: 'select'; options: Opt[] })
  | (FieldBase & { kind: 'checks'; options: Opt[] })
  | (FieldBase & { kind: 'toggle' })
  | (FieldBase & { kind: 'tags'; placeholder?: string })
  /** 쿼리 결과의 라벨 이름 — probe 경로의 PromQL 을 실행해 고를 수 있다 */
  | (FieldBase & { kind: 'label'; probe: string })
  /** 판별 유니언(kind) 선택 — 바꾸면 그 하위 객체를 시작값으로 교체 */
  | (FieldBase & { kind: 'variant'; options: (Opt & { value: string; initial: Record<string, unknown> })[] })
  | (FieldBase & { kind: 'refLines' })
  | (FieldBase & { kind: 'json'; placeholder?: string });

const UNITS = ['percent', 'cores', 'bytes', 'rps', 'ms', 's'];
const STEPS: Opt[] = [
  { value: 300, label: '5분' },
  { value: 900, label: '15분' },
  { value: 1800, label: '30분' },
  { value: 3600, label: '1시간' },
  { value: 21600, label: '6시간' },
  { value: 86400, label: '1일' },
];
const is = (path: string, value: unknown) => (s: ChartSpec) => getAt(s, path) === value;

const seriesFields = (side: 'left' | 'right', name: string): Field[] => [
  { kind: 'text', path: `${side}.label`, label: `${name} 이름`, group: 'data' },
  { kind: 'promql', path: `${side}.expr`, label: `${name} PromQL`, group: 'data', help: '시계열 여러 개면 합산합니다' },
  { kind: 'text', path: `${side}.unit`, label: `${name} 단위`, group: 'data', suggestions: UNITS },
  {
    kind: 'select',
    path: `${side}.mark`,
    label: `${name} 표시`,
    group: 'options',
    options: [
      { value: 'bar', label: '막대' },
      { value: 'line', label: '선' },
    ],
  },
];

const docFields = (base: string, showIf?: (s: ChartSpec) => boolean): Field[] => [
  {
    kind: 'select',
    path: `${base}.source`,
    label: '문서 원천',
    group: 'data',
    showIf,
    options: [
      { value: 'git', label: 'Git Markdown 저장소' },
      { value: 'confluence', label: 'Confluence' },
      { value: 'pep', label: 'PEP 지식 허브' },
    ],
  },
  { kind: 'text', path: `${base}.scope`, label: '범위', group: 'data', optional: true, showIf, placeholder: 'Git 하위 경로 · Confluence space key · PEP 분류', help: '비우면 원천 전체' },
];

export const FIELDS: Record<ChartKind, Field[]> = {
  gantt: [
    {
      kind: 'checks',
      path: 'sources',
      label: '표시할 작업',
      group: 'data',
      options: [
        { value: 'jobs', label: 'Job · CronJob 실행' },
        { value: 'argocd', label: 'Argo CD 배포' },
        { value: 'nodeMaintenance', label: '노드 유지보수 (cordon)' },
      ],
      help: '노드 유지보수는 클러스터 전체 조회 권한이 있어야 보입니다. K8S Event 는 기본 1시간만 보관됩니다.',
    },
    { kind: 'text', path: 'jobLabelSelector', label: 'Job 라벨 셀렉터', group: 'data', optional: true, mono: true, placeholder: 'app.kubernetes.io/part-of=batch', showIf: (s) => ((s as { sources?: string[] }).sources ?? []).includes('jobs') },
    { kind: 'number', path: 'options.maxVisibleRows', label: '스크롤 없이 보일 행 수', group: 'options', min: 1 },
    {
      kind: 'select',
      path: 'options.sort',
      label: '정렬',
      group: 'options',
      options: [
        { value: 'start', label: '시작 시각' },
        { value: 'category', label: '작업 종류' },
      ],
    },
  ],
  candlestick: [
    { kind: 'promql', path: 'query.expr', label: 'PromQL', group: 'data', help: '시계열이 여러 개면 합산합니다. $namespace 는 권한 범위로 바뀝니다.' },
    { kind: 'text', path: 'query.unit', label: '단위', group: 'data', suggestions: UNITS },
    { kind: 'select', path: 'query.bucketSec', label: '캔들 하나의 폭', group: 'data', options: STEPS },
    { kind: 'number', path: 'query.sampleStepSec', label: '원 샘플 간격(초)', group: 'data', min: 15 },
    { kind: 'refLines', path: 'referenceLines', label: '기준선', group: 'data', help: '고정값 또는 PromQL (기간 끝 시점 값)' },
    { kind: 'number', path: 'options.maxCandles', label: '최대 캔들 수', group: 'options', min: 2, help: '넘으면 캔들을 합쳐서 줄입니다' },
  ],
  dualAxis: [
    ...seriesFields('left', '왼쪽'),
    ...seriesFields('right', '오른쪽'),
    { kind: 'select', path: 'stepSec', label: '시간 격자', group: 'data', options: STEPS },
    {
      kind: 'select',
      path: 'options.layout',
      label: '배치',
      group: 'options',
      options: [
        { value: 'split', label: '분리 패널 (권장)' },
        { value: 'dual', label: '이중 축' },
      ],
      help: '이중 축은 두 축 범위에 따라 없는 상관이 있어 보일 수 있어 기본은 분리 패널입니다',
    },
  ],
  residual: [
    {
      kind: 'variant',
      path: 'prediction',
      label: '예측값 원천',
      group: 'data',
      options: [
        { value: 'vpa', label: 'VPA 권고값 (target)', initial: { kind: 'vpa', resource: 'memory' } },
        { value: 'promql', label: '예측·실측 PromQL', initial: { kind: 'promql', predictedExpr: '', actualExpr: '', unit: 'bytes' } },
      ],
    },
    {
      kind: 'select',
      path: 'prediction.resource',
      label: '자원',
      group: 'data',
      showIf: is('prediction.kind', 'vpa'),
      options: [
        { value: 'memory', label: '메모리' },
        { value: 'cpu', label: 'CPU' },
      ],
      help: '파드는 컨트롤러별 이름 규칙으로 VPA 와 짝짓습니다',
    },
    { kind: 'promql', path: 'prediction.predictedExpr', label: '예측값 PromQL', group: 'data', showIf: is('prediction.kind', 'promql'), help: 'pod 라벨이 있는 벡터' },
    { kind: 'promql', path: 'prediction.actualExpr', label: '실측값 PromQL', group: 'data', showIf: is('prediction.kind', 'promql'), help: 'pod 라벨이 있는 벡터' },
    { kind: 'text', path: 'prediction.unit', label: '단위', group: 'data', showIf: is('prediction.kind', 'promql'), suggestions: UNITS },
    { kind: 'number', path: 'options.sigma', label: '이상치 기준 (σ)', group: 'options', min: 0.5, step: 0.5 },
    { kind: 'number', path: 'options.maxPoints', label: '최대 점 수', group: 'options', min: 10, help: '넘으면 표본 추출 (이상치는 유지)' },
    { kind: 'number', path: 'options.maxOutlierLabels', label: '이름 표시할 이상치 수', group: 'options', min: 0 },
  ],
  horizon: [
    { kind: 'promql', path: 'query.expr', label: 'PromQL', group: 'data', help: '계열(노드·파드)마다 시계열 하나' },
    { kind: 'label', path: 'query.seriesLabel', label: '계열 이름 라벨', group: 'mapping', probe: 'query.expr', help: '행 이름으로 쓸 라벨 (예: instance, node, pod)' },
    { kind: 'select', path: 'query.stepSec', label: '시간 격자', group: 'data', options: STEPS },
    { kind: 'text', path: 'query.unit', label: '단위', group: 'data', suggestions: UNITS },
    {
      kind: 'variant',
      path: 'scale',
      label: '띠 기준 최대값',
      group: 'options',
      options: [
        { value: 'percent', label: '100% 고정', initial: { kind: 'percent' } },
        { value: 'max', label: '전체 계열 최대값', initial: { kind: 'max' } },
        { value: 'fixed', label: '직접 지정', initial: { kind: 'fixed', max: 100 } },
      ],
    },
    { kind: 'number', path: 'scale.max', label: '최대값', group: 'options', showIf: is('scale.kind', 'fixed'), min: 0, step: 0.1 },
    {
      kind: 'select',
      path: 'options.bands',
      label: '띠 단계',
      group: 'options',
      options: [
        { value: 2, label: '2단계' },
        { value: 3, label: '3단계' },
        { value: 4, label: '4단계' },
      ],
    },
    {
      kind: 'select',
      path: 'options.sort',
      label: '정렬',
      group: 'options',
      options: [
        { value: 'peak', label: '최고값 높은 순' },
        { value: 'mean', label: '평균 높은 순' },
        { value: 'name', label: '이름 순' },
      ],
    },
    { kind: 'number', path: 'options.maxSeries', label: '최대 행 수', group: 'options', min: 1 },
    { kind: 'number', path: 'options.rowHeight', label: '행 높이(px)', group: 'options', min: 16, max: 60 },
  ],
  dendrogram: [
    {
      kind: 'variant',
      path: 'source',
      label: '무엇을 묶을까',
      group: 'data',
      options: [
        { value: 'resources', label: 'K8S 자원 계층 (소유 관계)', initial: { kind: 'resources' } },
        { value: 'documents', label: '문서 유사도 군집', initial: { kind: 'documents', docs: { source: 'git' }, linkage: 'average' } },
      ],
    },
    ...docFields('source.docs', is('source.kind', 'documents')),
    {
      kind: 'select',
      path: 'source.linkage',
      label: '군집 연결 방식',
      group: 'options',
      showIf: is('source.kind', 'documents'),
      options: [
        { value: 'average', label: '평균 (권장)' },
        { value: 'complete', label: '최장' },
        { value: 'single', label: '최단' },
      ],
    },
    { kind: 'number', path: 'source.cutHeight', label: '군집 자르는 거리 (0–1)', group: 'options', optional: true, min: 0, max: 1, step: 0.05, showIf: is('source.kind', 'documents'), help: '비우면 군집 색을 칠하지 않습니다' },
    { kind: 'number', path: 'options.maxLeaves', label: '최대 잎 수', group: 'options', min: 2 },
  ],
  arc: [
    ...docFields('docs'),
    {
      kind: 'select',
      path: 'options.order',
      label: '문서 순서',
      group: 'options',
      options: [
        { value: 'category', label: '분류별' },
        { value: 'degree', label: '참조 많은 순' },
        { value: 'name', label: '이름 순' },
      ],
    },
    { kind: 'tags', path: 'options.categories', label: '분류 필터', group: 'options', placeholder: '비우면 전체 (예: runbook, guide)' },
    { kind: 'number', path: 'options.maxNodes', label: '최대 문서 수', group: 'options', min: 2 },
    { kind: 'number', path: 'options.minWeight', label: '최소 참조 건수', group: 'options', min: 1 },
  ],
  chord: [
    { kind: 'promql', path: 'query.expr', label: 'PromQL', group: 'data', help: '출발·도착 라벨이 있는 벡터. $range 는 조회 기간으로 바뀝니다.' },
    { kind: 'label', path: 'query.sourceLabel', label: '출발 라벨', group: 'mapping', probe: 'query.expr' },
    { kind: 'label', path: 'query.targetLabel', label: '도착 라벨', group: 'mapping', probe: 'query.expr' },
    { kind: 'text', path: 'query.unit', label: '단위', group: 'data', suggestions: UNITS },
    { kind: 'toggle', path: 'checkNetworkPolicies', label: 'Ingress NetworkPolicy 없는 도착지 표시', group: 'data', help: 'K8S 표준 NetworkPolicy 가 "있는지" 만 봅니다' },
    { kind: 'number', path: 'options.maxGroups', label: '최대 그룹 수', group: 'options', min: 2, max: 8, help: '넘으면 나머지를 "기타" 로 묶습니다' },
    { kind: 'toggle', path: 'options.includeSelf', label: '같은 네임스페이스 안 흐름 포함', group: 'options' },
    { kind: 'number', path: 'options.minValue', label: '최소 흐름 값', group: 'options', min: 0, step: 0.1 },
  ],
  cartogram: [
    {
      kind: 'variant',
      path: 'source',
      label: '데이터 원천',
      group: 'data',
      options: [
        {
          value: 'kubernetes',
          label: '현재 클러스터 노드 라벨',
          initial: { kind: 'kubernetes', regionLabel: 'topology.kubernetes.io/region', size: 'pods', colorNodeLabel: 'node', colorUnit: 'percent' },
        },
        {
          value: 'promql',
          label: 'PromQL (멀티 클러스터)',
          initial: {
            kind: 'promql',
            regionLabel: 'label_topology_kubernetes_io_region',
            // kube-state-metrics --metric-labels-allowlist=nodes=[topology.kubernetes.io/region] 필요
            sizeExpr: 'count by (label_topology_kubernetes_io_region) (kube_node_labels)',
            sizeLabel: '노드 수',
            colorUnit: 'percent',
          },
        },
      ],
      help: '노드 라벨 원천은 클러스터 전체 조회 권한이 필요합니다',
    },
    { kind: 'text', path: 'source.regionLabel', label: '노드 region 라벨', group: 'mapping', mono: true, showIf: is('source.kind', 'kubernetes') },
    {
      kind: 'select',
      path: 'source.size',
      label: '원 크기',
      group: 'data',
      showIf: is('source.kind', 'kubernetes'),
      options: [
        { value: 'pods', label: '파드 수' },
        { value: 'nodes', label: '노드 수' },
      ],
    },
    { kind: 'promql', path: 'source.sizeExpr', label: '크기 PromQL', group: 'data', showIf: is('source.kind', 'promql'), help: 'region 라벨이 있는 벡터 (리전별 합산)' },
    { kind: 'label', path: 'source.regionLabel', label: 'region 라벨', group: 'mapping', probe: 'source.sizeExpr', showIf: is('source.kind', 'promql') },
    { kind: 'text', path: 'source.sizeLabel', label: '크기 이름', group: 'data', showIf: is('source.kind', 'promql') },
    { kind: 'promql', path: 'source.colorExpr', label: '색 PromQL', group: 'data', optional: true, help: '리전 평균으로 색칠. 비우면 색 없음' },
    {
      kind: 'label',
      path: 'source.colorNodeLabel',
      label: '색 쿼리의 노드 이름 라벨',
      group: 'mapping',
      probe: 'source.colorExpr',
      showIf: is('source.kind', 'kubernetes'),
      help: '값이 노드 이름과 같아야 합니다 (node_exporter 의 instance 는 IP:포트라 안 맞음)',
    },
    { kind: 'text', path: 'source.colorUnit', label: '색 단위', group: 'data', suggestions: UNITS },
    { kind: 'json', path: 'coordinates', label: '추가 리전 좌표', group: 'options', placeholder: '{ "onprem-seoul": [126.98, 37.57] }', help: '내장 AWS · GCP · Azure 표에 없는 리전의 [경도, 위도]' },
    {
      kind: 'select',
      path: 'options.colorBins',
      label: '색 단계',
      group: 'options',
      options: [
        { value: 2, label: '2단계' },
        { value: 3, label: '3단계' },
        { value: 4, label: '4단계' },
      ],
    },
  ],
};

/** 상대 기간 선택지 */
export const RANGE_PRESETS = [
  { last: '1h', label: '최근 1시간' },
  { last: '6h', label: '최근 6시간' },
  { last: '24h', label: '최근 24시간' },
  { last: '7d', label: '최근 7일' },
];

/** 유형을 바꿀 때 공통 항목(클러스터·네임스페이스·기간)은 이어받는다 */
export function switchChart(from: ChartSpec, to: ChartKind): ChartSpec {
  const t = template(to);
  return { ...t, cluster: from.cluster, namespaces: from.namespaces, range: from.range } as ChartSpec;
}

/** 검증 오류 경로("query.expr")가 어느 필드에 속하는지 — 가장 길게 겹치는 필드 */
export function fieldForIssue(chart: ChartKind, issuePath: string): string | null {
  const commonPaths = ['title', 'subtitle', 'cluster', 'namespaces', 'range'];
  const all = [...commonPaths, ...FIELDS[chart].map((f) => f.path)];
  let best: string | null = null;
  for (const p of all) {
    if ((issuePath === p || issuePath.startsWith(`${p}.`)) && (!best || p.length > best.length)) best = p;
  }
  return best;
}
