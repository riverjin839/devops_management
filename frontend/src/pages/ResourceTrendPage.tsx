// 리소스 추세 — 클러스터 리소스 수를 오늘·어제·7일·2주·4주로 비교하는 체크리스트.
// K8s 클러스터 허브의 숨은 뷰(`/manager/clusters/:clusterId/resource-trend`) — 탭에 없고 옛 `/daily-check/review` 주소가 여기로 온다.
import { ResourceTrendChecklist } from '@/components/daily-check';
import { PageShell } from '@/components/common';
import { useK8sHub } from '@/lib/k8sHub';

export function ResourceTrendPage() {
  const hub = useK8sHub();
  if (!hub) return null;
  return (
    <PageShell density="console">
      <ResourceTrendChecklist clusterId={hub.clusterId} />
    </PageShell>
  );
}
