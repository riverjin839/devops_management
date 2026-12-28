import { useEffect, useRef } from 'react';
import { useHomePrefs, useUpdateHomePrefs } from './useHomePrefs';
import { toTheme, useThemeStore } from '@/stores/themeStore';

/**
 * 바탕 테마를 서버(`home_prefs.theme`)와 맞춘다 — 다른 PC·브라우저에서 로그인해도 같은 테마로 보이게.
 * localStorage(`k8s:theme`)는 첫 화면을 깜빡임 없이 그리는 캐시이고, 로그인 후 서버 값이 이긴다.
 * 서버에 값이 없으면(이 기능 이전 계정) 지금 화면 값을 한 번 올린다.
 */
export function useThemeSync() {
  const { data: prefs } = useHomePrefs();
  const { mutate } = useUpdateHomePrefs();
  const theme = useThemeStore((s) => s.theme);
  const serverTheme = prefs?.theme;
  const loaded = prefs !== undefined;

  useEffect(() => {
    if (!loaded) return;
    if (serverTheme == null) {
      mutate({ theme: useThemeStore.getState().theme });
      return;
    }
    const st = toTheme(serverTheme);
    if (st !== useThemeStore.getState().theme) useThemeStore.getState().setTheme(st);
  }, [loaded, serverTheme, mutate]);

  // 사용자가 고른 순간에만 올린다(로드 직후엔 올리지 않음).
  const prev = useRef(theme);
  useEffect(() => {
    const changed = prev.current !== theme;
    prev.current = theme;
    if (changed && loaded && theme !== serverTheme) mutate({ theme });
  }, [theme, loaded, serverTheme, mutate]);
}
