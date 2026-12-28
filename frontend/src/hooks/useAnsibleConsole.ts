import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ansibleConsoleApi } from '@/services/api';
import { formatApiError } from '@/lib/utils';
import { toRunLogLevel, type RunLogHandle } from '@/hooks/useRunLog';
import type { AnsibleAdhocRunOptions, AnsibleAdhocRunProgress, AnsiblePreset } from '@/types';

/* 실패 피드백: 실행은 호출부(runLogged → 토스트), 설정 저장은 호출부(편집 모달 안 사유) — hook 토스트 없음. */

export const ansibleConsoleKeys = {
  settings: ['ansible-console', 'settings'] as const,
  runs: (clusterId: string) => ['ansible-console', 'runs', clusterId] as const,
};

const POLL_MS = 1000;

export function useAnsibleConsoleSettings() {
  return useQuery({
    queryKey: ansibleConsoleKeys.settings,
    queryFn: async () => (await ansibleConsoleApi.getSettings()).data,
    staleTime: 60_000,
  });
}

export function useSaveAnsiblePresets() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (presets: AnsiblePreset[]) => (await ansibleConsoleApi.savePresets(presets)).data,
    onSuccess: (data) => qc.setQueryData(ansibleConsoleKeys.settings, data),
  });
}

export function useSaveAnsibleConsoleSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data: { read_modules?: string[]; timeout_seconds?: number }) =>
      (await ansibleConsoleApi.saveSettings(data)).data,
    onSuccess: (data) => qc.setQueryData(ansibleConsoleKeys.settings, data),
  });
}

export function useAdhocRuns(clusterId: string) {
  return useQuery({
    queryKey: ansibleConsoleKeys.runs(clusterId),
    queryFn: async () => (await ansibleConsoleApi.getRuns(clusterId)).data?.data ?? [],
    enabled: !!clusterId,
  });
}

/** 시작 → 진행 폴링 → 끝난 실행. `onStarted` 로 run id 를 알려 중지 버튼이 쓴다. */
export function useRunAdhoc() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ clusterId, opts, run, onStarted }: {
      clusterId: string;
      opts: AnsibleAdhocRunOptions;
      run?: Pick<RunLogHandle, 'log'>;
      onStarted?: (runId: string) => void;
    }): Promise<AnsibleAdhocRunProgress> => {
      const { data: started } = await ansibleConsoleApi.startRun(clusterId, opts);
      onStarted?.(started.runId);
      let since = 0;
      let warned = false;
      for (;;) {
        try {
          const { data: prog } = await ansibleConsoleApi.getRunProgress(started.runId, since);
          for (const [, level, message] of prog.logLines) run?.log(toRunLogLevel(level), message);
          since = prog.next;
          if (prog.finished) return prog;
        } catch (e) {
          if (!warned) { run?.log('warn', `진행 조회 실패(재시도) — ${formatApiError(e)}`); warned = true; }
        }
        await new Promise((r) => setTimeout(r, POLL_MS));
      }
    },
    onSettled: (_d, _e, vars) => { qc.invalidateQueries({ queryKey: ansibleConsoleKeys.runs(vars.clusterId) }); },
  });
}

export function useCancelAdhocRun() {
  return useMutation({ mutationFn: (runId: string) => ansibleConsoleApi.cancelRun(runId) });
}
