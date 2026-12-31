import { SegTabs } from '@/components/common/SegTabs';
import { useGuardedNavigate } from '@/hooks/useGuardedNavigate';
import { buildHref, type ClusterMode } from '@/lib/clusterHref';

type Mode = ClusterMode | 'build';

/** 클러스터 하나를 보는 「운영 | 점검 | 구축」 전환 — 상단바에 놓인다. `hrefs` 에 없는 쪽은 나오지 않는다. */
export function ModeTabs({ clusterId, value, hrefs }: { clusterId: string; value: Mode; hrefs: Partial<Record<ClusterMode, string>> }) {
  const { go } = useGuardedNavigate();
  const to: Partial<Record<Mode, string>> = { ...hrefs, build: buildHref(clusterId) };
  const options = ([['ops', '운영'], ['check', '점검'], ['build', '구축']] as const).filter(([m]) => m === value || to[m]);
  return <SegTabs<Mode> label="운영·점검·구축 전환" size="md" value={value} options={options} onChange={(m) => { if (m !== value) go(to[m]!); }} />;
}
