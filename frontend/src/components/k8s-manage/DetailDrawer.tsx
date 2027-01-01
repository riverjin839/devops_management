import { useState } from 'react';
import { FileCode, Pencil, Save, X } from 'lucide-react';
import * as Tabs from '@radix-ui/react-tabs';
import { useQuery } from '@tanstack/react-query';
import { LogViewer } from '@/components/common/LogViewer';
import { useModalA11y, EmptyState, LoadingState } from '@/components/common';
import { RoleGate } from '@/components/auth/RoleGate';
import { k8sResourcesApi } from '@/services/api';
import { CompareView, ImageFilesView, InvestigateView, PathView, PodLogsView, RelationsView, ResourceChangesView } from '@/components/k8s-changes';
import { useK8sCompare, useK8sRelations, useK8sResourceChanges } from '@/hooks/useK8sChanges';
import { useK8sServicePath } from '@/hooks/useK8sAudit';
import { useCanOperate } from '@/hooks/useCanOperate';
import type { ResourceDetailSection, ResourceDetailKVItem, K8sRelatedEvent, K8sRelationItem, K8sInvestigateSource } from '@/types';
import { fieldClass } from '@/components/ui/input';
import { cn, formatNumber } from '@/lib/utils';
import { CIRCLE_ICON } from '@/components/common/StatusBadge';
import { age, errMsg } from './k8sManageHelpers';
import type { DetailTarget } from './types';
import { buttonVariants } from '@/components/ui/button';

// ── 상세 / YAML 드로어 ────────────────────────────────────────────────────────
interface DetailDrawerProps {
  clusterId: string;
  detail: DetailTarget;
  editing: boolean;
  draft: string;
  setDraft: (v: string) => void;
  onStartEdit: (yamlText: string) => void;
  onCancelEdit: () => void;
  onApply: () => void;
  onClose: () => void;
  onOpenRelated: (item: K8sRelationItem) => void;
}
type DrawerTab = 'summary' | 'yaml' | 'events' | 'relations' | 'path' | 'changes' | 'compare' | 'logs' | 'investigate' | 'image-files';
// 「로그」 탭을 보일 종류 — 파드는 자기 로그, 워크로드·Service 는 관계의 파드에서 고른다.
const LOG_KINDS = new Set(['pods', 'deployments', 'statefulsets', 'daemonsets', 'replicasets', 'jobs', 'services']);
const PATH_KINDS = new Set(['services', 'ingresses']);
const INVESTIGATE_KINDS = new Set(['deployments', 'statefulsets', 'daemonsets', 'pods', 'services']);
// 「비교」 탭을 보일 종류 — 이름이 클러스터마다 같게 선언되는 것만(파드·ReplicaSet·Job 은 이름에 해시가 붙는다).
const COMPARE_KINDS = new Set(['deployments', 'statefulsets', 'daemonsets', 'cronjobs', 'services', 'ingresses', 'configmaps', 'secrets', 'persistentvolumeclaims', 'serviceaccounts']);
export function DetailDrawer({ clusterId, detail, editing, draft, setDraft, onStartEdit, onCancelEdit, onApply, onClose, onOpenRelated }: DetailDrawerProps) {
  const yamlQuery = useQuery({
    queryKey: ['k8s-mng-yaml', clusterId, detail.kind, detail.resourceKind, detail.group, detail.plural, detail.namespace, detail.name],
    queryFn: async () => {
      if (detail.kind === 'crd') return (await k8sResourcesApi.crdObjectYaml(clusterId, detail.group!, detail.version!, detail.plural!, detail.namespace, detail.name)).data;
      return (await k8sResourcesApi.yaml(clusterId, detail.resourceKind!, detail.namespace, detail.name)).data;
    },
  });
  const yamlText = yamlQuery.data?.yaml ?? '';
  const sections = (yamlQuery.data as { sections?: ResourceDetailSection[] } | undefined)?.sections;
  const hasSections = !!(sections && sections.length);
  const [tab, setTab] = useState<DrawerTab>('summary');
  // Escape 닫기·포커스 트랩·초점 복원 (D-023)
  const drawerRef = useModalA11y(true, onClose);

  // 관련 이벤트 (k8s 리소스만) — 이벤트 탭이 열려 있고 브라우저 탭이 보일 때만 30s 갱신.
  // (events field selector 는 apiserver 가 인덱스 없이 걸러내는 조회라, 15s 폴링을 30s 로 완화하고
  //  서버 목록 캐시로 같은 오브젝트를 보는 사용자들의 조회를 1회로 합친다. 쓰기 직후엔 캐시가 무효화된다.)
  const hasEvents = detail.kind === 'k8s';
  const eventsQuery = useQuery({
    queryKey: ['k8s-mng-obj-events', clusterId, detail.resourceKind, detail.namespace, detail.name],
    queryFn: async () => (await k8sResourcesApi.resourceEvents(clusterId, detail.resourceKind!, detail.namespace, detail.name)).data,
    enabled: hasEvents && tab === 'events',
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });
  const isK8s = detail.kind === 'k8s';
  const rk = detail.resourceKind ?? '';
  const hasLogs = isK8s && LOG_KINDS.has(rk);
  // 관계는 「관계」 탭과 워크로드 「로그」 탭(파드 목록)이 함께 쓴다.
  const relQuery = useK8sRelations(clusterId, rk, detail.namespace, detail.name,
    isK8s && (tab === 'relations' || (tab === 'logs' && rk !== 'pods')));
  const chgQuery = useK8sResourceChanges(clusterId, rk, detail.namespace, detail.name, isK8s && tab === 'changes');
  const hasCompare = isK8s && COMPARE_KINDS.has(rk);
  const cmpQuery = useK8sCompare(clusterId, rk, detail.namespace, detail.name, hasCompare && tab === 'compare');
  const hasPath = isK8s && PATH_KINDS.has(rk);
  const pathQuery = useK8sServicePath(clusterId, rk, detail.namespace, detail.name, hasPath && tab === 'path');
  const hasInvestigate = isK8s && INVESTIGATE_KINDS.has(rk);
  const operate = useCanOperate(clusterId);
  const hasImageFiles = isK8s && rk === 'pods';
  // 발견의 출처 → 근거를 보여 주는 탭. 경로 탭은 Service 에만 있으니 다른 종류는 관계로 보낸다.
  const openSource = (s: K8sInvestigateSource) =>
    setTab(s === 'path' ? (hasPath ? 'path' : 'relations') : s === 'logs' && !hasLogs ? 'relations' : s);
  const logPods = rk === 'pods' ? [detail.name]
    : (relQuery.data?.groups.find((g) => g.key === 'pods')?.items ?? []).filter((p) => p.name !== '—').map((p) => p.name);

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex justify-end" onClick={onClose}>
      <div ref={drawerRef} role="dialog" aria-modal="true" aria-label="리소스 상세" className="bg-card w-full max-w-2xl h-full overflow-auto border-l border-border" onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 bg-card flex items-center gap-2 px-5 py-3 border-b border-border z-10">
          <FileCode className="w-4 h-4 text-primary" />
          <span className="font-semibold text-base truncate">
            {detail.resourceKind || detail.plural}/{detail.namespace !== '-' ? `${detail.namespace}/` : ''}{detail.name}
          </span>
          {detail.editable && detail.kind === 'k8s' && !editing && (
            <RoleGate allow={['admin', 'operator']}>
              <button onClick={() => onStartEdit(yamlText)} className="h-7 ml-auto inline-flex items-center gap-1 rounded-xl border border-border px-2 text-xs hover:bg-secondary">
                <Pencil className="w-3 h-3" /> 편집
              </button>
            </RoleGate>
          )}
          {editing && (
            <div className="ml-auto flex items-center gap-1.5">
              <button onClick={onApply} className={cn(buttonVariants({ size: 'sm' }), 'h-7 gap-1')}>
                <Save className="w-3 h-3" /> 적용
              </button>
              <button onClick={onCancelEdit} className="inline-flex items-center h-7 rounded-xl border border-border px-2 text-xs hover:bg-secondary">취소</button>
            </div>
          )}
          <button onClick={onClose} className={`${editing || (detail.editable && detail.kind === 'k8s') ? '' : 'ml-auto'} text-muted-foreground hover:text-foreground`} aria-label="닫기">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4">
          {yamlQuery.isLoading ? (
            <LoadingState compact />
          ) : yamlQuery.isError ? (
            <div className="text-sm text-status-critical">조회 실패: {errMsg(yamlQuery.error)}</div>
          ) : (
            <Tabs.Root value={editing || (!hasSections && tab === 'summary') ? 'yaml' : tab} onValueChange={(v) => setTab(v as DrawerTab)}>
              <Tabs.List className="flex gap-1 mb-3 border-b border-border">
                {hasSections && (
                  <Tabs.Trigger value="summary" disabled={editing}
                    className="px-3 py-1.5 text-sm font-medium border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:text-primary text-muted-foreground disabled:opacity-40">
                    요약
                  </Tabs.Trigger>
                )}
                <Tabs.Trigger value="yaml"
                  className="px-3 py-1.5 text-sm font-medium border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:text-primary text-muted-foreground">
                  YAML
                </Tabs.Trigger>
                {hasEvents && (
                  <Tabs.Trigger value="events" disabled={editing}
                    className="px-3 py-1.5 text-sm font-medium border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:text-primary text-muted-foreground disabled:opacity-40">
                    이벤트
                  </Tabs.Trigger>
                )}
                {isK8s && ([...(['relations'] as const), ...(hasPath ? ['path' as const] : []), ...(['changes'] as const), ...(hasCompare ? ['compare' as const] : []), ...(hasLogs ? ['logs' as const] : []), ...(hasInvestigate ? ['investigate' as const] : []), ...(hasImageFiles ? ['image-files' as const] : [])]).map((t) => (
                  <Tabs.Trigger key={t} value={t} disabled={editing || (t === 'image-files' && !operate.canOperate)}
                    title={t === 'image-files' ? operate.hint : undefined}
                    className="px-3 py-1.5 text-sm font-medium border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:text-primary text-muted-foreground disabled:opacity-40">
                    {DRAWER_TAB_LABEL[t]}
                  </Tabs.Trigger>
                ))}
              </Tabs.List>
              {hasSections && (
                <Tabs.Content value="summary">
                  <SectionsView sections={sections!} />
                </Tabs.Content>
              )}
              {hasEvents && (
                <Tabs.Content value="events">
                  <RelatedEventsView
                    loading={eventsQuery.isLoading}
                    error={eventsQuery.isError ? errMsg(eventsQuery.error) : null}
                    items={eventsQuery.data?.items ?? []}
                  />
                </Tabs.Content>
              )}
              {isK8s && (
                <>
                  <Tabs.Content value="relations">
                    <RelationsView groups={relQuery.data?.groups} loading={relQuery.isLoading} error={relQuery.error}
                      onRetry={() => { void relQuery.refetch(); }} canOpen={(k) => k !== 'helm'} onOpen={onOpenRelated} />
                  </Tabs.Content>
                  <Tabs.Content value="changes">
                    <ResourceChangesView items={chgQuery.data?.items} watched={chgQuery.data?.watched ?? true}
                      loading={chgQuery.isLoading} error={chgQuery.error} onRetry={() => { void chgQuery.refetch(); }} />
                  </Tabs.Content>
                  {hasPath && (
                    <Tabs.Content value="path">
                      <PathView data={pathQuery.data} loading={pathQuery.isLoading} error={pathQuery.error}
                        onRetry={() => { void pathQuery.refetch(); }} />
                    </Tabs.Content>
                  )}
                  {hasCompare && (
                    <Tabs.Content value="compare">
                      <CompareView data={cmpQuery.data} loading={cmpQuery.isLoading} error={cmpQuery.error}
                        onRetry={() => { void cmpQuery.refetch(); }} />
                    </Tabs.Content>
                  )}
                </>
              )}
              {hasInvestigate && (
                <Tabs.Content value="investigate" forceMount className="data-[state=inactive]:hidden">
                  <InvestigateView clusterId={clusterId} kind={rk} namespace={detail.namespace} name={detail.name}
                    onOpenSource={openSource} />
                </Tabs.Content>
              )}
              {hasImageFiles && operate.canOperate && (
                <Tabs.Content value="image-files" forceMount className="data-[state=inactive]:hidden">
                  <ImageFilesView clusterId={clusterId} namespace={detail.namespace} pod={detail.name} active={tab === 'image-files'} />
                </Tabs.Content>
              )}
              {hasLogs && (
                <Tabs.Content value="logs">
                  {rk !== 'pods' && relQuery.isLoading ? <LoadingState compact />
                    : <PodLogsView clusterId={clusterId} namespace={detail.namespace} pods={logPods} />}
                </Tabs.Content>
              )}
              <Tabs.Content value="yaml">
                {editing ? (
                  <textarea
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    spellCheck={false}
                    className={cn(fieldClass, 'w-full h-[78vh] font-mono text-sm p-3')}
                  />
                ) : (
                  <LogViewer text={yamlText} maxHeight="max-h-[80vh]" />
                )}
              </Tabs.Content>
            </Tabs.Root>
          )}
        </div>
      </div>
    </div>
  );
}

const DRAWER_TAB_LABEL = { relations: '관계', path: '경로', changes: '변경', compare: '비교', logs: '로그', investigate: '조사', 'image-files': '이미지 파일' } as const;

// ── 관련 이벤트 탭 (Lens 상세 드로어 파리티) ──────────────────────────────────
function RelatedEventsView({ loading, error, items }: { loading: boolean; error: string | null; items: K8sRelatedEvent[] }) {
  const rel = (iso?: string | null) => {
    if (!iso) return '-';
    const sec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    return `${age(sec)} 전`;
  };
  if (loading) return <LoadingState compact />;
  if (error) return <div className="text-sm text-status-critical">이벤트 조회 실패: {error}</div>;
  if (items.length === 0) return <EmptyState compact title="관련 이벤트가 없습니다." description="이 리소스와 연결된 이벤트가 클러스터에 남아 있지 않습니다. 이벤트는 보존 기간이 지나면 사라집니다." />;
  return (
    <div className="space-y-2 max-h-[80vh] overflow-auto pr-1">
      {items.map((ev, i) => (
        <div
          key={i}
          className={`rounded-xl border p-3 text-sm ${ev.type === 'Warning' ? 'border-status-warning/50 bg-status-warning/5' : 'border-border'}`}
        >
          <div className="flex items-center gap-2 mb-1">
            {ev.type === 'Warning'
              ? <CIRCLE_ICON.warning className="w-3.5 h-3.5" />
              : <CIRCLE_ICON.healthy className="w-3.5 h-3.5" />}
            <span className="font-medium truncate">{ev.reason ?? '—'}</span>
            {(ev.count ?? 0) > 1 && <span className="text-xs text-muted-foreground">×{formatNumber(ev.count)}</span>}
            <span className="ml-auto text-xs text-muted-foreground tabular-nums shrink-0" title={ev.lastTimestamp ?? ''}>
              {rel(ev.lastTimestamp)}
            </span>
          </div>
          <p className="text-muted-foreground break-all whitespace-pre-wrap m-0">{ev.message ?? ''}</p>
          {ev.source && <p className="mt-1 text-xs text-muted-foreground m-0">source: {ev.source}</p>}
        </div>
      ))}
    </div>
  );
}

// ── 구조화 상세(요약) 렌더 ────────────────────────────────────────────────────
function SectionsView({ sections }: { sections: ResourceDetailSection[] }) {
  return (
    <div className="space-y-4 max-h-[80vh] overflow-auto pr-1">
      {sections.map((s, i) => (
        <div key={i} className="rounded-xl border border-border overflow-hidden">
          <div className="px-3 py-1.5 text-xs font-medium text-muted-foreground bg-surface-container-high border-b border-border">
            {s.title}
          </div>
          <div className="p-3 text-sm">
            {s.type === 'text' && <span className="text-muted-foreground">{s.text}</span>}
            {s.type === 'list' && (
              <ul className="space-y-1">
                {(s.items as string[] | undefined)?.map((it, j) => (
                  <li key={j} className="font-mono break-all text-muted-foreground">• {it}</li>
                ))}
              </ul>
            )}
            {s.type === 'kv' && (
              <div className="space-y-1.5">
                {(s.items as ResourceDetailKVItem[] | undefined)?.map((it, j) => (
                  <div key={j} className="grid grid-cols-[160px_1fr] gap-2">
                    <span className="font-medium text-muted-foreground truncate" title={it.k}>{it.k}</span>
                    <pre className="font-mono whitespace-pre-wrap break-all text-foreground/90 m-0">{it.v}</pre>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
