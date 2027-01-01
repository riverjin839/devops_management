import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { postSse } from '@/lib/sse';
import { downloadBlob } from '@/lib/download';
import { imageFilesApi } from '@/services/api';
import type { ImageFilesResult, ImageFilesSettingsInput } from '@/types';

const SETTINGS_KEY = ['image-files', 'settings'] as const;

export function useImageContainers(clusterId: string, namespace: string, pod: string, enabled: boolean) {
  return useQuery({
    queryKey: ['image-files', 'containers', clusterId, namespace, pod],
    queryFn: async () => (await imageFilesApi.containers(clusterId, namespace, pod)).data.containers,
    enabled,
    staleTime: 60_000,
  });
}

/** 이미지 하나의 파일 목록 — 레이어를 끝까지 읽으므로 누를 때만 돌고, 읽은 바이트를 progress 로 받는다. */
export function useImageScan(clusterId: string, namespace: string, pod: string) {
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const scan = useMutation({
    mutationFn: async (container: string) => {
      abort.current = new AbortController();
      setProgress(null);
      let result: ImageFilesResult | null = null;
      let failed: string | null = null;
      await postSse(imageFilesApi.scanUrl(clusterId, namespace, pod), { container }, (evt) => {
        if (evt.type === 'progress') setProgress({ done: Number(evt.done), total: Number(evt.total) });
        else if (evt.type === 'result') result = evt.result as ImageFilesResult;
        else if (evt.type === 'error') failed = String(evt.message);
      }, abort.current.signal);
      if (!result) throw new Error(failed ?? '연결이 끊겨 목록을 끝까지 받지 못했습니다');
      return result as ImageFilesResult;
    },
  });
  return { scan, progress };
}

interface FileRef { container: string; layer: string; path: string }

export function useImageFile(clusterId: string, namespace: string, pod: string) {
  const preview = useMutation({
    mutationFn: async (f: FileRef) => (await imageFilesApi.read(clusterId, namespace, pod, f)).data,
  });
  const download = useMutation({
    mutationFn: async (f: FileRef) => {
      const { data } = await imageFilesApi.download(clusterId, namespace, pod, f);
      downloadBlob(f.path.split('/').pop() || 'file', data);
    },
  });
  return { preview, download };
}

export function useImageFilesSettings() {
  return useQuery({ queryKey: SETTINGS_KEY, queryFn: async () => (await imageFilesApi.settings()).data });
}

export function useSaveImageFilesSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: ImageFilesSettingsInput) => (await imageFilesApi.saveSettings(body)).data,
    onSuccess: (data) => qc.setQueryData(SETTINGS_KEY, data),
  });
}
