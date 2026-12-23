// K8S 인스펙터 — 클러스터의 LINUX OS·K8S·OS HW·코어 서비스를 실행기(Bash·Ansible·Python·K8S API)로 점검하는 검사기.
// K8S 점검의 첫 화면(D-313) — `/inspect` 가 여기로 연다 (`/inspect/clusters/:clusterId/inspector?scope=run|items|groups|schedule|exec|node|audit|upgrade|git`).
// - 실행: 내가 만든 그룹 단위 실행 · 실행기 단계 바(`components/k8s-inspector/RunTab.tsx`)
// - 항목: 점검 항목 시트 + 편집기(실행기별 명령·파일 가져오기·통과 조건·시험) · 그룹: 항목 보기·넣고 빼기·최근 결과·이력·설정, DAY 전환 관문 · 정기 실행: 그룹별 주기·JOB 성공 이력 · 실행기: 실행기별 설정
// - 노드: 노드 추가 전 검사·노드 검사 관리(옛 노드 인스펙터 — `NodeInspectorView`). 옛 `?scope=node` 링크도 여기로 온다.
// - 모범 사례: 워크로드 규칙 감사(`AuditTab`) · 업그레이드 영향: 제거 API·kubelet 차이(`UpgradeTab`) — 둘 다 K8S API 조회 전용.
import { useState } from 'react';
import { ArrowLeft, ListChecks, ScanSearch, ServerCog } from 'lucide-react';
import { useClusters } from '@/hooks/useCluster';
import { useK8sHub } from '@/lib/k8sHub';
import { pickParam, useUrlParams } from '@/hooks/useUrlParams';
import { ClusterSidebar, InfoHint, LoadingState, PageShell, SegTabs, SelectClusterEmptyState } from '@/components/common';
import { PageHeader } from '@/components/common/PageHeader';
import { NodeInspectorView } from '@/components/k8s-inspector/NodeInspectorView';
import { nodeInspectorPanelOf } from '@/components/k8s-inspector/nodePanel';
import { RunTab } from '@/components/k8s-inspector/RunTab';
import { ItemsTab } from '@/components/k8s-inspector/ItemsTab';
import { GroupsTab } from '@/components/k8s-inspector/GroupsTab';
import { ScheduleTab } from '@/components/k8s-inspector/ScheduleTab';
import { ExecutorsTab } from '@/components/k8s-inspector/ExecutorsTab';
import { AuditTab } from '@/components/k8s-inspector/AuditTab';
import { UpgradeTab } from '@/components/k8s-inspector/UpgradeTab';
import { GitTab } from '@/components/k8s-inspector/GitTab';
import { useRunOptions } from '@/components/k8s-inspector/runOptions';

const HINT = '클러스터의 LINUX OS·K8S·OS HW·코어 서비스를 Bash(SSH)·Ansible·Python·K8S API 로 점검합니다. 모든 명령은 조회 전용입니다.\n'
  + '항목은 그룹으로 묶어 실행하고, DAY0~3 그룹은 현재 DAY 의 실패 항목이 모두 통과해야 다음 DAY 로 전환합니다.';
const HEAD_BTN = 'h-8 inline-flex items-center gap-1.5 rounded-xl border border-border px-3 text-sm text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
type Scope = 'run' | 'items' | 'groups' | 'schedule' | 'exec' | 'node' | 'audit' | 'upgrade' | 'git';
const SCOPES = ['run', 'items', 'groups', 'schedule', 'exec', 'node', 'audit', 'upgrade', 'git'] as const;
// 보기를 바꾸면 다른 보기의 쿼리는 버린다 — 보기마다 `tab`·`run` 같은 키를 다른 뜻으로 쓴다.
const BLANK_PARAMS = { panel: '', mode: '', tab: '', run: '', filter: '', view: '', groups: '', item: '', area: '', ex: '', group: '', job: '', all: '', side: '', file: '', git: '', ver: '', vs: '' };
const CLEAR = Object.fromEntries(Object.keys(BLANK_PARAMS).map((k) => [k, null])) as Record<keyof typeof BLANK_PARAMS, null>;

/** 보기 본문 — 탭을 오가도 그룹 탭에서 정한 실행 설정이 남도록 여기서 쥔다. 클러스터가 바뀌면 key 로 초기화한다. */
function InspectorBody({ clusterId, clusterName, scope, onRun, onGroups, onItem }: {
  clusterId: string; clusterName: string; scope: Scope;
  onRun: (groupKey: string) => void; onGroups: (groupKey?: string) => void; onItem: (itemKey: string) => void;
}) {
  const opts = useRunOptions();
  switch (scope) {
    case 'node': return <NodeInspectorView clusterId={clusterId} clusterName={clusterName} />;
    case 'items': return <ItemsTab clusterId={clusterId} />;
    case 'groups': return <GroupsTab clusterId={clusterId} opts={opts} onRun={onRun} onItem={onItem} />;
    case 'schedule': return <ScheduleTab clusterId={clusterId} />;
    case 'exec': return <ExecutorsTab />;
    case 'audit': return <AuditTab clusterId={clusterId} />;
    case 'git': return <GitTab clusterId={clusterId} clusterName={clusterName} />;
    case 'upgrade': return <UpgradeTab clusterId={clusterId} />;
    default: return <RunTab clusterId={clusterId} clusterName={clusterName} opts={opts} onGroups={onGroups} />;
  }
}

export function K8sInspectorPage() {
  const { data: clusters = [], isLoading } = useClusters();
  const hub = useK8sHub();
  const [selectedCluster, setSelectedCluster] = useState('');
  const clusterId = hub ? hub.clusterId : (selectedCluster || clusters[0]?.id || '');
  const clusterName = clusters.find((c) => c.id === clusterId)?.name ?? '';
  const [params, setParams] = useUrlParams({ scope: 'run', ...BLANK_PARAMS });
  const scope: Scope = pickParam(params.scope, SCOPES, 'run');
  const nodePanel = nodeInspectorPanelOf(params);
  const switchScope = (next: Scope) => { if (next !== scope) setParams({ ...CLEAR, scope: next === 'run' ? null : next }); };

  const nodeActions = scope === 'node' && clusterId ? (
    nodePanel === 'run' ? (
      <>
        <button type="button" onClick={() => setParams({ mode: 'prejoin', run: null })} className={HEAD_BTN}
          title="클러스터에 넣기 전 새 호스트를 검사(노드 지정 → 접속 정보 → 검사 → 노드 그룹)">
          <ServerCog className="h-4 w-4" aria-hidden /> 노드 추가 전
        </button>
        <button type="button" onClick={() => setParams({ panel: 'checks' })} className={HEAD_BTN}>
          <ListChecks className="h-4 w-4" aria-hidden /> 검사 관리
        </button>
      </>
    ) : (
      <button type="button" onClick={() => setParams({ panel: null, mode: null })} className={HEAD_BTN}>
        <ArrowLeft className="h-4 w-4" aria-hidden /> 노드 검사
      </button>
    )
  ) : null;

  const needsCluster = scope === 'run' || scope === 'schedule' || scope === 'node' || scope === 'audit' || scope === 'upgrade';
  return (
    <div className="app-min-h-screen bg-background">
      <PageShell density="console" className="flex gap-3">
        <ClusterSidebar clusters={clusters} selectedId={clusterId || null} onSelect={(id) => setSelectedCluster(id ?? '')} iconOnly />
        <div className="min-w-0 flex-1">
          <PageHeader className="mb-3" icon={ScanSearch}
            title={scope === 'node' && nodePanel === 'checks' ? 'K8S 인스펙터 — 노드 검사 관리'
              : scope === 'node' && nodePanel === 'prejoin' ? 'K8S 인스펙터 — 노드 추가 전' : 'K8S 인스펙터'}
            titleExtra={(
              <span className="inline-flex items-center gap-2">
                {clusterName && !hub && <span className="text-sm text-muted-foreground">— <span className="font-medium text-foreground">{clusterName}</span></span>}
                <InfoHint text={HINT} />
              </span>
            )}
            actions={(
              <span className="flex items-center gap-2">
                <SegTabs mode="tabs" label="인스펙터 보기" value={scope} onChange={switchScope} size="md"
                  options={[['run', '실행', '내가 만든 그룹 실행·결과'], ['items', '항목', '점검 항목 — EXECUTOR 별 명령·통과 조건'],
                    ['groups', '그룹', '그룹 항목 관리·최근 결과·이력·DAY 전환'], ['schedule', '정기 실행', '그룹별 주기·JOB 성공 이력'], ['exec', 'EXECUTOR', 'Bash·Ansible·Python·K8S API 설정'],
                    ['node', '노드', '노드 추가 전 검사·노드 검사 관리'], ['audit', '모범 사례', '워크로드 보안·안정성·자원 규칙 감사'],
                    ['upgrade', '업그레이드 영향', '목표 버전에서 제거되는 API·kubelet 버전 차이'], ['git', 'GitLab', '클러스터 브랜치와 비교·MR·적용·버전']] as const} />
                {nodeActions}
              </span>
            )} />
          {needsCluster && isLoading && !clusterId ? <LoadingState />
            : needsCluster && !clusterId ? <SelectClusterEmptyState />
            : <InspectorBody key={clusterId} clusterId={clusterId} clusterName={clusterName} scope={scope}
              onRun={(g) => setParams({ ...CLEAR, scope: null, groups: g })} onItem={(k) => setParams({ ...CLEAR, scope: 'items', item: k })}
              onGroups={(g) => setParams({ ...CLEAR, scope: 'groups', group: g ?? null, view: g ? 'settings' : null })} />}
        </div>
      </PageShell>
    </div>
  );
}
