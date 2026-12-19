import { useMemo, useState } from 'react';
import { PageHeader } from '@/components/common/PageHeader';
import { StatTile, StatTileRow } from '@/components/common/StatTile';
import {
  AlertTriangle,
  ArrowRight,
  Calculator,
} from 'lucide-react';
import { useClusters, useUpdateCluster } from '@/hooks/useCluster';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useUrlParams } from '@/hooks/useUrlParams';
import {
  ConfirmDialog,
  EmptyState,
  PageShell,
} from '@/components/common';
import { useColumnWidths } from '@/hooks/useColumnWidths';
import { MacCard } from '@/components/ui/MacCard';
import { formatApiError, cn } from '@/lib/utils';
import { fieldClass } from '@/components/ui/input';
import {
  parseCidr,
  planDivision,
  divideSubnets,
  cidrsOverlap,
  ipScope,
  maskBinary,
  formatHosts,
  DIVIDE_MIN,
  DIVIDE_MAX,
  SCOPE_BADGE,
  HUE_TOKENS,
  CLUSTER_CIDR_FIELDS,
  collectClusterRanges,
  buildClusterCidrUpdate,
  CopyButton,
  ClusterOverlapSection,
  SubnetDividerCard,
  CidrCompareCard,
  ApplyToClusterCard,
  QuickRefCard,
  type ClusterCidrField,
  type ClusterPair,
  type SubnetEntry,
} from '@/components/cidr';

// ── Main Page ─────────────────────────────────────────────────────────────────

function genId() {
  return Math.random().toString(36).slice(2, 8);
}

const DEFAULT_CIDR = '192.168.1.0/24';
const INVALID_CIDR = '잘못된 CIDR 표기입니다. 예: 192.168.1.0/24';

export function CidrCalculatorPage() {
  // 입력 CIDR 은 URL(?cidr=)과 동기화 — 새로고침·링크 공유 시 같은 값으로 열린다(§12.13).
  const [urlParams, setUrlParams] = useUrlParams({ cidr: DEFAULT_CIDR });
  const input = urlParams.cidr;
  const info = useMemo(() => parseCidr(input), [input]);
  const inputError = info ? '' : INVALID_CIDR;
  const curCidr = info ? `${info.network}/${info.prefix}` : '';

  // Subnet divider — 개수 입력은 문자열로 두고 blur 때 범위로 보정한다.
  const [divideCountText, setDivideCountText] = useState('4');
  const [division, setDivision] = useState<{ key: string; subnets: string[] } | null>(null);
  const divideCount = /^\d+$/.test(divideCountText.trim()) ? parseInt(divideCountText.trim(), 10) : NaN;
  const plan = info ? planDivision(info, divideCount) : null;
  const subnets = division && division.key === curCidr ? division.subnets : [];

  const compareColW = useColumnWidths('cidr-compare-table', {
    defaults: { label: 140, network: 180, mask: 160, hosts: 140, overlap: 220 },
    min: 60, max: 600,
  });

  // 등록 클러스터 (보이는 클러스터만 — 테넌트 격리)
  const clustersQ = useClusters();
  const clusters = useMemo(() => clustersQ.data ?? [], [clustersQ.data]);
  const clustersFailed = clustersQ.isError && !clustersQ.data;
  const clustersLoaded = Boolean(clustersQ.data);
  const { ranges: clusterRanges, unparsed: clusterUnparsed } = useMemo(
    () => collectClusterRanges(clusters),
    [clusters],
  );
  const retryClusters = () => { void clustersQ.refetch(); };

  // Apply CIDR to cluster
  const [applyClusterId, setApplyClusterId] = useState('');
  const [applyFieldKey, setApplyFieldKey] = useState<ClusterCidrField>('cidr');
  const [applyDone, setApplyDone] = useState<string | null>(null);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const updateCluster = useUpdateCluster();
  const { canOperate, hint: operateHint, withHint, ariaWithHint } = useCanOperate(applyClusterId || null);

  const applyField = CLUSTER_CIDR_FIELDS.find((f) => f.key === applyFieldKey) ?? CLUSTER_CIDR_FIELDS[0];
  const applyCluster = clusters.find((c) => c.id === applyClusterId);
  const applyCurrentValue = (applyCluster?.[applyField.key] ?? '').trim();
  const applyConflicts = useMemo(() => {
    if (!curCidr || !applyClusterId) return [];
    // 같은 클러스터의 같은 필드는 이번 저장으로 바뀌므로 제외한다. 같은 클러스터의 다른 대역은 포함.
    return clusterRanges.filter(
      (r) => !(r.clusterId === applyClusterId && r.field === applyFieldKey) && cidrsOverlap(curCidr, r.cidr),
    );
  }, [curCidr, applyClusterId, applyFieldKey, clusterRanges]);
  const applyNeedsConfirm =
    (applyCurrentValue !== '' && applyCurrentValue !== curCidr) || applyConflicts.length > 0;

  const doApply = () => {
    if (!applyCluster || !info) return;
    setApplyError(null);
    setApplyDone(null);
    const name = applyCluster.name;
    const label = applyField.label;
    const saved = curCidr;
    updateCluster.mutate(
      { id: applyCluster.id, data: buildClusterCidrUpdate(applyField.key, info) },
      {
        onSuccess: () => {
          setConfirmOpen(false);
          setApplyDone(`${name} · ${label}을 ${saved}로 저장했습니다`);
        },
        onError: (err) => {
          setConfirmOpen(false);
          setApplyError(formatApiError(err, '저장하지 못했습니다'));
        },
      },
    );
  };

  const handleApplyClick = () => {
    if (!applyCluster || !info || !canOperate) return;
    if (applyNeedsConfirm) setConfirmOpen(true);
    else doApply();
  };

  // Multi-CIDR comparator
  const [entries, setEntries] = useState<SubnetEntry[]>([
    { id: genId(), cidr: '10.0.0.0/8', label: '클러스터 A' },
    { id: genId(), cidr: '172.16.0.0/12', label: '클러스터 B' },
  ]);

  const handleCalculate = (value: string) => {
    setUrlParams({ cidr: value });
  };

  const commitDivideCount = () => {
    const n = Number.isFinite(divideCount) ? divideCount : DIVIDE_MIN;
    setDivideCountText(String(Math.min(DIVIDE_MAX, Math.max(DIVIDE_MIN, n))));
  };

  const handleDivide = () => {
    if (!info || !plan || !plan.ok) return;
    setDivision({ key: curCidr, subnets: divideSubnets(info, plan.newPrefix, plan.actual) });
  };

  const addEntry = () => {
    setEntries((prev) => [...prev, { id: genId(), cidr: '10.0.0.0/24', label: `네트워크 ${prev.length + 1}` }]);
  };

  const updateEntry = (id: string, field: keyof SubnetEntry, value: string) => {
    setEntries((prev) => prev.map((e) => (e.id === id ? { ...e, [field]: value } : e)));
  };

  const removeEntry = (id: string) => {
    setEntries((prev) => prev.filter((e) => e.id !== id));
  };

  // Derived
  const scope = info ? SCOPE_BADGE[ipScope(info.network)] : null;
  const sliderPct = info ? (info.prefix / 32) * 100 : 0;

  const currentPairs: ClusterPair[] = useMemo(() => {
    if (!curCidr) return [];
    return clusterRanges
      .filter((r) => cidrsOverlap(curCidr, r.cidr))
      .map((r, i) => ({
        key: `${r.clusterId}-${r.field}-${i}`,
        leftLabel: '현재 입력',
        leftCidr: curCidr,
        rightLabel: `${r.clusterName} · ${r.band}`,
        rightCidr: r.cidr,
      }));
  }, [curCidr, clusterRanges]);

  /**
   * 비교 테이블의 충돌 그룹별 색상 매핑.
   * 같은 충돌 그룹(서로 겹치는 entry 들의 집합) 은 같은 hue 를 공유해
   * "어느 행끼리 겹치는지" 한눈에 파악할 수 있게 한다.
   */
  const entryHueMap = useMemo(() => {
    const palette: Array<keyof typeof HUE_TOKENS> = ['amber', 'rose', 'fuchsia', 'orange', 'cyan'];
    const groups: string[][] = [];
    const visited = new Set<string>();
    for (const e of entries) {
      if (visited.has(e.id)) continue;
      const stack = [e.id];
      const group: string[] = [];
      while (stack.length > 0) {
        const cur = stack.pop()!;
        if (visited.has(cur)) continue;
        visited.add(cur);
        group.push(cur);
        const curEntry = entries.find((x) => x.id === cur);
        if (!curEntry) continue;
        for (const other of entries) {
          if (other.id === cur || visited.has(other.id)) continue;
          if (cidrsOverlap(curEntry.cidr, other.cidr)) {
            stack.push(other.id);
          }
        }
      }
      if (group.length > 1) groups.push(group);
    }
    const map: Record<string, keyof typeof HUE_TOKENS> = {};
    groups.forEach((ids, gi) => {
      const hue = palette[gi % palette.length];
      ids.forEach((id) => { map[id] = hue; });
    });
    return map;
  }, [entries]);

  const entryPairs: ClusterPair[] = useMemo(() => {
    const out: ClusterPair[] = [];
    for (const entry of entries) {
      if (!parseCidr(entry.cidr)) continue;
      clusterRanges.forEach((r, i) => {
        if (cidrsOverlap(entry.cidr, r.cidr)) {
          out.push({
            key: `${entry.id}-${r.clusterId}-${r.field}-${i}`,
            leftLabel: entry.label || entry.cidr,
            leftCidr: entry.cidr,
            rightLabel: `${r.clusterName} · ${r.band}`,
            rightCidr: r.cidr,
            hue: entryHueMap[entry.id],
          });
        }
      });
    }
    return out;
  }, [entries, clusterRanges, entryHueMap]);

  const inputBaseCls =
    cn(fieldClass, 'h-8 px-3 text-sm font-mono tabular-nums transition-colors');

  const ScopeIcon = scope?.icon;

  return (
    <div className="app-min-h-screen bg-background">
      <PageShell density="hub" className="space-y-5">
        {/* ── Page Header ─────────────────────────────────────────────────── */}
        <PageHeader
          icon={Calculator}
          title="CIDR 계산기"
          description="서브넷 계산 · 분할 · 충돌 검사"
          actions={
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-chart-1" /> 사설(RFC1918)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-chart-3" /> 공인
              </span>
            </div>
          }
        />

        {/* ── HERO: input + summary ──────────────────────────────────────── */}
        <MacCard title="CIDR 입력" bodyPadding="p-0">
          <div className="grid grid-cols-1 lg:grid-cols-[1.05fr,1fr] divide-y lg:divide-y-0 lg:divide-x divide-border">
            {/* Left: input + slider */}
            <div className="p-5 lg:p-6">
              <label
                htmlFor="cidr-input-main"
                className="block text-xs font-medium text-muted-foreground mb-2"
              >
                CIDR 표기
              </label>
              <div className="relative">
                <input
                  id="cidr-input-main"
                  type="text"
                  value={input}
                  onChange={(e) => handleCalculate(e.target.value)}
                  placeholder="192.168.1.0/24"
                  spellCheck={false}
                  aria-invalid={Boolean(inputError)}
                  className={cn(
                    fieldClass,
                    'w-full px-4 py-3 pr-36 text-lg font-mono tabular-nums transition-colors',
                    inputError && 'border-status-critical/60 focus-visible:ring-status-critical/30',
                  )}
                />
                {info && scope && ScopeIcon && (
                  <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                    <span className="px-2 py-0.5 text-xs font-semibold rounded-md bg-primary/10 text-primary border border-primary/20">
                      클래스 {info.ipClass.split(' ')[0]}
                    </span>
                    <span
                      className={`px-2 py-0.5 text-xs font-semibold rounded-md border inline-flex items-center gap-1 ${scope.cls}`}
                    >
                      <ScopeIcon className="w-2.5 h-2.5" />
                      {scope.label}
                    </span>
                  </div>
                )}
              </div>

              {inputError && (
                <p className="mt-2 text-sm text-status-critical inline-flex items-center gap-1.5">
                  <AlertTriangle className="w-3 h-3" />
                  {inputError}
                </p>
              )}

              {/* Address space slider */}
              {info && (
                <div className="mt-6">
                  <div className="flex items-center justify-between text-xs font-medium text-muted-foreground mb-2">
                    <span>주소 공간</span>
                    <span className="font-mono tabular-nums">/{info.prefix}</span>
                  </div>
                  <div className="relative h-2 bg-secondary rounded-full overflow-visible">
                    <div
                      className="absolute inset-y-0 left-0 bg-primary rounded-full"
                      style={{ width: `${sliderPct}%` }}
                    />
                    <div
                      className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 bg-card border-2 border-primary rounded-full transition-[left]"
                      style={{ left: `${sliderPct}%` }}
                      aria-hidden
                    />
                  </div>
                  <div className="flex justify-between text-xs text-muted-foreground mt-2 font-mono tabular-nums">
                    <span>/0</span>
                    <span>/8</span>
                    <span>/16</span>
                    <span>/24</span>
                    <span>/32</span>
                  </div>
                </div>
              )}
            </div>

            {/* Right: summary numbers */}
            {info ? (
              <div className="p-5 lg:p-6 bg-muted/30">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <div className="text-xs font-medium text-muted-foreground mb-1">
                      사용 가능 호스트
                    </div>
                    <div className="text-xl font-semibold tabular-nums text-foreground leading-none">
                      {formatHosts(info.usableHosts)}
                    </div>
                    <div className="text-xs text-muted-foreground mt-1.5 font-mono tabular-nums">
                      {info.usableHosts.toLocaleString()}개 주소
                    </div>
                  </div>
                  <div>
                    <div className="text-xs font-medium text-muted-foreground mb-1">
                      전체 주소
                    </div>
                    <div className="text-xl font-semibold tabular-nums text-foreground leading-none">
                      {formatHosts(info.totalHosts)}
                    </div>
                    <div className="text-xs text-muted-foreground mt-1.5 font-mono tabular-nums">
                      2<sup>{32 - info.prefix}</sup>개 주소
                    </div>
                  </div>
                </div>

                <div className="mt-4 pt-4 border-t border-border">
                  <div className="text-xs font-medium text-muted-foreground mb-2">
                    호스트 범위
                  </div>
                  <div className="flex items-center gap-2 font-mono tabular-nums text-sm">
                    <span className="text-foreground font-medium">{info.firstHost}</span>
                    <ArrowRight className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                    <span className="text-foreground font-medium">{info.lastHost}</span>
                    <CopyButton value={`${info.firstHost} - ${info.lastHost}`} className="ml-auto" />
                  </div>
                </div>
              </div>
            ) : (
              <div className="bg-muted/30 flex items-center justify-center">
                <EmptyState
                  compact
                  icon={Calculator}
                  title="결과 없음"
                  description="CIDR을 입력하면 결과가 여기에 표시됩니다."
                />
              </div>
            )}
          </div>
        </MacCard>

        {/* ── Network Details (tiles + binary mask) ──────────────────────── */}
        {info && (
          <MacCard title="네트워크 정보">
            <StatTileRow>
              <StatTile label="네트워크" value={curCidr} hint={<CopyButton value={curCidr} />} />
              <StatTile label="브로드캐스트" value={info.broadcast} hint={<CopyButton value={info.broadcast} />} />
              <StatTile label="서브넷 마스크" value={info.mask} hint={<CopyButton value={info.mask} />} />
              <StatTile label="와일드카드" value={info.wildcard} hint={<CopyButton value={info.wildcard} />} />
            </StatTileRow>

            {/* Binary mask visualization */}
            <div className="mt-4 p-3.5 bg-secondary/40 border border-border rounded-md">
              <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  이진 마스크
                </span>
                <div className="flex items-center gap-3 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-sm bg-primary" />
                    네트워크 비트 ({info.prefix})
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-sm bg-muted-foreground/30" />
                    호스트 비트 ({32 - info.prefix})
                  </span>
                </div>
              </div>
              <div className="font-mono text-sm tabular-nums tracking-tight flex flex-wrap items-center gap-x-2.5 gap-y-1">
                {maskBinary(info.mask).map((octet, i) => (
                  <span key={i} className="inline-flex items-center">
                    <span className="inline-flex">
                      {octet.split('').map((bit, j) => {
                        const bitIdx = i * 8 + j;
                        const isNetwork = bitIdx < info.prefix;
                        return (
                          <span
                            key={j}
                            className={
                              isNetwork
                                ? 'text-primary font-semibold'
                                : 'text-muted-foreground'
                            }
                          >
                            {bit}
                          </span>
                        );
                      })}
                    </span>
                    {i < 3 && <span className="text-border ml-2">·</span>}
                  </span>
                ))}
              </div>
            </div>

            {/* Cluster overlap — "현재 입력 ↔ 클러스터 · 대역" 형태로 양쪽을 함께 보여준다 */}
            <ClusterOverlapSection
              failed={clustersFailed}
              error={clustersQ.error}
              onRetry={retryClusters}
              loaded={clustersLoaded}
              visibleCount={clusters.length}
              unparsed={clusterUnparsed}
              pairs={currentPairs}
              conflictTitle={`등록 클러스터 대역과 겹침 — ${currentPairs.length}건`}
              gridCls="grid grid-cols-1 sm:grid-cols-2 gap-1.5"
            />
          </MacCard>
        )}

        {/* ── Body grid: Subnet divider + Compare | Apply + Quick ref ───── */}
        <div className="grid grid-cols-1 xl:grid-cols-[1.5fr,1fr] gap-5 items-start">
          {/* LEFT column */}
          <div className="space-y-5 min-w-0">
            {/* Subnet divider */}
            {info && plan && (
              <SubnetDividerCard
                plan={plan}
                curCidr={curCidr}
                subnets={subnets}
                divideCountText={divideCountText}
                setDivideCountText={setDivideCountText}
                commitDivideCount={commitDivideCount}
                handleDivide={handleDivide}
                inputBaseCls={inputBaseCls}
              />
            )}

            {/* Multi-CIDR comparator — 같은 충돌 그룹은 같은 색으로 묶어 표시 */}
            {/* D-122: 설명+추가 버튼 수제 행 → 추가 버튼은 헤더 actions, 설명은 본문 첫 줄 */}
            <CidrCompareCard
              entries={entries}
              entryHueMap={entryHueMap}
              addEntry={addEntry}
              updateEntry={updateEntry}
              removeEntry={removeEntry}
              inputBaseCls={inputBaseCls}
              compareColW={compareColW}
              clustersFailed={clustersFailed}
              clustersQ={clustersQ}
              retryClusters={retryClusters}
              clustersLoaded={clustersLoaded}
              clusters={clusters}
              clusterUnparsed={clusterUnparsed}
              entryPairs={entryPairs}
            />
          </div>

          {/* RIGHT column */}
          <div className="space-y-5 min-w-0">
            {/* Apply to cluster — DB 메타 저장(폼 저장)이라 §12.9.1 실행 로그 대상이 아니다 */}
            {info && (clusters.length > 0 || clustersFailed) && (
              <ApplyToClusterCard
                info={info}
                curCidr={curCidr}
                clusters={clusters}
                clustersFailed={clustersFailed}
                clustersQ={clustersQ}
                retryClusters={retryClusters}
                clusterUnparsed={clusterUnparsed}
                applyClusterId={applyClusterId}
                setApplyClusterId={setApplyClusterId}
                applyFieldKey={applyFieldKey}
                setApplyFieldKey={setApplyFieldKey}
                applyField={applyField}
                applyCurrentValue={applyCurrentValue}
                applyConflicts={applyConflicts}
                applyDone={applyDone}
                setApplyDone={setApplyDone}
                applyError={applyError}
                setApplyError={setApplyError}
                handleApplyClick={handleApplyClick}
                updateCluster={updateCluster}
                canOperate={canOperate}
                operateHint={operateHint}
                withHint={withHint}
                ariaWithHint={ariaWithHint}
              />
            )}

            {/* Quick reference */}
            <QuickRefCard
              input={input}
              handleCalculate={handleCalculate}
            />
          </div>
        </div>
      </PageShell>

      <ConfirmDialog
        open={confirmOpen}
        title="클러스터 CIDR 덮어쓰기"
        description={
          applyCluster
            ? `${applyCluster.name} · ${applyField.label}: 현재 ${applyCurrentValue || '없음'} → ${curCidr}, 겹침 ${applyConflicts.length}건`
            : undefined
        }
        confirmLabel="저장"
        danger={applyConflicts.length > 0}
        busy={updateCluster.isPending}
        onConfirm={doApply}
        onCancel={() => setConfirmOpen(false)}
      >
        {applyConflicts.length > 0 && (
          <ul className="mt-2 space-y-0.5 text-xs text-muted-foreground">
            {applyConflicts.slice(0, 8).map((r, i) => (
              <li key={`${r.clusterId}-${r.field}-${i}`}>
                {r.clusterName} · {r.band}: <span className="font-mono tabular-nums">{r.cidr}</span>
              </li>
            ))}
            {applyConflicts.length > 8 && <li>외 {applyConflicts.length - 8}건</li>}
          </ul>
        )}
      </ConfirmDialog>
    </div>
  );
}
