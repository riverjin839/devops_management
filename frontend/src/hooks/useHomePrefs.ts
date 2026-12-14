import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { homePrefsApi } from '@/services/api';
import { getAuthToken } from '@/stores/authStore';
import type { HomePrefs, HomePrefsUpdate } from '@/types';

export const homePrefsKeys = {
  all: ['homePrefs'] as const,
};

/** 서버 저장 홈/네비게이션 개인화(기본 홈 탭, 즐겨찾기, 테마, 표시 언어 `locale`) — 기기·브라우저를
 *  넘어 따라온다. `locale` 의 화면 반영은 `i18n/useLocale.ts`(useLocaleSync·useLocale)가 한다. */
export function useHomePrefs() {
  return useQuery({
    queryKey: homePrefsKeys.all,
    queryFn: async (): Promise<HomePrefs> => {
      const { data } = await homePrefsApi.get();
      return data;
    },
    enabled: !!getAuthToken(),
    staleTime: 60_000,
    retry: false,
  });
}

export function useUpdateHomePrefs() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: HomePrefsUpdate) => homePrefsApi.update(payload),
    // 낙관적 갱신 — 응답 전에 캐시를 반영해 연속 변경이 즉시 보이게 한다(서버는 보낸 필드만 바꾼다).
    onMutate: async (payload) => {
      await qc.cancelQueries({ queryKey: homePrefsKeys.all });
      const previous = qc.getQueryData<HomePrefs>(homePrefsKeys.all);
      if (previous) qc.setQueryData<HomePrefs>(homePrefsKeys.all, { ...previous, ...payload });
      return { previous };
    },
    onError: (_err, _payload, context) => {
      if (context?.previous) qc.setQueryData(homePrefsKeys.all, context.previous);
    },
    onSuccess: (res) => qc.setQueryData(homePrefsKeys.all, res.data),
  });
}
