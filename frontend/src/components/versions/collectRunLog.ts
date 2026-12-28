// 수집 모달 공용 — SSH 수집을 SSE 스트림(`POST /clusters/{id}/collect-X/stream`, D-135)으로 실행한다.
// 끝나면 토스트는 실행 1건에 하나만(`toastCollected`) — 서버가 흘리는 호스트별 오류 줄은 결과(`hosts`)에 그대로 들어 있어
// 따로 띄우지 않는다. 결과는 모달의 결과 표가 보인다.
import type { useToast } from '@/components/common/Toast';
import { streamLogged, summarizeLines, type RunLog } from '@/hooks/useRunLog';
import { versionsCollectStreamUrl, type VersionsCollectKind } from '@/services/api';
import { formatNumber } from '@/lib/utils';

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
  const silent: Pick<RunLog, 'begin'> = { begin: (t) => ({ ...runLog.begin(t), log: () => {} }) };
  const r = await streamLogged<R>(silent, {
    title,
    url: versionsCollectStreamUrl(clusterId, kind),
    body,
    signal
  });
  if (!r.ok) throw r.error;
  return r.data;
}

/** 수집 끝 토스트 — 실패한 노드가 있으면 경고(사유), 없으면 `okText` 로 성공. */
export function toastCollected(
  toast: ReturnType<typeof useToast>, label: string, d: CollectResponseLike<CollectHostLike>, okText: string,
): void {
  const bad = d.hosts.filter((h) => h.error || (h.status && h.status !== 'ok'));
  if (bad.length) {
    toast.warning(`${label} 수집 — 성공 ${formatNumber(d.hosts.length - bad.length)}대 · 실패 ${bad.length}대`,
      summarizeLines(bad.map((h) => `${h.host} — ${h.error || h.rawStderr || h.status}`)));
  } else {
    toast.success(`${label} 수집 끝`, okText);
  }
}
