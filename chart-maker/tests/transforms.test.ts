import { describe, expect, it } from 'vitest';
import { coarsen, toOHLC } from '../src/transforms/ohlc';
import { alignSeries } from '../src/transforms/align';
import { clipToRange, findConflicts, pairEvents, tasksFromArgoApps, tasksFromJobs } from '../src/transforms/intervals';
import { residualStats, samplePoints, toResiduals } from '../src/transforms/residuals';
import { parseQuantity } from '../server/connectors/kubernetes';
import { scopeQuery, sumSeries } from '../server/connectors/prometheus';

const H = 3600_000;

describe('toOHLC', () => {
  it('버킷별 시작·끝·최고·최저를 계산하고 빈 버킷은 직전 끝값으로 채운다', () => {
    const s = [
      [0, 5], [10, 9], [20, 1], [30, 4], // 버킷 0
      [2 * H + 5, 7], // 버킷 2 (1 은 비어 있음)
    ] as const;
    const c = toOHLC(s, { start: 0, end: 3 * H }, H);
    expect(c).toHaveLength(3);
    expect(c[0]).toEqual({ t: 0, open: 5, high: 9, low: 1, close: 4, count: 4 });
    expect(c[1]).toMatchObject({ open: 4, close: 4, count: 0 });
    expect(c[2]).toMatchObject({ open: 7, close: 7, count: 1 });
  });

  it('정렬되지 않은 입력과 NaN 을 처리하고 첫 샘플 이전 빈 버킷은 버린다', () => {
    const c = toOHLC([[H + 20, 2], [H + 10, 1], [H + 30, Number.NaN]], { start: 0, end: 2 * H }, H);
    expect(c).toEqual([{ t: H, open: 1, high: 2, low: 1, close: 2, count: 2 }]);
  });

  it('coarsen 은 결측 버킷을 무시하고 합친다', () => {
    const c = toOHLC([[0, 1], [H, 3], [3 * H, 2]], { start: 0, end: 4 * H }, H);
    const k = coarsen(c, 2);
    expect(k).toHaveLength(2);
    expect(k[0]).toMatchObject({ open: 1, close: 3, high: 3, low: 1, count: 2 });
    expect(k[1]).toMatchObject({ open: 2, close: 2, count: 1 });
  });
});

describe('alignSeries', () => {
  it('구간 평균으로 맞추고 샘플 없는 구간은 null', () => {
    const p = alignSeries([[0, 10], [100, 20]], [[H + 1, 5]], { start: 0, end: 2 * H }, H);
    expect(p).toEqual([{ t: 0, left: 15, right: null }, { t: H, left: null, right: 5 }]);
  });
});

describe('간트 구간 변환', () => {
  it('Job 상태를 완료·실패·진행 중으로 나누고 CronJob 이름을 쓴다', () => {
    const tasks = tasksFromJobs([
      { metadata: { name: 'a-1', namespace: 'x', uid: '1', ownerReferences: [{ kind: 'CronJob', name: 'a' }] }, status: { startTime: '2026-01-01T00:00:00Z', completionTime: '2026-01-01T00:10:00Z' } },
      { metadata: { name: 'b', namespace: 'x', uid: '2' }, status: { startTime: '2026-01-01T01:00:00Z', conditions: [{ type: 'Failed', status: 'True', lastTransitionTime: '2026-01-01T01:05:00Z' }] } },
      { metadata: { name: 'c', namespace: 'x', uid: '3' }, status: { startTime: '2026-01-01T02:00:00Z' } },
      { metadata: { name: 'pending' }, status: {} },
    ]);
    expect(tasks.map((t) => [t.label, t.status])).toEqual([
      ['a (CronJob)', 'succeeded'],
      ['b', 'failed'],
      ['c', 'running'],
    ]);
    expect(tasks[1]!.end).toBe(Date.parse('2026-01-01T01:05:00Z'));
    expect(tasks[2]!.end).toBeNull();
  });

  it('Argo CD history 와 진행 중 operation 을 배포 작업으로', () => {
    const t = tasksFromArgoApps([
      {
        metadata: { name: 'payment' },
        spec: { destination: { namespace: 'payment' } },
        status: {
          history: [{ id: 1, revision: 'abcdef1234', deployStartedAt: '2026-01-01T00:00:00Z', deployedAt: '2026-01-01T00:03:00Z' }],
          operationState: { phase: 'Running', startedAt: '2026-01-01T05:00:00Z' },
        },
      },
    ]);
    expect(t).toHaveLength(2);
    expect(t[0]).toMatchObject({ category: 'deploy', status: 'succeeded', detail: 'revision abcdef12', namespace: 'payment' });
    expect(t[1]).toMatchObject({ status: 'running', end: null });
  });

  it('cordon/uncordon 이벤트를 짝지어 유지보수 구간으로', () => {
    const ev = (reason: string, name: string, t: string) => ({ reason, involvedObject: { kind: 'Node', name }, lastTimestamp: t });
    const { tasks, unknownStart } = pairEvents(
      [
        ev('NodeSchedulable', 'n1', '2026-01-01T03:00:00Z'),
        ev('NodeNotSchedulable', 'n1', '2026-01-01T01:00:00Z'),
        ev('NodeNotSchedulable', 'n2', '2026-01-01T04:00:00Z'),
        ev('NodeSchedulable', 'n3', '2026-01-01T00:30:00Z'), // 시작 이벤트가 사라짐 (보존 기간 초과)
      ],
      { startReason: 'NodeNotSchedulable', endReason: 'NodeSchedulable', category: 'maintenance', label: (n) => n },
    );
    const by = Object.fromEntries(tasks.map((t) => [t.label, t]));
    expect(by.n1).toMatchObject({ status: 'succeeded', start: Date.parse('2026-01-01T01:00:00Z'), end: Date.parse('2026-01-01T03:00:00Z') });
    expect(by.n2).toMatchObject({ status: 'running', end: null });
    // 시작 이벤트가 없으면 시작 시각을 지어내지 않는다
    expect(by.n3).toBeUndefined();
    expect(unknownStart).toEqual(['n3']);
  });

  it('기간 밖 작업 제거, 유지보수×배포 겹침 검출', () => {
    const base = { status: 'succeeded' as const };
    const tasks = [
      { ...base, id: 'm', label: 'm', category: 'maintenance' as const, start: 10, end: 50 },
      { ...base, id: 'd', label: 'd', category: 'deploy' as const, start: 40, end: 60 },
      { ...base, id: 'j', label: 'j', category: 'job' as const, start: 200, end: 300 },
    ];
    expect(clipToRange(tasks, 0, 100).map((t) => t.id)).toEqual(['m', 'd']);
    expect(findConflicts(tasks, 1000)).toEqual([expect.objectContaining({ start: 40, end: 50 })]);
  });
});

describe('잔차', () => {
  const pts = toResiduals([
    ...Array.from({ length: 20 }, (_, i) => ({ id: `p${i}`, predicted: i, actual: i + (i % 2 ? 0.1 : -0.1) })),
    { id: 'big', predicted: 5, actual: 9 },
  ]);

  it('residual = actual − predicted, kσ 밖은 이상치', () => {
    expect(pts.find((p) => p.id === 'big')!.residual).toBe(4);
    const s = residualStats(pts, 2);
    expect(s.n).toBe(21);
    expect(s.outliers.map((p) => p.id)).toEqual(['big']);
    expect(s.trend.length).toBeGreaterThan(1);
  });

  it('표본 추출은 이상치를 항상 남기고 결정적이다', () => {
    const a = samplePoints(pts, 5, new Set(['big']), 3);
    const b = samplePoints(pts, 5, new Set(['big']), 3);
    expect(a).toHaveLength(5);
    expect(a.some((p) => p.id === 'big')).toBe(true);
    expect(a.map((p) => p.id)).toEqual(b.map((p) => p.id));
  });
});

describe('커넥터 유틸', () => {
  it('parseQuantity', () => {
    expect(parseQuantity('512Mi')).toBe(512 * 2 ** 20);
    expect(parseQuantity('1.5Gi')).toBe(1.5 * 2 ** 30);
    expect(parseQuantity('250m')).toBe(0.25);
    expect(parseQuantity('2')).toBe(2);
    expect(parseQuantity('1e3')).toBe(1000);
    expect(() => parseQuantity('1XB')).toThrow();
  });

  it('scopeQuery 는 권한 범위로 치환하고, 제한 사용자의 무범위 쿼리를 막는다', () => {
    expect(scopeQuery('up{namespace=~"$namespace"}', ['a', 'b'])).toBe('up{namespace=~"a|b"}');
    expect(scopeQuery('up{namespace=~"$namespace"}', 'all')).toBe('up{namespace=~".+"}');
    expect(() => scopeQuery('up', ['a'])).toThrow(/namespace/);
    expect(() => scopeQuery('up{namespace=~"$namespace"}', [])).toThrow();
  });

  it('sumSeries 는 같은 시각끼리 더한다', () => {
    expect(sumSeries([{ metric: {}, values: [[1, 1], [2, 2]] }, { metric: {}, values: [[2, 3]] }])).toEqual([[1, 1], [2, 5]]);
  });
});
