import type { Page } from '@playwright/test';
import { FIXTURES, NOW, USER, homePrefs } from './fixtures';

export const BASE_URL = 'http://127.0.0.1:4173';

export type VisualTheme = 'light' | 'dark';

/**
 * 백엔드 없이 화면을 그린다. /api 는 FIXTURES 로 답하고(없으면 404), 앱 바깥 호스트 요청은 끊는다
 * (폐쇄망과 같은 조건 — 외부 CDN 에 기대면 여기서 깨진다). 시각·시간대·테마·로그인을 고정한다.
 */
export async function setupPage(page: Page, theme: VisualTheme, { authed = true } = {}) {
  await page.clock.setFixedTime(new Date(NOW));
  await page.addInitScript(({ theme, user, authed }) => {
    if (sessionStorage.getItem('visual:init')) return; // 화면 안에서 새로 고쳐도 다시 깔지 않는다
    sessionStorage.setItem('visual:init', '1');
    localStorage.clear();
    // themeStore 의 1회 기본값 이전(light → manager)을 건너뛰게 이전 완료 표식을 먼저 둔다.
    localStorage.setItem('k8s:theme-migrated-light-default', '1');
    localStorage.setItem('k8s:theme-migrated-manager-default', '1');
    localStorage.setItem('k8s:theme', theme);
    localStorage.setItem('k8s:accent', 'blue');
    if (authed) {
      // exp = 2100-01-01 — 만료 검사만 통과하면 되는 가짜 토큰.
      localStorage.setItem('k8s:auth:token', 'visual.eyJleHAiOjQxMDI0NDQ4MDB9.visual');
      localStorage.setItem('k8s:auth:user', JSON.stringify(user));
      localStorage.setItem('pep:profile-owner', user.id);
    }
  }, { theme, user: USER, authed });

  let lastApiAt = Date.now();
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== BASE_URL) return route.abort();
    if (!url.pathname.startsWith('/api/')) return route.fallback();
    if (!url.pathname.endsWith('/stream')) lastApiAt = Date.now();
    const key = `${route.request().method()} ${url.pathname}`;
    if (key === 'GET /api/v1/me/home-prefs') return route.fulfill({ json: homePrefs(theme) });
    if (key in FIXTURES) return route.fulfill({ json: FIXTURES[key] });
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });

  /**
   * API 요청이 quietMs 동안 없을 때까지 기다린다. 404 를 받은 조회는 QueryClient `retry: 1`(1초 뒤 재시도)
   * 동안 스켈레톤으로 남아, networkidle 만 보고 찍으면 스켈레톤/오류 중 어느 쪽이 찍힐지 실행마다 달라진다.
   * SSE(`/stream`) 재연결은 화면을 바꾸지 않으므로 세지 않는다.
   */
  return async function waitForApiQuiet(quietMs = 1500) {
    while (Date.now() - lastApiAt < quietMs) await page.waitForTimeout(100);
  };
}
