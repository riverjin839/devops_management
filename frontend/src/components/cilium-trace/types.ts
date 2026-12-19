import type { RunLog } from '@/hooks/useRunLog';
import type { CiliumAgent } from './api';

/** 실행 추적(모든 탭 공유) — 실패·경고는 토스트. */
export interface LogProps {
  runLog: RunLog;
}

export interface AgentsState {
  agents: CiliumAgent[];
  /** 목록 조회 실패 또는 서버가 돌려준 error — null 이면 정상. */
  error: unknown;
  retry: () => void;
}
