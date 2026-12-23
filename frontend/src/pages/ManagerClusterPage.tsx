import { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Lock, ServerOff } from 'lucide-react';
import { PageHeader, PageShell, SegTabs, EmptyState, ErrorState, LoadingState, SelectClusterEmptyState, ClusterCheckIcon } from '@/components/common';
import { HubTabs, HubClusterProblems, useHubBadges, HUB_VIEWS, retiredHubTarget, findHubView, hubViewAllowed, isTabCategory } from '@/components/k8s-hub';
import { useClusters } from '@/hooks/useCluster';
import { useNavCatalog } from '@/hooks/useNavCatalog';
import { useClusterCheckSummaries } from '@/hooks/useInspector';
import { K8sHubContext, type K8sHubEmbed } from '@/lib/k8sHub';
import { MODE_DEFAULT_VIEW, MODE_LABEL, MODE_LIST, clusterHref, pathMode, viewMode, type ClusterMode } from '@/lib/clusterHref';
import { zoneHref, zoneOf } from '@/lib/zones';
import { useGuardedNavigate } from '@/hooks/useGuardedNavigate';

/**
 * 클러스터 화면 — 운영 `/manager/clusters/:clusterId/:view?` · 점검 `/inspect/clusters/:clusterId/:view?` (옛 K8s 클러스터 허브 `/k8s/...`, D-240·D-305).
 *
 * 두 주소가 같은 화면을 쓰고 탭만 다르다. 어느 쪽 뷰인지는 `viewMode` 가 정하며, 어긋난 주소(`/manager/clusters/:id/inspector` 등
 * 이미 나간 링크)는 맞는 쪽으로 넘긴다. 머리의 「운영 | 점검」으로 같은 클러스터의 반대쪽 화면으로 간다.
 * 클러스터 선택은 전역 상단바 셀렉트(`ManagerClusterSelect`)와 레일 하위 목록이 맡는다.
 *
 * 흩어져 있던 per-cluster K8s 화면(클러스터 상세·K8s 상세 관리·자원 관리·추이·관측 지표·이벤트·
 * 파드 로그·AI 장애 분석·점검 결과 리뷰)을 **클러스터 레일 하나 + 카테고리 탭**으로 모은다.
 * 클러스터를 한 번 고르면 뷰를 바꿔도 유지되고(URL 이 들고 있다), 옛 URL 은 App.tsx 에서 해당 뷰로
 * 리다이렉트된다. 서브뷰는 기존 페이지 컴포넌트를 그대로 마운트한다 — 레일·h1·`<main>` 은 허브가
 * 하나만 그리고, 페이지 쪽 레일/헤더/셸은 `K8sHubContext`(`lib/k8sHub.ts`)로 비활성화된다
 * (지식 허브 `/docs` 와 홈 배치잡 서브탭의 "페이지를 탭 안에 마운트" 패턴).
 *
 * 뷰 전환은 path 세그먼트라 history 에 남고(뒤로가기 = 이전 뷰), 뷰 내부의 `?tab=`·`?view=` 쿼리는
 * 각 페이지가 그대로 쓴다(허브는 쿼리 키를 갖지 않는다). 접근 제어는 뷰마다 흡수한 옛 경로
 * (`HubView.navKey`)로 판정한다 — 클러스터 화면 URL 은 `RouteAccessGate` 가 매치할 NAV_MAP 키가 없기 때문.
 */
export function ManagerClusterPage() {
  const { clusterId = '', view: viewParam } = useParams<{ clusterId: string; view: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { data: clusters = [], isLoading, isError, error, refetch } = useClusters();
  const { featureAllowed, getLabel } = useNavCatalog();
  // 클러스터 상태 아이콘 — 점검 탭 결과가 원천(글자 라벨 없음, 누르면 점검 탭의 문제 항목).
  const { byId: checkSummary } = useClusterCheckSummaries();

  const { go } = useGuardedNavigate();

  const mode = pathMode(location.pathname);
  const viewId = viewParam ?? MODE_DEFAULT_VIEW[mode];
  // 탭·하위 메뉴 배지(실패·경고 개수) — 이미 있는 조회만(점검 요약·인스펙터 최근 실행·OS 파라미터·서비스 구성 상태).
  const badges = useHubBadges(clusterId);
  const allowedViews = useMemo(() => HUB_VIEWS.filter((v) => hubViewAllowed(v, featureAllowed)), [featureAllowed]);
  const view = findHubView(viewId);
  const cluster = clusters.find((c) => c.id === clusterId);

  // 클러스터 미지정 → 첫 클러스터로 replace. 다른 per-cluster 화면과 같은 동작.
  useEffect(() => {
    if (clusterId || clusters.length === 0) return;
    navigate(clusterHref(clusters[0].id, viewId, location.search), { replace: true });
  }, [clusterId, clusters, viewId, location.search, navigate]);

  // 레일에서 클러스터를 바꾸면 뷰·쿼리는 유지하고 클러스터만 바꾼다(클러스터 추이 D-190 ⑨ 와 동일).
  const selectCluster = useCallback((id: string | null) => {
    if (!id || id === clusterId) return;
    navigate(clusterHref(id, viewId, location.search));
  }, [clusterId, viewId, location.search, navigate]);

  // 탭 행 오른쪽 자리 — 화면이 포털로 동작 버튼·컨트롤을 꽂는다(PageHeader actions·SSH 대상 노드 선택).
  const [toolbarSlot, setToolbarSlot] = useState<HTMLElement | null>(null);
  const embed = useMemo<K8sHubEmbed>(() => ({ clusterId, selectCluster, toolbarSlot }), [clusterId, selectCluster, toolbarSlot]);

  // 지운 뷰 → 대체 뷰로(쿼리 보존) — 터미널 → k9s(D-243), 버전 / 설정 → 서비스 구성.
  const retired = clusterId && !view ? retiredHubTarget(viewId, location.search) : null;
  if (retired) {
    return <Navigate to={clusterHref(clusterId, retired.view, retired.search)} replace />;
  }
  // 모르는 뷰 → 기본 뷰로, 운영·점검이 어긋난 주소 → 맞는 쪽으로.
  if (clusterId && !view) {
    return <Navigate to={clusterHref(clusterId, MODE_DEFAULT_VIEW[mode])} replace />;
  }
  if (clusterId && viewMode(viewId) !== mode) {
    return <Navigate to={clusterHref(clusterId, viewId, `${location.search}${location.hash}`)} replace />;
  }

  const activeView = view ?? findHubView(MODE_DEFAULT_VIEW[mode])!;
  const activeAllowed = allowedViews.some((v) => v.id === activeView.id);
  const viewsOf = (m: ClusterMode) => allowedViews.filter((v) => viewMode(v.id) === m);
  const other: ClusterMode = mode === 'ops' ? 'check' : 'ops';
  const otherView = viewsOf(other).find((v) => v.id === MODE_DEFAULT_VIEW[other]) ?? viewsOf(other).find((v) => isTabCategory(v.category));
  // 돌아가는 곳 = 보던 지역의 클러스터 목록. 지역이 하나뿐이면 전체 목록.
  const multiZone = new Set(clusters.map(zoneOf)).size > 1;
  const ViewComponent = activeView.component;
  // 목록 조회 실패 / 목록은 왔는데 URL 의 클러스터가 없음(삭제·권한 없음). 로딩 중에는 막지 않는다.
  const listFailed = !!clusterId && isError;
  const clusterMissing = !!clusterId && !isLoading && !isError && !cluster;
  const showTabs = !!clusterId && !listFailed && !clusterMissing;

  return (
    <div className="app-min-h-screen bg-background">
      <PageShell density="console" sidebar={false}>
        <div className="flex-1 min-w-0 space-y-3">
          <PageHeader
            back={{ to: cluster && multiZone ? zoneHref(mode, zoneOf(cluster)) : MODE_LIST[mode], label: MODE_LABEL[mode] }}
            title={cluster ? cluster.name : '클러스터'}
            titleExtra={
              <span className="inline-flex flex-wrap items-center gap-2">
                {cluster && <ClusterCheckIcon clusterId={cluster.id} summary={checkSummary.get(cluster.id)} size="md" />}
                {cluster && <HubClusterProblems clusterId={cluster.id} />}
                {cluster && otherView && (
                  <SegTabs<ClusterMode> label="운영·점검 전환" size="md" value={mode} options={[['ops', '운영'], ['check', '점검']]}
                    onChange={(m) => { if (m === other) go(clusterHref(clusterId, otherView.id)); }} />
                )}
              </span>
            }
          />

          {showTabs && <HubTabs clusterId={clusterId} views={viewsOf(mode)} active={activeView} slotRef={setToolbarSlot} badges={badges} />}

          {!clusterId ? (
            isError ? <ErrorState error={error} onRetry={() => { void refetch(); }} />
            : isLoading ? <LoadingState /> : <SelectClusterEmptyState description="등록된 클러스터가 없습니다. 클러스터 관리에서 먼저 등록해 주세요." />
          ) : listFailed ? (
            // 클러스터 목록 조회 실패 — 서브뷰를 클러스터 정보 없이 열지 않고 원인과 다시 시도를 보여 준다.
            <ErrorState error={error} title="클러스터 목록을 불러오지 못했습니다" onRetry={() => { void refetch(); }} />
          ) : clusterMissing ? (
            <EmptyState
              icon={ServerOff}
              title="클러스터를 찾을 수 없습니다"
              description="삭제됐거나 볼 수 있는 권한이 없는 클러스터입니다. 위쪽 클러스터 셀렉트에서 다른 클러스터를 선택하세요."
            />
          ) : !activeAllowed ? (
            <EmptyState
              icon={Lock}
              title="접근 권한이 없습니다"
              description={`"${getLabel(activeView.navKey)}" 화면에 대한 접근 권한이 없습니다. 관리자에게 문의하세요.`}
            />
          ) : (
            // 임베드 표식 — 페이지의 레일/헤더/셸을 허브가 대신하고, 전체 높이 셸(.island-embed)을 무력화한다.
            <div className="island-embed">
              <K8sHubContext.Provider value={embed}>
                <ViewComponent key={activeView.keepAcrossClusters ? activeView.id : `${clusterId}:${activeView.id}`} />
              </K8sHubContext.Provider>
            </div>
          )}
        </div>
      </PageShell>
    </div>
  );
}
