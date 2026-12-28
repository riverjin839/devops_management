import { camelizeKeys } from '@/services/api';
import { getAuthToken } from '@/stores/authStore';
import type { AgentInfoRequest, AgentRetrievalInfo, AssistantStep, RagCitation } from '@/types';

/** 챗 스트림 공용 — 떠 있는 AgentChat 과 DEVOPS AI ASSISTANT 화면이 함께 쓴다. */
export interface StreamDonePayload {
  done: true;
  status: 'ok' | 'offline' | 'error';
  model: string;
  conversation_id: string | null;
  /** 저장된 답 메시지 id — 평가 버튼이 가리킨다(저장 못 하면 null) */
  message_id?: string | null;
  citations: RagCitation[];
  requests: AgentInfoRequest[];
  error: string | null;
  retrieval?: AgentRetrievalInfo;
  /** 어시스턴트 화면 — 끝난 조사 과정 */
  steps?: AssistantStep[];
}

/**
 * ``/agent/chat/stream`` SSE 소비 — 인증 fetch 기반(EventSource 는 Authorization
 * 헤더를 못 보내므로 PodLogStream.tsx 와 동일한 fetch+reader 패턴을 쓴다).
 * 서버가 초기 응답조차 못 주면(네트워크 오류·비2xx) reject 하여 호출부가
 * 비스트리밍 ``/agent/chat`` 으로 폴백할 수 있게 한다.
 */
export class StreamHttpError extends Error {
  constructor(readonly status: number) {
    super(`stream unavailable (HTTP ${status})`);
  }
}

/** 서버가 done 에 담아 보내는 실패 코드(`timeout_120s`·`http_429` 등) → 화면 문구. */
export function describeLlmError(error: string | null | undefined): string | null {
  if (!error) return null;
  // 「primary 오류 ; fallback(<프로필>): fallback 오류」 — primary 오류를 앞에 둔다.
  const fb = error.match(/^(.*?) ; fallback\(([^)]*)\): (.*)$/);
  if (fb) {
    return `${describeLlmError(fb[1])} (fallback ${fb[2]} 도 실패: ${describeLlmError(fb[3])})`;
  }
  if (error.startsWith('timeout')) return `응답 시간 초과(${error.replace('timeout_', '')}) — 프로필 타임아웃을 늘리거나 모델 상태를 확인하세요.`;
  if (error === 'connect_error') return 'LLM 서버에 연결하지 못했습니다 — 엔드포인트 URL·DNS·프록시를 확인하세요.';
  if (error.startsWith('auth_failed')) return `인증 실패(${error.replace('auth_failed_', '').toUpperCase()}) — 프로필의 API 키를 확인하세요.`;
  if (error === 'http_429') return '요청 한도 초과(HTTP 429) — LLM 서버(LiteLLM 키)의 rpm·tpm 한도를 확인하세요.';
  if (error.startsWith('model_not_found')) return `모델을 찾을 수 없습니다(${error.replace('model_not_found:', '')}).`;
  if (error === 'no_enabled_profile') return '이 용도에 쓸 수 있는 LLM 프로필이 없습니다 — 용도별 라우팅을 확인하세요.';
  if (error.startsWith('http_')) return `LLM 서버 오류(HTTP ${error.replace('http_', '')}).`;
  return error;
}

export async function streamChat(
  body: {
    query: string;
    context?: Record<string, unknown>;
    conversation_id: string | null;
    assistant?: boolean;
    skill?: string | null;
    project_id?: string | null;
    scope?: Record<string, unknown> | null;
    investigate?: boolean;
  },
  onDelta: (text: string) => void,
  onDone: (payload: StreamDonePayload) => void,
  onStep?: (step: AssistantStep) => void,
  signal?: AbortSignal,
): Promise<void> {
  const token = getAuthToken();
  const resp = await fetch('/api/v1/agent/chat/stream', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
    signal,
  });
  if (!resp.ok || !resp.body) {
    throw new StreamHttpError(resp.status);
  }
  const reader = resp.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      for (const ln of block.split('\n')) {
        if (!ln.startsWith('data:')) continue;
        const raw = ln.slice(5).replace(/^ /, '');
        let payload: { delta?: string; step?: AssistantStep } & Partial<StreamDonePayload>;
        try {
          payload = JSON.parse(raw);
        } catch {
          continue;
        }
        // 스트림 본문은 axios 인터셉터를 거치지 않는다 — 인용·정보요청·조사 걸음 키만 camelCase 로 맞춘다.
        if (payload.done) {
          const done = payload as StreamDonePayload;
          onDone({
            ...done,
            citations: camelizeKeys<RagCitation[]>(done.citations ?? []),
            requests: camelizeKeys<AgentInfoRequest[]>(done.requests ?? []),
            retrieval: done.retrieval ? camelizeKeys<AgentRetrievalInfo>(done.retrieval) : undefined,
            steps: done.steps ? camelizeKeys<AssistantStep[]>(done.steps) : undefined,
          });
        }
        else if (payload.step) onStep?.(camelizeKeys<AssistantStep>(payload.step));
        else if (typeof payload.delta === 'string') onDelta(payload.delta);
      }
    }
  }
}

