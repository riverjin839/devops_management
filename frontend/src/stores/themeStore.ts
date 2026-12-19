import { create } from 'zustand';

/**
 * 바탕 테마 2종(v2, 2026-12) — `manager`(Manager 클래식 라이트, 기본 D-262) · `dark`.
 * 예전 테마(light·system·comfort·피카소 계열 등)는 저장값이 다크 계열이면 dark, 아니면 manager 로 읽는다.
 * index.html 의 FOUC 스크립트도 같은 규칙을 쓴다.
 */
export type Theme = 'manager' | 'dark';
export const THEMES: readonly Theme[] = ['manager', 'dark'];

const DARK_LEGACY = new Set(['dark', 'umber', 'journal', 'picasso-portrait', 'electropop']);
const THEME_KEY = 'k8s:theme';

export function toTheme(v: unknown): Theme {
  return typeof v === 'string' && DARK_LEGACY.has(v) ? 'dark' : 'manager';
}

function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.classList.remove(...THEMES);
  root.classList.add(theme);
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
