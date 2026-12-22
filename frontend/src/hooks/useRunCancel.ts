// 서버 실행 중지 — 요청하면 서버가 접속·프로세스를 끊고, 화면은 스트림(또는 다시 읽기)으로 「중지」 결과를 받는다.
import { useState } from 'react';
import { useToast } from '@/components/common';
import { formatApiError } from '@/lib/utils';

/** `runId` 가 도는 동안만 뜻이 있다. 다른 실행으로 바뀌면 `stopping` 은 저절로 풀린다. */
export function useRunCancel(runId: string | null, cancel: (runId: string) => Promise<unknown>) {
  const toast = useToast();
  const [requested, setRequested] = useState<string | null>(null);
  const stop = async () => {
    if (!runId) return;
    setRequested(runId);
    try {
      await cancel(runId);
    } catch (e) {
      setRequested(null);
      toast.error('실행을 중지하지 못했습니다', formatApiError(e));
    }
  };
  return { stop, stopping: !!runId && requested === runId };
}
