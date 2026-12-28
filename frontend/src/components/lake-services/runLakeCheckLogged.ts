// LAKE 서비스 "지금 점검"(POST /lake-services/{id}/check, 동기) 을 실행 로그로 감싸는 공용 헬퍼(D-128).
// 목록 카드와 상세 페이지가 같은 줄 형식을 쓰도록 한 곳에 둔다.
// 비활성 서비스는 백엔드가 409 를 돌려준다 — 실패가 아니라 "점검 대상 아님" 이라 warn 줄로 남긴다.
import axios from 'axios';
import { runLogged, type RunLog, type RunLoggedResult } from '@/hooks/useRunLog';
import { formatApiError } from '@/lib/utils';
import type { LakeServiceCheck } from '@/types';

export type LakeCheckOutcome =
  | { kind: 'ok'; data: LakeServiceCheck }
  | { kind: 'disabled'; detail: string };

export function runLakeCheckLogged(
  run: Pick<RunLog, 'begin' | 'log' | 'end'>,
  opts: { name: string; call: () => Promise<LakeServiceCheck> },
): Promise<RunLoggedResult<LakeCheckOutcome>> {
  const { name, call } = opts;
  return runLogged(run, {
    title: `LAKE 점검 — ${name}`,
    fn: async (): Promise<LakeCheckOutcome> => {
      try {
        return { kind: 'ok', data: await call() };
      } catch (e) {
        if (axios.isAxiosError(e) && e.response?.status === 409) {
          return { kind: 'disabled', detail: formatApiError(e) };
        }
        throw e;
      }
    }
  });
}
