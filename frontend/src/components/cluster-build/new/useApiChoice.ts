import { useQuery } from '@tanstack/react-query';
import { clusterBuildApi } from '@/services/api';
import type { BuildApiMode, BuildApiOptions } from '@/types';
import { cpsOf, isApiAddress, toHosts, workersOf, type Draft } from './draft';

export interface ApiChoice {
  data: BuildApiOptions | undefined;
  busy: boolean;
  error: unknown;
  mode: BuildApiMode | null;
  address: string;
  /** 다음 단계로 갈 수 없는 이유. */
  problem: string | null;
}

/** 컨트롤 플레인을 바꾸면 추천을 다시 받는다. 직접 고른 방식은 쓸 수 있는 동안 지킨다. */
export function useApiChoice(draft: Draft): ApiChoice {
  const cps = toHosts(cpsOf(draft));
  const vip = isApiAddress(draft.api.vip) ? draft.api.vip : null;
  const taken = workersOf(draft).map((n) => n.address);
  const q = useQuery({
    queryKey: ['cluster-build-plan', 'api', cps, vip, taken],
    queryFn: async () => (await clusterBuildApi.planApi({ controlPlane: cps, taken, vip })).data,
    enabled: cps.length % 2 === 1, staleTime: 300_000, retry: false,
  });
  const data = cps.length % 2 === 1 ? q.data : undefined;
  const wanted = data?.options.find((o) => o.mode === draft.api.mode);
  const mode = data ? (wanted && !wanted.off ? wanted.mode : data.recommended) : null;
  const address = mode === 'lb' ? draft.api.lb : mode === 'vip' && draft.api.vip ? draft.api.vip : data?.options.find((o) => o.mode === mode)?.address ?? '';
  const problem = !data ? null : !isApiAddress(address) || (mode === 'vip' && address.includes(':')) ? 'API 주소를 넣으세요' : mode === 'vip' ? data.problem
    : mode === 'lb' && draft.nodes.some((n) => n.address === address.split(':')[0]) ? `${address} 는 설치할 노드의 IP 입니다` : null;
  return { data, busy: q.isFetching, error: q.error, mode, address, problem };
}
