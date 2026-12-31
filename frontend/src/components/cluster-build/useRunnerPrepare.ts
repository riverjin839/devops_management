// 실행 클러스터 준비 확인 — 설정의 표와 신규 구축 첫 단계가 같이 쓴다.
import { useRef, useState } from 'react';
import { useToast } from '@/components/common';
import { useProbe } from '@/hooks/useClusterBuild';
import { formatApiError } from '@/lib/utils';

/** 권한이 없을 때 관리자가 실행 클러스터에 적용할 것. */
const APPLY = 'kubectl apply -k deploy/k8s/cluster-build';

export function useRunnerPrepare() {
  const [step, setStep] = useState('');
  const failToast = useRef('');
  const probe = useProbe();
  const toast = useToast();
  // 기다리는 동안 화면이 바뀌어도 결과를 알려야 해 mutate 콜백이 아니라 mutateAsync 를 쓴다
  const prepare = async (runner: string, name: string) => {
    setStep('');
    toast.dismiss(failToast.current);
    try {
      const p = await probe.mutateAsync({ kind: 'prepare', runner, onStep: (x) => setStep(x.step ?? '') });
      if (p.status === 'done') { toast.success(`${name} 준비됨`, '구축할 때 고를 수 있습니다'); return; }
      failToast.current = toast.show({ variant: 'error', title: `${name} 준비 확인 실패`, description: p.error ?? undefined, durationMs: 0, ...(p.error?.includes('권한') && { details: [`실행 클러스터에 적용 — ${APPLY}`] }) });
    } catch (e) { toast.error(`${name} 준비 확인 실패`, formatApiError(e)); }
  };
  return { prepare, step: step || '권한', busy: probe.isPending, busyRunner: probe.isPending ? probe.variables?.runner : undefined };
}
