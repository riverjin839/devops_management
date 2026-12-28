/**
 * 차트 스펙 — Chart Maker 가 저장·버전 관리·Grafana 변환하는 단위.
 * 서버(데이터 조회)와 클라이언트(렌더링)가 같은 스키마를 공유한다.
 */
import { z } from 'zod';

// 검증 오류 문구를 한국어로 (편집 화면·API 응답에 그대로 보임). 흔한 경우는 짧은 말로, 나머지는 zod 한국어 문구
z.config({
  ...z.locales.ko(),
  customError: (iss) => {
    switch (iss.code) {
      case 'invalid_type':
      case 'invalid_union':
        return iss.input === undefined || iss.input === '' ? '필수 항목입니다' : undefined;
      case 'too_small':
        if (iss.origin === 'string') return Number(iss.minimum) <= 1 ? '비워 둘 수 없습니다' : `${iss.minimum}자 이상이어야 합니다`;
        if (iss.origin === 'array' || iss.origin === 'set') return `${iss.minimum}개 이상 골라야 합니다`;
        if (iss.origin === 'number') return iss.inclusive ? `${iss.minimum} 이상이어야 합니다` : `${iss.minimum}보다 커야 합니다`;
        return undefined;
      case 'too_big':
        if (iss.origin === 'number') return iss.inclusive ? `${iss.maximum} 이하여야 합니다` : `${iss.maximum}보다 작아야 합니다`;
        if (iss.origin === 'string') return `${iss.maximum}자 이하여야 합니다`;
        return undefined;
      case 'invalid_value':
        return `다음 중 하나여야 합니다: ${iss.values.map(String).join(', ')}`;
      case 'invalid_format':
        return iss.format === 'datetime' ? '날짜 · 시각 형식이 아닙니다 (ISO 8601, 시간대 포함)' : undefined;
      default:
        return undefined;
    }
  },
});

const isoDate = z.iso.datetime({ offset: true });

/** 고정 기간 */
export const AbsoluteRange = z.object({
  start: isoDate,
  end: isoDate,
});
/** 상대 기간 — 저장한 차트를 열 때마다 "지금" 기준으로 다시 계산 (예: 30m, 6h, 7d) */
export const RelativeRange = z.object({
  last: z.string().regex(/^[1-9][0-9]*[mhd]$/, '숫자 + m·h·d (예: 30m, 24h, 7d)'),
});
export const TimeRange = z.union([AbsoluteRange, RelativeRange]);
export type TimeRange = z.infer<typeof TimeRange>;

const UNIT_MS = { m: 60_000, h: 3600_000, d: 86_400_000 } as const;

/** 상대 기간을 now 기준 [start, end] (epoch ms) 로 */
export function absoluteRange(range: TimeRange, now: number): { start: number; end: number } {
  if ('last' in range) {
    const n = Number(range.last.slice(0, -1));
    const unit = range.last.slice(-1) as keyof typeof UNIT_MS;
    return { start: now - n * UNIT_MS[unit], end: now };
  }
  return { start: Date.parse(range.start), end: Date.parse(range.end) };
}

const Base = {
  title: z.string().min(1),
  subtitle: z.string().optional(),
  cluster: z.string().default('default'),
  /** 비어 있으면 클러스터 전체 — 클러스터 전체 조회 권한(list pods)이 있어야 하고, 없으면 403 */
  namespaces: z.array(z.string()).default([]),
  range: TimeRange,
};

/** 간트: Job·CronJob, Argo CD 동기화, 노드 유지보수(cordon~uncordon) 구간 */
export const GanttSpec = z.object({
  ...Base,
  chart: z.literal('gantt'),
  sources: z
    .array(z.enum(['jobs', 'argocd', 'nodeMaintenance']))
    .min(1)
    .default(['jobs', 'argocd', 'nodeMaintenance']),
  /** Job 라벨 셀렉터 (예: "app.kubernetes.io/part-of=batch") */
  jobLabelSelector: z.string().optional(),
  options: z
    .object({
      /** 이 개수를 넘는 행은 스크롤 영역으로 */
      maxVisibleRows: z.number().int().positive().default(20),
      sort: z.enum(['start', 'category']).default('start'),
    })
    .prefault({}),
});

/** 캔들스틱: 임의 PromQL 을 버킷 단위 OHLC 로 요약 */
export const CandlestickSpec = z.object({
  ...Base,
  chart: z.literal('candlestick'),
  query: z.object({
    /** 단일 시계열을 돌려주는 PromQL (여러 개면 sum 으로 합침) */
    expr: z.string().min(1),
    /** 원 샘플 간격(초) */
    sampleStepSec: z.number().int().positive().default(60),
    /** 캔들 하나의 폭(초) */
    bucketSec: z.number().int().positive().default(3600),
    unit: z.string().default(''),
  }),
  referenceLines: z
    .array(
      z
        .object({ label: z.string().min(1), expr: z.string().min(1).optional(), value: z.number().optional() })
        // 둘 다 없으면 서버가 그릴 값이 없다 — 편집 화면에서 바로 알 수 있게 스키마에서 거른다
        .refine((r) => r.value != null || r.expr != null, { message: '고정값 또는 PromQL 중 하나가 필요합니다' }),
    )
    .default([]),
  options: z.object({ maxCandles: z.number().int().positive().default(60) }).prefault({}),
});

const SeriesDef = z.object({
  label: z.string(),
  expr: z.string().min(1),
  unit: z.string().default(''),
  mark: z.enum(['bar', 'line']),
});

/** 이중 축: 기본은 분리 패널, 이중 축은 옵션 (두 축 모두 0 기준 고정) */
export const DualAxisSpec = z.object({
  ...Base,
  chart: z.literal('dualAxis'),
  left: SeriesDef,
  right: SeriesDef,
  stepSec: z.number().int().positive().default(3600),
  options: z.object({ layout: z.enum(['split', 'dual']).default('split') }).prefault({}),
});

/** 잔차: 예측값 vs 실측값. 기본 예측원은 VPA target, 실측은 기간 내 최대 working set */
export const ResidualSpec = z.object({
  ...Base,
  chart: z.literal('residual'),
  prediction: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('vpa'), resource: z.enum(['memory', 'cpu']).default('memory') }),
    z.object({
      kind: z.literal('promql'),
      /** pod 라벨을 가진 벡터를 돌려줘야 함 */
      predictedExpr: z.string().min(1),
      actualExpr: z.string().min(1),
      unit: z.string().default(''),
    }),
  ]),
  options: z
    .object({
      sigma: z.number().positive().default(2),
      maxPoints: z.number().int().positive().default(2000),
      maxOutlierLabels: z.number().int().nonnegative().default(5),
    })
    .prefault({}),
});

/* ───────────── 2단계 ───────────── */

/** 호라이즌: 계열(노드·파드) 수십~수백 개의 시계열을 좁은 띠로 접어 비교 */
export const HorizonSpec = z.object({
  ...Base,
  chart: z.literal('horizon'),
  query: z.object({
    /** 계열마다 하나의 시계열을 돌려주는 PromQL */
    expr: z.string().min(1),
    /** 계열 이름으로 쓸 라벨 (예: instance, node, pod) */
    seriesLabel: z.string().min(1),
    stepSec: z.number().int().positive().default(300),
    unit: z.string().default('percent'),
  }),
  /** 띠를 나눌 기준 최대값. percent = 100 고정, max = 전 계열 최대값, fixed = 지정값 */
  scale: z
    .discriminatedUnion('kind', [
      z.object({ kind: z.literal('percent') }),
      z.object({ kind: z.literal('max') }),
      z.object({ kind: z.literal('fixed'), max: z.number().positive() }),
    ])
    .default({ kind: 'percent' }),
  options: z
    .object({
      bands: z.number().int().min(2).max(4).default(3),
      maxSeries: z.number().int().positive().default(50),
      sort: z.enum(['peak', 'mean', 'name']).default('peak'),
      rowHeight: z.number().int().min(16).max(60).default(28),
    })
    .prefault({}),
});

/** 문서 원천. pep = PEP 지식 허브 운영 가이드 (PEP 화면에서 쓸 때) */
export const DocSourceName = z.enum(['git', 'confluence', 'pep']);
export type DocSourceName = z.infer<typeof DocSourceName>;

const DocSourceRef = z.object({
  /** 서버에 설정된 문서 원천 */
  source: DocSourceName,
  /** git: 하위 경로 접두어, confluence: space key, pep: 분류 */
  scope: z.string().optional(),
});

/** 덴드로그램: K8S 자원 계층 또는 문서 유사도 계층 군집 */
export const DendrogramSpec = z.object({
  ...Base,
  chart: z.literal('dendrogram'),
  source: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('resources') }),
    z.object({
      kind: z.literal('documents'),
      docs: DocSourceRef,
      linkage: z.enum(['average', 'complete', 'single']).default('average'),
      /** 이 거리(코사인 거리 0~1)에서 잘라 군집 색을 칠함 */
      cutHeight: z.number().min(0).max(1).optional(),
    }),
  ]),
  options: z.object({ maxLeaves: z.number().int().positive().default(50) }).prefault({}),
});

/** 아크 다이어그램: 문서 상호 참조 */
export const ArcSpec = z.object({
  ...Base,
  chart: z.literal('arc'),
  docs: DocSourceRef,
  options: z
    .object({
      maxNodes: z.number().int().positive().default(40),
      minWeight: z.number().int().positive().default(1),
      order: z.enum(['category', 'degree', 'name']).default('category'),
      categories: z.array(z.string()).default([]),
    })
    .prefault({}),
});

/* ───────────── 3단계 ───────────── */

/**
 * 코드 다이어그램: 네임스페이스(또는 워크로드) 간 트래픽.
 * expr 은 출발·도착 라벨을 가진 벡터를 돌려줘야 한다. $range 는 조회 기간(초)으로 치환.
 * 예) sum by (source_workload_namespace, destination_workload_namespace) (rate(istio_requests_total[$range]))
 */
export const ChordSpec = z.object({
  ...Base,
  chart: z.literal('chord'),
  query: z.object({
    expr: z.string().min(1),
    sourceLabel: z.string().min(1),
    targetLabel: z.string().min(1),
    unit: z.string().default('rps'),
  }),
  /** 도착 네임스페이스에 Ingress NetworkPolicy 가 하나도 없으면 경고 */
  checkNetworkPolicies: z.boolean().default(true),
  options: z
    .object({
      /** 이 수를 넘으면 상위 maxGroups−1 개 + "기타" (범주색 8개 한도) */
      maxGroups: z.number().int().min(2).max(8).default(8),
      includeSelf: z.boolean().default(false),
      minValue: z.number().nonnegative().default(0),
    })
    .prefault({}),
});

const Coordinates = z.record(z.string(), z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]));

/**
 * 카토그램: 리전별 규모(원 면적)와 지표(색).
 *  - kubernetes: 현재 클러스터의 노드 region 라벨 + Pod 배치 (클러스터 전체 조회 권한 필요)
 *  - promql    : region 라벨을 가진 벡터 (Thanos 등 전역 뷰로 멀티 클러스터 집계)
 */
export const CartogramSpec = z.object({
  ...Base,
  chart: z.literal('cartogram'),
  source: z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('kubernetes'),
      regionLabel: z.string().default('topology.kubernetes.io/region'),
      size: z.enum(['pods', 'nodes']).default('pods'),
      /** node 라벨을 가진 벡터 (예: 노드 CPU 사용률) → 리전 평균으로 색 */
      colorExpr: z.string().optional(),
      colorNodeLabel: z.string().default('node'),
      colorUnit: z.string().default('percent'),
    }),
    z.object({
      kind: z.literal('promql'),
      regionLabel: z.string().default('region'),
      sizeExpr: z.string().min(1),
      sizeLabel: z.string().default('파드 수'),
      colorExpr: z.string().optional(),
      colorUnit: z.string().default('percent'),
    }),
  ]),
  /** 내장 표에 없는 리전(온프레미스 등)의 [경도, 위도] */
  coordinates: Coordinates.default({}),
  options: z.object({ colorBins: z.number().int().min(2).max(4).default(4) }).prefault({}),
});

export const ChartSpec = z.discriminatedUnion('chart', [
  GanttSpec,
  CandlestickSpec,
  DualAxisSpec,
  ResidualSpec,
  HorizonSpec,
  DendrogramSpec,
  ArcSpec,
  ChordSpec,
  CartogramSpec,
]);
export type ChartSpec = z.infer<typeof ChartSpec>;
export type GanttSpec = z.infer<typeof GanttSpec>;
export type CandlestickSpec = z.infer<typeof CandlestickSpec>;
export type DualAxisSpec = z.infer<typeof DualAxisSpec>;
export type ResidualSpec = z.infer<typeof ResidualSpec>;
export type HorizonSpec = z.infer<typeof HorizonSpec>;
export type DendrogramSpec = z.infer<typeof DendrogramSpec>;
export type ArcSpec = z.infer<typeof ArcSpec>;
export type ChordSpec = z.infer<typeof ChordSpec>;
export type CartogramSpec = z.infer<typeof CartogramSpec>;

/* ───────────── 렌더러 입력 데이터 (서버 응답 형태, 시각은 epoch ms) ───────────── */

export type TaskStatus = 'succeeded' | 'failed' | 'running';
export type TaskCategory = 'job' | 'deploy' | 'maintenance';

export interface GanttTask {
  id: string;
  label: string;
  category: TaskCategory;
  status: TaskStatus;
  start: number;
  /** null = 진행 중 (now 까지 그림) */
  end: number | null;
  namespace?: string;
  detail?: string;
}

export interface Candle {
  t: number; // 버킷 시작
  open: number;
  high: number;
  low: number;
  close: number;
  /** 버킷 안 실제 샘플 수 — 0 이면 결측 */
  count: number;
}

export interface ReferenceLine {
  label: string;
  value: number;
}

export interface AlignedPoint {
  t: number;
  left: number | null;
  right: number | null;
}

export interface ResidualPoint {
  id: string;
  namespace?: string;
  predicted: number;
  actual: number;
  residual: number;
}

export interface HorizonSeries {
  key: string;
  /** start + i·step 시각의 값, 결측은 null */
  values: (number | null)[];
}

export interface TreeNode {
  id: string;
  name: string;
  /** 표시용 종류 (namespace, Deployment, 문서 분류 …) */
  kind?: string;
  /** 잎 값 (파드 수 등). 내부 노드는 렌더러가 합산 */
  value?: number;
  /** 계층 군집에서 합쳐진 거리. 있으면 x 위치를 거리로 그림 */
  height?: number;
  detail?: string;
  url?: string;
  children?: TreeNode[];
}

export interface DocNode {
  id: string;
  label: string;
  category: string;
  url?: string;
}
export interface DocLink {
  source: string;
  target: string;
  /** 양방향 참조 건수 합 */
  weight: number;
}

export interface RegionDatum {
  /** 리전 id (라벨 값) */
  id: string;
  /** 표시 이름 (도시) */
  label: string;
  lon: number;
  lat: number;
  size: number;
  color: number | null;
  /** 리전에 속한 클러스터·노드 수 등 보조 정보 */
  detail?: string;
}

export interface ChartData {
  /** warnings: 데이터 원천 한계로 빠졌거나 불완전한 부분 (화면 메모로 표시) */
  gantt: { tasks: GanttTask[]; now: number; warnings?: string[] };
  candlestick: { candles: Candle[]; references: ReferenceLine[]; unit: string };
  dualAxis: { points: AlignedPoint[] };
  residual: { points: ResidualPoint[]; unit: string };
  horizon: { start: number; stepMs: number; max: number; unit: string; series: HorizonSeries[]; omitted: number };
  dendrogram: { root: TreeNode; mode: 'hierarchy' | 'linkage'; valueLabel: string; cutHeight?: number };
  arc: { nodes: DocNode[]; links: DocLink[]; omitted: number };
  chord: {
    names: string[];
    /** matrix[i][j] = i → j 흐름 */
    matrix: number[][];
    unit: string;
    /** "기타" 로 묶인 이름 */
    folded: string[];
    /** Ingress NetworkPolicy 가 없는 도착 네임스페이스 (확인 안 했으면 null) */
    unprotected: string[] | null;
  };
  cartogram: {
    regions: RegionDatum[];
    /** 좌표를 모르는 리전·라벨 없는 노드 */
    unclassified: { id: string; size: number }[];
    sizeLabel: string;
    colorUnit: string | null;
  };
}

export type DataFor<S extends ChartSpec> = ChartData[S['chart']];
