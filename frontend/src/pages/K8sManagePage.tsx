import { CLUSTER_BASE } from '@/lib/clusterHref';
import { useMemo, useState } from 'react';
import { PageHeader } from '@/components/common/PageHeader';
import { useClusterRouteParam } from '@/hooks/useClusterRouteParam';
import { Boxes, CheckCircle2, AlertTriangle, ChevronRight } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MacCard } from '@/components/ui/MacCard';
import { ClusterSidebar } from '@/components/common/ClusterSidebar';
import { ConfirmDialog, PageShell } from '@/components/common';
import { useRunLog, runLogged } from '@/hooks/useRunLog';
import { RoleGate } from '@/components/auth/RoleGate';
import { useClusters } from '@/hooks/useCluster';
import { k8sResourcesApi } from '@/services/api';
import { HelmReleaseDrawer } from '@/components/k8s-helm';
import { PodTerminal } from '@/components/k8s/PodTerminal';
import { EventsStream } from '@/components/k8s/EventsStream';
import { useNsSelection } from '@/hooks/useNsPrefs';
import { NamespaceDashboardPanel } from '@/components/k8s-manage/NamespaceDashboardPanel';
import type { K8sResourceCapability, K8sCrdInfo } from '@/types';
import { fieldClass } from '@/components/ui/input';
import { cn, formatNumber } from '@/lib/utils';
import { errMsg, type NavLeaf, NAV, ALL_LEAVES, type DetailTarget, ResourceTablePanel, OverviewPanel, HelmPanel, CrdPanel, DetailDrawer, NodesPanel, PodsPanel } from '@/components/k8s-manage';

// 확인 다이얼로그를 통과해야 하는 위험 동작 (D-022)
type PendingAction =
  | { type: 'scale'; kind: string; ns: string; name: string }
  | { type: 'restart'; kind: string; ns: string; name: string }
  | { type: 'delete'; kind: string; ns: string; name: string }
  | { type: 'drain'; name: string };

export function K8sManagePage() {
  const queryClient = useQueryClient();
  const { data: clusters = [] } = useClusters();
  // 클러스터 선택은 URL(`/k8s-manage/:clusterId`)에 담기지만, 아일랜드 패널로 임베드되면
  // URL 이동이 앱 전체를 아일랜드 밖으로 끌고 나가므로 로컬 state 로 대체된다.
  const { clusterId, selectCluster } = useClusterRouteParam('/k8s-manage', clusters);

  const cluster = clusters.find((c) => c.id === clusterId);

  const [activeLeaf, setActiveLeaf] = useState('pods');
  // 좌측 내비 대분류 접기 — 마지막 저장 상태를 localStorage 에 유지(useColumnPrefs 와 동일 패턴).
  const NAV_COLLAPSE_KEY = 'pep:k8s:navCollapsed';
  const [collapsedCats, setCollapsedCats] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem(NAV_COLLAPSE_KEY);
      if (raw) return new Set(JSON.parse(raw) as string[]);
    } catch { /* 손상된 값 → 기본 전체 펼침 */ }
    return new Set();
  });
  const toggleCatCollapse = (catId: string) => {
    setCollapsedCats((prev) => {
      const next = new Set(prev);
      if (next.has(catId)) next.delete(catId); else next.add(catId);
      try { localStorage.setItem(NAV_COLLAPSE_KEY, JSON.stringify([...next])); } catch { /* quota 등 → 세션 내 상태만 유지 */ }
      return next;
    });
  };
  // 비어있으면 전체. 계정·클러스터별로 서버에 기억되고 허브 탭·내부 탭이 같은 선택을 공유한다(useNsSelection).
  const nsSel = useNsSelection(clusterId);
  const selectedNs = useMemo(() => new Set(nsSel.selected), [nsSel.selected]);
  const setSelectedNs = nsSel.setSelectedSet;
  const [search, setSearch] = useState('');
  const [detail, setDetail] = useState<DetailTarget | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [actionMsg, setActionMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  // 실행 로그(D-089/D-135) — scale/restart/drain 실행의 요청·대기·결과(drain 은 파드별 줄). 펼침 여부는 사용자가 정한다.
  const runLog = useRunLog();
  // 위험 동작(scale/restart/delete/drain)은 native prompt/confirm 대신 테마·포커스 확보된
  // ConfirmDialog 로 확인받는다 (D-022). scale 은 정수 입력을 다이얼로그 안에서 받는다.
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [scaleInput, setScaleInput] = useState('1');
  const [terminalPod, setTerminalPod] = useState<{ namespace: string; name: string } | null>(null);
  const [selectedCrd, setSelectedCrd] = useState<K8sCrdInfo | null>(null);

  const leaf = ALL_LEAVES.find((l) => l.id === activeLeaf) ?? ALL_LEAVES[0];

  // capabilities — kind 별 가능한 쓰기 동작
  const { data: capsData } = useQuery({
    queryKey: ['k8s-caps', clusterId],
    queryFn: async () => (await k8sResourcesApi.capabilities(clusterId)).data,
    enabled: !!clusterId,
    staleTime: 5 * 60_000,
  });
  const caps: Record<string, K8sResourceCapability> = capsData?.capabilities ?? {};

  // 종류 가용성 — 클러스터에 실제 존재하는 종류만 nav 노출 (없으면 전체 노출 폴백)
  const { data: availData } = useQuery({
    queryKey: ['k8s-avail', clusterId],
    queryFn: async () => (await k8sResourcesApi.kindAvailability(clusterId)).data,
    enabled: !!clusterId,
    staleTime: 60_000,
    retry: false,
  });
  const avail = availData?.kinds;
  const isLeafVisible = (lf: NavLeaf): boolean => {
    if (lf.mode !== 'kind' || !lf.kind) return true;       // overview/events/helm/crd 항상 노출
    if (!avail) return true;                                // 미로딩/에러 → 전체 노출 폴백
    return avail[lf.kind]?.present ?? false;                // 존재하는 종류만
  };
  const visibleCats = NAV
    .map((cat) => ({ ...cat, leaves: cat.leaves.filter(isLeafVisible) }))
    .filter((cat) => cat.leaves.length > 0);

  const flash = (kind: 'ok' | 'err', text: string) => {
    setActionMsg({ kind, text });
    window.setTimeout(() => setActionMsg(null), 4000);
  };

  const reloadList = () => {
    queryClient.invalidateQueries({ queryKey: ['k8s-mng-list', clusterId] });
  };

  // ── 쓰기 액션 핸들러 — 실행 대신 확인 다이얼로그를 연다 ──────────────────────
  const doScale = (kind: string, ns: string, name: string) => { setScaleInput('1'); setPending({ type: 'scale', kind, ns, name }); };
  const doRestart = (kind: string, ns: string, name: string) => setPending({ type: 'restart', kind, ns, name });
  const doDelete = (kind: string, ns: string, name: string) => setPending({ type: 'delete', kind, ns, name });
  const doDrain = (name: string) => setPending({ type: 'drain', name });
  // cordon/uncordon 은 되돌릴 수 있는 토글이라 즉시 실행(확인 불필요)
  const doCordon = async (name: string, unschedulable: boolean) => {
    const action = unschedulable ? 'cordon' : 'uncordon';
    const r = await runLogged(runLog, {
      title: unschedulable ? 'Node Cordon' : 'Node Uncordon',
      fn: () => k8sResourcesApi.cordon(clusterId, name, unschedulable)
    });
    if (r.ok) { flash('ok', `${name} ${action} 완료`); reloadList(); } else if (!r.aborted) flash('err', errMsg(r.error));
  };
  // 확인 후 실제 실행
  const executePending = async () => {
    const p = pending;
    if (!p) return;
    if (p.type === 'scale') {
      const n = Number(scaleInput);
      if (!Number.isInteger(n) || n < 0) { flash('err', 'replicas 는 0 이상의 정수여야 합니다.'); return; } // 다이얼로그 유지
    }
    setPending(null);
    if (p.type === 'scale') {
      const replicas = Number(scaleInput);
      const r = await runLogged(runLog, {
        title: 'Replicas 조정',
        fn: () => k8sResourcesApi.scale(clusterId, p.kind, p.ns, p.name, replicas)
      });
      if (r.ok) { flash('ok', `${p.name} → replicas ${replicas}`); reloadList(); } else if (!r.aborted) flash('err', errMsg(r.error));
      return;
    }
    if (p.type === 'restart') {
      const r = await runLogged(runLog, {
        title: 'Rollout Restart',
        fn: () => k8sResourcesApi.restart(clusterId, p.kind, p.ns, p.name)
      });
      if (r.ok) { flash('ok', `${p.name} 재시작 트리거됨`); reloadList(); } else if (!r.aborted) flash('err', errMsg(r.error));
      return;
    }
    if (p.type === 'drain') {
      const r = await runLogged(runLog, {
        title: 'Node Drain',
        fn: async () => (await k8sResourcesApi.drain(clusterId, p.name)).data
      });
      if (r.ok) {
        flash(r.data.ok ? 'ok' : 'err',
          `drain: evicted ${formatNumber(r.data.evicted.length)} · skipped ${formatNumber(r.data.skipped.length)} · errors ${formatNumber(r.data.errors.length)}`);
        reloadList();
      } else if (!r.aborted) flash('err', errMsg(r.error));
      return;
    }
    if (p.type === 'delete') {
      const r = await runLogged(runLog, {
        title: '리소스 삭제',
        fn: () => k8sResourcesApi.remove(clusterId, p.kind, p.ns, p.name)
      });
      if (r.ok) { flash('ok', `${p.name} 삭제됨`); reloadList(); } else if (!r.aborted) flash('err', errMsg(r.error));
    }
  };
  const doApply = async () => {
    if (!detail || detail.kind !== 'k8s' || !detail.resourceKind) return;
    const r = await runLogged(runLog, {
      title: 'YAML 적용',
      fn: () => k8sResourcesApi.apply(clusterId, detail.resourceKind!, detail.namespace, detail.name, draft)
    });
    if (r.ok) {
      flash('ok', `${detail.name} 적용됨`);
      setEditing(false);
      reloadList();
      queryClient.invalidateQueries({ queryKey: ['k8s-mng-yaml'] });
    } else if (!r.aborted) flash('err', errMsg(r.error));
  };

  const closeDetail = () => { setDetail(null); setEditing(false); setDraft(''); };

  return (
    <div className="app-min-h-screen bg-background">
      <PageShell density="console" as="div" className="flex gap-3">
        {/* 클러스터 선택 레일 */}
        <div className="sticky top-4 self-start empty:hidden">
          <ClusterSidebar
            clusters={clusters}
            selectedId={clusterId || null}
            onSelect={selectCluster}
            iconOnly
          />
        </div>

        {/* Lens 식 카테고리 내비 */}
        <div className="sticky top-4 self-start w-52 flex-shrink-0">
          <MacCard title="K8S 상세 관리" bodyPadding="p-2">
            <nav className="space-y-1">
              {visibleCats.map((cat) => {
                const Icon = cat.icon;
                const single = cat.leaves.length === 1;
                if (single) {
                  const lf = cat.leaves[0];
                  const active = activeLeaf === lf.id;
                  return (
                    <button
                      key={cat.id}
                      onClick={() => { setActiveLeaf(lf.id); setSelectedCrd(null); }}
                      className={`w-full flex items-center gap-2 px-2 py-1 rounded-lg text-sm font-medium ${active ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-secondary/60'}`}
                    >
                      <Icon className="w-3.5 h-3.5 flex-shrink-0" />
                      <span className="truncate">{cat.label}</span>
                    </button>
                  );
                }
                const isActiveInCat = cat.leaves.some((lf) => lf.id === activeLeaf);
                const isCollapsed = collapsedCats.has(cat.id) && !isActiveInCat;
                return (
                  <div key={cat.id}>
                    <button
                      type="button"
                      onClick={() => toggleCatCollapse(cat.id)}
                      aria-expanded={!isCollapsed}
                      className="w-full flex items-center gap-1.5 px-2 py-0.5 rounded text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-secondary/40"
                    >
                      <Icon className="w-3 h-3 flex-shrink-0" />
                      <span className="flex-1 text-left truncate">{cat.label}</span>
                      <ChevronRight className={`w-3 h-3 flex-shrink-0 transition-transform ${isCollapsed ? '' : 'rotate-90'}`} />
                    </button>
                    {!isCollapsed && (
                      <div>
                        {cat.leaves.map((lf) => {
                          const active = activeLeaf === lf.id;
                          const cnt = lf.kind ? avail?.[lf.kind]?.count : undefined;
                          const more = lf.kind ? avail?.[lf.kind]?.truncated : false;
                          return (
                            <button
                              key={lf.id}
                              onClick={() => { setActiveLeaf(lf.id); setSelectedCrd(null); }}
                              className={`w-full flex items-center gap-1 pl-7 pr-2 py-0.5 rounded-lg text-sm ${active ? 'bg-primary/15 text-primary font-semibold' : 'text-muted-foreground hover:bg-secondary/60'}`}
                            >
                              <span className="flex-1 text-left truncate">{lf.label}</span>
                              {cnt != null && (
                                <span className="text-xs tabular-nums rounded bg-secondary px-1.5 py-0.5 text-muted-foreground">{formatNumber(cnt)}{more ? '+' : ''}</span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </nav>
          </MacCard>
        </div>

        {/* 본문 */}
        <div className="flex-1 min-w-0 space-y-3">
          <PageHeader
            back={{ to: clusterId ? `${CLUSTER_BASE}/${clusterId}` : '/', label: 'K8S 운영' }}
            icon={Boxes}
            title={<>{cluster ? cluster.name : '클러스터'} — {leaf.label}</>}
            titleExtra={
              <RoleGate allow={['admin', 'operator']} fallback={
                <span className="text-xs rounded px-1.5 py-0.5 bg-muted text-muted-foreground">읽기 전용 (viewer)</span>
              }>
                <span className="text-xs rounded px-1.5 py-0.5 bg-secondary text-muted-foreground">쓰기 가능 (operator)</span>
              </RoleGate>
            }
          />

          {actionMsg && (
            <div className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm ${actionMsg.kind === 'ok' ? 'bg-status-healthy/10 text-status-healthy' : 'bg-status-critical/10 text-status-critical'}`}>
              {actionMsg.kind === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
              {actionMsg.text}
            </div>
          )}

          {leaf.mode === 'kind' && leaf.kind === 'nodes' && (
            <NodesPanel
              clusterId={clusterId}
              onOpenDetail={(name) => { setDetail({ kind: 'k8s', resourceKind: 'nodes', namespace: '-', name, editable: false }); setEditing(false); }}
              onCordon={doCordon}
              onDrain={doDrain}
            />
          )}
          {nsSel.ready && leaf.mode === 'kind' && leaf.kind === 'pods' && (
            <PodsPanel
              clusterId={clusterId}
              caps={caps.pods}
              selectedNs={selectedNs}
              setSelectedNs={setSelectedNs}
              search={search}
              setSearch={setSearch}
              onOpenDetail={(row) => { setDetail({ kind: 'k8s', resourceKind: 'pods', namespace: row.namespace || '-', name: row.name, editable: !!caps.pods?.editable }); setEditing(false); }}
              onDelete={doDelete}
              onTerminal={(ns, name) => setTerminalPod({ namespace: ns, name })}
            />
          )}
          {nsSel.ready && leaf.mode === 'kind' && leaf.kind && leaf.kind !== 'nodes' && leaf.kind !== 'pods' && (
            <ResourceTablePanel
              key={leaf.kind} // 열 설정·창 상태는 종류마다 따로다
              clusterId={clusterId}
              kind={leaf.kind}
              caps={caps[leaf.kind]}
              selectedNs={selectedNs}
              setSelectedNs={setSelectedNs}
              search={search}
              setSearch={setSearch}
              onOpenDetail={(row, editable) => {
                setDetail({ kind: 'k8s', resourceKind: leaf.kind!, namespace: row.namespace || '-', name: row.name, editable });
                setEditing(false);
              }}
              onScale={doScale}
              onRestart={doRestart}
              onDelete={doDelete}
              onCordon={doCordon}
              onDrain={doDrain}
              onTerminal={(ns, name) => setTerminalPod({ namespace: ns, name })}
            />
          )}

          {nsSel.ready && leaf.mode === 'nsdash' && (
            <NamespaceDashboardPanel
              clusterId={clusterId}
              caps={caps}
              avail={avail}
              onOpenDetail={(kind, row, editable) => {
                setDetail({ kind: 'k8s', resourceKind: kind, namespace: row.namespace || '-', name: row.name, editable });
                setEditing(false);
              }}
              onScale={doScale}
              onRestart={doRestart}
              onDelete={doDelete}
              onTerminal={(ns, name) => setTerminalPod({ namespace: ns, name })}
              onOpenHelm={(r) => setDetail({ kind: 'helm', namespace: r.namespace, name: r.name })}
              onOpenCrdObject={(crd, row) => setDetail({
                kind: 'crd', group: crd.group, version: crd.version, plural: crd.plural,
                namespace: row.namespace || '-', name: row.name,
              })}
            />
          )}

          {leaf.mode === 'overview' && <OverviewPanel clusterId={clusterId} />}
          {leaf.mode === 'events' && (
            <EventsStream clusterId={clusterId} selectedNs={selectedNs} onSelectedNsChange={setSelectedNs} />
          )}
          {leaf.mode === 'helm' && (
            <HelmPanel clusterId={clusterId} onOpen={(r) => setDetail({ kind: 'helm', namespace: r.namespace, name: r.name })} />
          )}
          {leaf.mode === 'crd' && (
            <CrdPanel
              clusterId={clusterId}
              selectedCrd={selectedCrd}
              setSelectedCrd={setSelectedCrd}
              onOpenObject={(crd, row) => setDetail({
                kind: 'crd', group: crd.group, version: crd.version, plural: crd.plural,
                namespace: row.namespace || '-', name: row.name,
              })}
            />
          )}
        </div>
      </PageShell>

      {/* 상세 / YAML 드로어 */}
      {detail?.kind === 'helm' && (
        <HelmReleaseDrawer clusterId={clusterId} namespace={detail.namespace} name={detail.name} onClose={closeDetail} />
      )}
      {detail && detail.kind !== 'helm' && (
        <DetailDrawer
          clusterId={clusterId}
          detail={detail}
          editing={editing}
          draft={draft}
          setDraft={setDraft}
          onStartEdit={(yamlText) => { setEditing(true); setDraft(yamlText); }}
          onCancelEdit={() => setEditing(false)}
          onApply={doApply}
          onClose={closeDetail}
          onOpenRelated={(it) => {
            setDetail({ kind: 'k8s', resourceKind: it.kind, namespace: it.namespace || '-', name: it.name, editable: !!caps[it.kind]?.editable });
            setEditing(false);
          }}
        />
      )}

      {/* 파드 터미널 */}
      {terminalPod && (
        <PodTerminal
          clusterId={clusterId}
          namespace={terminalPod.namespace}
          pod={terminalPod.name}
          onClose={() => setTerminalPod(null)}
        />
      )}

      {/* 위험 동작 확인 (scale/restart/delete/drain) */}
      {pending && (
        <ConfirmDialog
          open
          danger
          title={
            pending.type === 'scale' ? 'Replicas 조정'
              : pending.type === 'restart' ? 'Rollout Restart'
                : pending.type === 'delete' ? '리소스 삭제'
                  : '노드 Drain'
          }
          description={
            pending.type === 'scale' ? `${pending.name} 의 replicas 수를 변경합니다 — 실 클러스터에 즉시 반영됩니다.`
              : pending.type === 'restart' ? `${pending.name} 을(를) rollout restart 합니다 — 파드가 순차 재생성됩니다.`
                : pending.type === 'delete' ? '이 동작은 kubeconfig 신원으로 실행되며 되돌릴 수 없습니다.'
                  : `${pending.name} 을(를) drain 합니다 — cordon 후 DaemonSet/mirror 를 제외한 파드를 eviction 합니다.`
          }
          confirmLabel={
            pending.type === 'scale' ? '적용'
              : pending.type === 'restart' ? '재시작'
                : pending.type === 'delete' ? '삭제'
                  : 'Drain'
          }
          onCancel={() => setPending(null)}
          onConfirm={executePending}
        >
          <div className="mt-1 rounded-xl border border-border bg-secondary/30 px-3 py-2 text-sm font-mono break-all">
            {pending.type === 'drain' ? pending.name : `${pending.kind}/${pending.ns}/${pending.name}`}
          </div>
          {pending.type === 'scale' && (
            <label className="mt-3 flex items-center gap-2 text-sm">
              <span className="text-muted-foreground">replicas</span>
              <input
                type="number"
                min={0}
                step={1}
                value={scaleInput}
                onChange={(e) => setScaleInput(e.target.value)}
                autoFocus
                className={cn(fieldClass, 'w-24 h-7 px-2 text-sm')}
              />
            </label>
          )}
        </ConfirmDialog>
      )}
    </div>
  );
}
