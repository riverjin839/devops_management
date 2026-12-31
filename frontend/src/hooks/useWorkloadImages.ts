import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { k8sResourcesApi } from '@/services/api';
import type { K8sImageChange } from '@/types';

const POLL_MS = 3000;

/** 워크로드 컨테이너 이미지와 롤아웃 — 진행 중이면 끝날 때까지 다시 읽는다. */
export function useWorkloadImages(clusterId: string, kind: string, namespace: string, name: string) {
  const qc = useQueryClient();
  const queryKey = ['k8s-images', clusterId, kind, namespace, name];
  const images = useQuery({
    queryKey,
    queryFn: async () => (await k8sResourcesApi.images(clusterId, kind, namespace, name)).data,
    staleTime: 0,
    refetchInterval: (q) => (q.state.data?.rollout.state === 'progressing' ? POLL_MS : false),
  });
  const setImages = useMutation({
    mutationFn: (changes: K8sImageChange[]) => k8sResourcesApi.setImages(clusterId, kind, namespace, name, changes),
    // 충돌(409)이면 새 값을 보여야 하므로 실패해도 다시 읽는다
    onSettled: () => Promise.all([
      qc.invalidateQueries({ queryKey }),
      qc.invalidateQueries({ queryKey: ['k8s-mng-list', clusterId] }),
    ]),
  });
  return { images, setImages };
}
