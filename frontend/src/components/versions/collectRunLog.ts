// 수집 모달 공용 — SSH 수집을 SSE 스트림(`POST /clusters/{id}/collect-X/stream`, D-135)으로 실행한다.
// 서버 오류·경고 줄은 실행이 끝날 때 토스트로 모아 뜬다(useRunLog). 결과는 모달의 결과 표가 보인다.
import { streamLogged, type RunLog } from '@/hooks/useRunLog';
import { versionsCollectStreamUrl, type VersionsCollectKind } from '@/services/api';

export interface CollectHostLike {
  host: string;
  status?: string;
  stored?: boolean;
  error?: string | null;
  rawStderr?: string | null;
  exitCode?: number | null;
}

export interface CollectResponseLike<H extends CollectHostLike> {
  changed: number;
  hosts: H[];
  errors: string[];
}

/**
 * 수집 SSE 를 실행하고 동기 엔드포인트와 같은 응답 본문을 돌려준다.
 * `useAbortableMutation` 의 mutationFn 안에서 부르면 onSuccess(결과 표·토스트·캐시 무효화)·중지·isPending 이 그대로 동작한다.
 * 실패·중지는 throw 한다(중지는 AbortError 라 useAbortableMutation 이 조용히 넘긴다).
 * `body` 는 기존 `versionsApi.collectX` 에 넘기던 camelCase payload 그대로 — snake_case 변환은 streamLogged 가 한다.
 */
export async function streamCollect<R extends CollectResponseLike<CollectHostLike>>(
  runLog: Pick<RunLog, 'begin' | 'log' | 'setStep' | 'end'>,
  opts: {
    title: string;
    clusterId: string;
    kind: VersionsCollectKind;
    body: unknown;
    signal: AbortSignal;
  },
): Promise<R> {
  const { title, clusterId, kind, body, signal } = opts;
  const r = await streamLogged<R>(runLog, {
    title,
    url: versionsCollectStreamUrl(clusterId, kind),
    body,
    signal
  });
  if (!r.ok) throw r.error;
  return r.data;
}
