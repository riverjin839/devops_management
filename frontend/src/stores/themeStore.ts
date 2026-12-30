import { create } from 'zustand';

/**
 * 바탕 테마 3종(D-375) — `manager`(Manager 클래식 라이트, 기본 D-262) · `dark` · `navy-magenta`.
 * 예전 테마(light·system·comfort·피카소 계열 등)는 저장값이 다크 계열이면 dark, 아니면 manager 로 읽는다.
 * index.html 의 FOUC 스크립트도 같은 규칙을 쓴다.
 */
export type Theme = 'manager' | 'dark' | 'navy-magenta';

/** `<html>` 에 다는 클래스. navy-magenta 는 다크 위에 덮어쓰는 테마라 `dark` 를 함께 단다. */
const THEME_CLASSES: Record<Theme, string[]> = {
  manager: ['manager'],
  dark: ['dark'],
  'navy-magenta': ['dark', 'navy-magenta'],
};

const DARK_LEGACY = new Set(['dark', 'umber', 'journal', 'picasso-portrait', 'electropop']);
const THEME_KEY = 'k8s:theme';

export function toTheme(v: unknown): Theme {
  if (v === 'navy-magenta') return v;
  return typeof v === 'string' && DARK_LEGACY.has(v) ? 'dark' : 'manager';
}

function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.classList.remove(...Object.values(THEME_CLASSES).flat());
  root.classList.add(...THEME_CLASSES[theme]);
  try { localStorage.setItem(THEME_KEY, theme); } catch { /* storage 차단 환경 */ }
}

function storedTheme(): Theme {
  try { return toTheme(localStorage.getItem(THEME_KEY)); } catch { return 'manager'; }
}

const initial = storedTheme();
applyTheme(initial);

interface ThemeState {
  theme: Theme;
  setTheme: (theme: Theme) => void;
}

export const useThemeStore = create<ThemeState>((set) => ({
  theme: initial,
  setTheme: (theme) => {
    applyTheme(theme);
    set({ theme });
  },
}));
