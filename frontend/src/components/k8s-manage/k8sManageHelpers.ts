import type { AxiosError } from 'axios';
import type { K8sCellColor } from '@/types';

// 셀 색상 → Tailwind 클래스 (정상(green)은 무채색 — §12.12 #3, StatusDot 과 동일)
export const CELL_BG: Record<K8sCellColor, string> = {
  green: 'bg-muted-foreground/40', amber: 'bg-status-warning', red: 'bg-status-critical', gray: 'bg-status-unknown',
};
// 파드 phase 글자색 — 상태 신호는 앞의 점 하나로 충분하므로 글자는 무채색(정상은 보조색)
export const STATUS_TEXT: Record<K8sCellColor, string> = {
  green: 'text-muted-foreground', amber: 'text-foreground', red: 'text-foreground', gray: 'text-foreground',
};
// 컨테이너 색칸 접근성 라벨 (D-024)
export const CELL_LABEL: Record<K8sCellColor, string> = {
  green: '실행/정상', amber: '대기/준비안됨', red: '오류', gray: '종료/대기',
};

export function age(sec?: number | null): string {
  if (sec == null) return '-';
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h`;
  return `${Math.floor(sec / 86400)}d`;
}

export function errMsg(e: unknown): string {
  const ax = e as AxiosError<{ detail?: string }>;
  return ax?.response?.data?.detail || (e as Error)?.message || '알 수 없는 오류';
}
