import { useToast } from '@/components/common';
import { formatApiError } from '@/lib/utils';

/** 권한 부족(403)만 토스트 — 그 밖의 실패는 실행 로그 error 줄 + 실행 바 alert 로 모은다(§12.6.1-4). */
export function toastForbidden(toast: ReturnType<typeof useToast>, title: string, error: unknown) {
  const st = (error as { response?: { status?: number } } | null)?.response?.status;
  if (st === 403) toast.error(`${title} — 권한이 없습니다`, formatApiError(error));
}
