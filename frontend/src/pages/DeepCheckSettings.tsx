import { useMemo, useState } from 'react';
import { PageHeader } from '@/components/common/PageHeader';
import { Plus, Search } from 'lucide-react';
import { MacCard } from '@/components/ui/MacCard';
import { ClusterSidebar } from '@/components/common/ClusterSidebar';
import { useToast, PageShell } from '@/components/common';
import { formatApiError, cn } from '@/lib/utils';
import { runLogged, useRunLog } from '@/hooks/useRunLog';
import {
  DeepCheckDefinitionForm,
  DeepCheckDefinitionList,
  DeepCheckRunHistory,
  NotificationSettingsPanel,
} from '@/components/daily-check';
import { useClusters } from '@/hooks/useCluster';
import {
  useCheckTypes,
  useDeepCheckDefinitions,
  useCreateDefinition,
  useUpdateDefinition,
  useRunDefinition,
} from '@/hooks/useDeepCheckDefinitions';
import type { DeepCheckDefinition } from '@/types';
import { fieldClass } from '@/components/ui/input';

const CATEGORY_LABELS: Record<string, string> = {
  all: '전체',
  k8s: 'K8S',
  os: 'OS',
  storage: '스토리지',
  network: '네트워크',
  app: '앱',
};

export function DeepCheckSettingsPage() {
  const { data: clusters = [] } = useClusters();
  const { data: checkTypes = [] } = useCheckTypes();
  const toast = useToast();
  const [selectedClusterId, setSelectedClusterId] = useState<string | null>(null);
  const [editing, setEditing] = useState<DeepCheckDefinition | null>(null);
  const [adding, setAdding] = useState(false);
  const [historyOf, setHistoryOf] = useState<DeepCheckDefinition | null>(null);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');

  const filterClusterId = selectedClusterId ?? undefined;
  const { data: definitions = [] } = useDeepCheckDefinitions(filterClusterId, true, true);
  const create = useCreateDefinition();
  const update = useUpdateDefinition();
  const runDef = useRunDefinition();
  // 정의 ▶ · 이력 패널 「지금 실행」 공용 실행 로그(D-135).
  const runLog = useRunLog();

  const categoryByType = useMemo(
    () => new Map(checkTypes.map((t) => [t.checkType, t.category ?? 'k8s'])),
    [checkTypes],
  );

  const sorted = useMemo(() => {
    const term = search.trim().toLowerCase();
    return [...definitions]
      .filter((d) => {
        if (category !== 'all' && (categoryByType.get(d.checkType) ?? 'k8s') !== category) {
          return false;
        }
        if (!term) return true;
        return `${d.name} ${d.checkType} ${d.description ?? ''}`.toLowerCase().includes(term);
      })
      .sort((a, b) => {
        if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
        return a.name.localeCompare(b.name);
      });
  }, [definitions, search, category, categoryByType]);

  const selectedCluster = clusters.find((c) => c.id === selectedClusterId);

  /** 정의 1회 즉시 실행(이력 기록) — 요청·대기·단계별 결과·실패 사유를 실행 로그에 남기고 성공 여부를 돌려준다. */
  const runDefinition = async (d: DeepCheckDefinition, clusterId: string): Promise<boolean> => {
    const r = await runLogged(runLog, {
      title: `심층 점검 실행 — ${d.name}`,
      fn: () => runDef.mutateAsync({ id: d.id, clusterId })
    });
    return r.ok;
  };

  // 글로벌 정의를 현재 선택 클러스터 전용으로 복제 — 임계/파라미터를 그대로 이어받아
  // 운영자가 매번 다시 입력하지 않게 한다.
  const duplicateToCluster = async (d: DeepCheckDefinition) => {
    if (!selectedClusterId) return;
    try {
      await create.mutateAsync({
        clusterId: selectedClusterId,
        checkType: d.checkType,
        name: `${d.name} (${selectedCluster?.name ?? '클러스터'})`,
        description: d.description ?? null,
        enabled: d.enabled,
        affectsClusterStatus: d.affectsClusterStatus,
        scheduleCron: d.scheduleCron ?? null,
        thresholds: d.thresholds ?? null,
        params: d.params ?? null,
        sortOrder: d.sortOrder,
      });
      toast.success('복제됨', `${selectedCluster?.name ?? '클러스터'} 전용 정의를 생성했습니다.`);
    } catch (e) {
      toast.error('복제 실패', formatApiError(e));
    }
  };

  return (
    <div className="app-min-h-screen bg-background">
      <PageShell density="console" className="flex gap-3">
        <div className="sticky top-4 self-start">
          <ClusterSidebar
            clusters={clusters}
            selectedId={selectedClusterId}
            onSelect={setSelectedClusterId}
            allowAll
            allLabel="글로벌 + 전체"
            iconOnly
          />
        </div>
        <div className="flex-1 min-w-0 space-y-4">
          <div className="flex items-center gap-3">
            <PageHeader
              back={{ to: '/', label: '홈' }}
              title="점검 항목 관리 (Deep Check 정의)"
              description={<>여기서 만든 정의가 <span className="font-medium">운영 점검</span> 콘솔의 카탈로그로 노출되고, 활성 정의는 스케줄(cron)에 따라 자동 실행됩니다.</>}
              className="flex-1 min-w-0"
            />
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setAdding((v) => !v);
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-primary text-primary-foreground px-3 text-sm font-medium hover:opacity-90"
            >
              <Plus className="w-3.5 h-3.5" />
              {adding ? '닫기' : '정의 추가'}
            </button>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative max-w-xs">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="이름/타입/설명 검색"
                className={cn(fieldClass, 'w-56 h-8 pl-7 pr-2 text-sm')}
              />
            </div>
            <div className="flex items-center gap-1">
              {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setCategory(key)}
                  className={`rounded-lg px-2.5 py-1 text-xs ${
                    category === key
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:bg-muted'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {adding && (
            <MacCard title="새 정의">
              <DeepCheckDefinitionForm
                clusterId={selectedClusterId ?? undefined}
                onSubmit={async (body) => {
                  await create.mutateAsync(body);
                  setAdding(false);
                }}
                onCancel={() => setAdding(false)}
              />
            </MacCard>
          )}

          {editing && (
            <MacCard title={`편집 — ${editing.name}`}>
              <DeepCheckDefinitionForm
                initial={editing}
                clusterId={editing.clusterId ?? selectedClusterId ?? undefined}
                onSubmit={async (body) => {
                  await update.mutateAsync({ id: editing.id, body });
                  setEditing(null);
                }}
                onCancel={() => setEditing(null)}
              />
            </MacCard>
          )}



          {historyOf && (
            <DeepCheckRunHistory
              definition={historyOf}
              clusters={clusters}
              runClusterId={selectedClusterId}
              onRun={runDefinition}
              running={runLog.running}
              onClose={() => setHistoryOf(null)}
            />
          )}

          <DeepCheckDefinitionList
            definitions={sorted}
            onEdit={(d) => {
              setAdding(false);
              setEditing(d);
            }}
            onShowHistory={(d) => setHistoryOf(d)}
            runClusterId={selectedClusterId}
            onRun={runDefinition}
            onDuplicateToCluster={selectedClusterId ? duplicateToCluster : undefined}
          />

          <NotificationSettingsPanel />
        </div>
      </PageShell>
    </div>
  );
}
