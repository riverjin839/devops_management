// 드롭 추적 실행 — SSE 로 단계·매트릭스를 받는다. 화면을 떠나도 서버는 끝까지 돌고 파드를 지운다(이력에 남는다).
import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { StepRailItem } from '@/components/common/StepRail';
import { useToast } from '@/components/common';
import { streamLogged, useRunLog } from '@/hooks/useRunLog';
import { formatApiError } from '@/lib/utils';
import { camelizeKeys, dropTraceApi } from '@/services/api';
import type { DropTraceRequest, DropTraceResult, DropTraceRun, DropTraceSettings } from '@/types';

const STEPS: StepRailItem[] = [
  { id: 'arrive', label: '도착 노드', status: 'pending' },
  { id: 'cilium', label: 'Cilium', status: 'pending' },
  { id: 'kernel', label: '커널', status: 'pending' },
  { id: 'counter', label: '카운터', status: 'pending' },
  { id: 'verdict', label: '판정', status: 'pending' },
];

const keys = {
  runs: (clusterId: string) => ['drop-trace', 'runs', clusterId] as const,
  run: (id: string) => ['drop-trace', 'run', id] as const,
  settings: (clusterId: string) => ['drop-trace', 'settings', clusterId] as const,
};

export interface LiveTrace {
  id: string | null;
  target: string;
  clientIp: string;
  steps: StepRailItem[];
  result: DropTraceResult;
  stopping: boolean;
}

export function useDropTrace(clusterId: string) {
  const toast = useToast();
  const qc = useQueryClient();
  const runLog = useRunLog();
  const [live, setLive] = useState<LiveTrace | null>(null);
  /** 화면에 펼친 끝난 실행 — 방금 끝난 것 또는 이력에서 고른 것 */
  const [run, setRun] = useState<DropTraceRun | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setLive(null);
    setRun(null);
  }, []);
  useEffect(() => reset, [clusterId, reset]);

  const start = async (body: DropTraceRequest, target: string) => {
    const ac = new AbortController();
    abortRef.current = ac;
    setRun(null);
    setLive({ id: null, target, clientIp: body.senderHost, steps: STEPS, result: {}, stopping: false });
    const patch = (fn: (s: LiveTrace) => LiveTrace) => setLive((s) => (s && abortRef.current === ac ? fn(s) : s));
    const res = await streamLogged<DropTraceRun>(runLog, {
      title: '드롭 추적', url: dropTraceApi.streamUrl, body, signal: ac.signal,
      onEvent: (e) => {
        if (e.type === 'run') patch((s) => ({ ...s, id: String(e.id) }));
        else if (e.type === 'matrix') {
          patch((s) => ({ ...s, result: camelizeKeys<DropTraceResult>(e.result), clientIp: String(e.client_ip) || s.clientIp }));
        } else if (e.type === 'step') {
          patch((s) => ({ ...s, steps: s.steps.map((x) => (x.id === e.name
            ? { ...x, label: String(e.label), status: e.status as StepRailItem['status'] } : x)) }));
        }
      },
    });
    void qc.invalidateQueries({ queryKey: keys.runs(clusterId) });
    if (abortRef.current !== ac) return;
    abortRef.current = null;
    setLive(null);
    if (res.ok) setRun(res.data);
    else if (!res.aborted) toast.error('드롭 추적 실패', res.error instanceof Error ? res.error.message : formatApiError(res.error));
  };

  const stop = async () => {
    if (!live?.id) return;
    setLive({ ...live, stopping: true });
    try {
      await dropTraceApi.cancel(live.id);
    } catch (e) {
      setLive((s) => s && { ...s, stopping: false });
      toast.error('중지 실패', formatApiError(e));
    }
  };

  /** 이력의 실행 하나를 펼친다. */
  const open = async (id: string) => {
    try {
      setRun(await qc.fetchQuery({ queryKey: keys.run(id), queryFn: async () => (await dropTraceApi.run(id)).data }));
      return true;
    } catch (e) {
      toast.error('추적 기록을 열지 못함', formatApiError(e));
      return false;
    }
  };

  return { live, run, start, stop, open, reset };
}

export const useDropTraceRuns = (clusterId: string) => useQuery({
  queryKey: keys.runs(clusterId), queryFn: async () => (await dropTraceApi.runs(clusterId)).data,
});

export const useDropTraceSettings = (clusterId: string, enabled: boolean) => useQuery({
  queryKey: keys.settings(clusterId), queryFn: async () => (await dropTraceApi.settings(clusterId)).data, enabled: enabled && !!clusterId,
});

export function useSaveDropTraceSettings(clusterId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (settings: DropTraceSettings) => (await dropTraceApi.saveSettings(clusterId, settings)).data,
    onSuccess: (data) => qc.setQueryData(keys.settings(clusterId), data),
  });
}
