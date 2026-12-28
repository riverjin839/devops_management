// GitLab — 메트릭·점검 항목·그룹·정기 실행을 클러스터 브랜치와 비교하고 MR·가져오기·롤백(D-321).
// K8s 클러스터 허브 ▸ 구성 ▸ GitLab (`/manager/clusters/:clusterId/gitlab?scope=changes|mr|versions|all|settings`).
import { GitBranch, GitMerge } from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { useCreateGitlabBranch, useGitlabOverview, useGitlabSettings } from '@/hooks/useGitlabSync';
import { pickParam, useUrlParams } from '@/hooks/useUrlParams';
import { useK8sHub } from '@/lib/k8sHub';
import { formatApiError } from '@/lib/utils';
import { LoadingState, PageShell, SegTabs, SelectClusterEmptyState, useToast } from '@/components/common';
import { EmptyState, ErrorState } from '@/components/common/EmptyState';
import { PageHeader } from '@/components/common/PageHeader';
import { ChangesTab } from '@/components/gitlab-sync/ChangesTab';
import { ClustersTab } from '@/components/gitlab-sync/ClustersTab';
import { MergeRequestsTab } from '@/components/gitlab-sync/MergeRequestsTab';
import { SettingsTab } from '@/components/gitlab-sync/SettingsTab';
import { VersionsTab } from '@/components/gitlab-sync/VersionsTab';

const SCOPES = ['changes', 'mr', 'versions', 'all', 'settings'] as const;
type Scope = (typeof SCOPES)[number];

export function GitlabSyncPage() {
  const clusterId = useK8sHub()?.clusterId ?? '';
  const [params, setParams] = useUrlParams({ scope: 'changes', dir: '', path: '' });
  const scope = pickParam(params.scope, SCOPES, 'changes');
  const go = (s: Scope, dir: string | null = null) => setParams({ scope: s, dir, path: null });
  const settingsQ = useGitlabSettings();
  const overviewQ = useGitlabOverview();
  const row = overviewQ.data?.find((r) => r.clusterId === clusterId);
  const changed = row ? row.out + row.in + row.both : 0;
  const failed = settingsQ.isError ? settingsQ : overviewQ.isError ? overviewQ : null;
  return (
    <div className="app-min-h-screen bg-background">
      <PageShell density="console">
        <PageHeader className="mb-3" icon={GitMerge} title="GitLab" actions={(
          <SegTabs mode="tabs" size="md" label="GitLab 보기" value={scope} onChange={(s) => go(s)}
            options={[['changes', `변경${changed ? ` ${changed}` : ''}`, 'PEP 와 클러스터 브랜치의 차이'], ['mr', `MR${row?.mrs.length ? ` ${row.mrs.length}` : ''}`, '이 클러스터 브랜치로 가는 MR'],
              ['versions', '버전', '병합 이력·롤백'], ['all', '전체 클러스터'], ['settings', '설정', '연결·승인·주기']] as const} />
        )} />
        {failed ? <ErrorState error={failed.error} onRetry={() => void failed.refetch()} />
          : !settingsQ.data || overviewQ.isLoading ? <LoadingState />
            : scope === 'settings' ? <SettingsTab key={JSON.stringify(settingsQ.data)} settings={settingsQ.data} />
              : scope === 'all' ? <ClustersTab configured={settingsQ.data.configured} />
                : !settingsQ.data.configured ? <EmptyState icon={GitMerge} title="GitLab 연결 전" action={{ label: '설정', onClick: () => go('settings') }} />
                  : !row ? <SelectClusterEmptyState />
                    : !row.branch ? <NoBranch clusterId={clusterId} />
                      : scope === 'mr' ? <MergeRequestsTab clusterId={clusterId} onImport={() => go('changes', 'in')} />
                        : scope === 'versions' ? <VersionsTab clusterId={clusterId} clusterName={row.name} />
                          : <ChangesTab clusterId={clusterId} clusterName={row.name} />}
      </PageShell>
    </div>
  );
}

function NoBranch({ clusterId }: { clusterId: string }) {
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const createM = useCreateGitlabBranch();
  const toast = useToast();
  const create = () => createM.mutate(clusterId, {
    onSuccess: (b) => { toast.success(`${b.branch} 만듦`); if (b.note) toast.error('브랜치 보호 실패', b.note); },
    onError: (e) => toast.error('브랜치 만들기 실패', formatApiError(e)),
  });
  return (
    <EmptyState icon={GitBranch} title="브랜치 없음" description={isAdmin ? undefined : '관리자가 브랜치를 만들어야 합니다'}
      action={isAdmin && !createM.isPending ? { label: '브랜치 만들기', onClick: create } : undefined}>
      {createM.isPending && <LoadingState compact />}
    </EmptyState>
  );
}
