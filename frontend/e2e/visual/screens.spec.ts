import { expect, test } from '@playwright/test';
import { PROD } from './fixtures';
import { setupPage, type VisualTheme } from './mock';

// 대상 12화면 — 사용 빈도와 디자인 패턴(셸·시트·ClusterSidebar·콘솔·실행→결과·차트·문서 밀도·폼) 대표.
const SCREENS: { name: string; path: string; ready: string; authed?: boolean }[] = [
  { name: 'login', path: '/', ready: '로그인', authed: false },
  { name: 'home', path: '/', ready: 'prod-a 인증서 교체' },
  { name: 'manager', path: '/manager', ready: 'dev-a-w3 NotReady' },
  { name: 'manager-cluster', path: `/k8s/${PROD}`, ready: '인증서 만료 21일 전' },
  { name: 'k8s-allocation', path: `/k8s-allocation/${PROD}`, ready: 'prod-a-m2' },
  { name: 'ops-checks', path: `/ops-checks/${PROD}`, ready: 'minio_health' },
  { name: 'bulk-exec', path: '/bulk-exec', ready: 'prod-a-m1' },
  { name: 'observability', path: `/observability/${PROD}`, ready: 'restarts_metric' },
  { name: 'tasks-mgmt', path: '/tasks-mgmt', ready: '배치 NS 쿼터 조정' },
  { name: 'weekly-report', path: '/weekly-report', ready: 'Cilium 업그레이드' },
  { name: 'documents', path: '/documents', ready: 'Ingress 아키텍처' },
  { name: 'settings', path: '/settings', ready: 'stage-a' },
];
const THEMES: VisualTheme[] = ['light', 'dark'];

for (const theme of THEMES) {
  for (const s of SCREENS) {
    test(`${s.name} · ${theme}`, async ({ page }) => {
      const waitForApiQuiet = await setupPage(page, theme, { authed: s.authed ?? true });
      await page.goto(s.path);
      // 고정 데이터가 그려진 뒤에 찍는다 — networkidle 만으로는 늦게 시작하는 조회를 놓칠 수 있다.
      await expect(page.getByText(s.ready).first()).toBeVisible();
      await waitForApiQuiet();
      await page.evaluate(() => document.fonts.ready);
      await expect(page).toHaveScreenshot(`${s.name}-${theme}.png`, {
        // 로그인 카드의 앱 버전(v1.x.y)은 릴리스마다 바뀐다.
        mask: s.name === 'login' ? [page.getByText(/^v\d+\.\d+\.\d+$/)] : [],
      });
    });
  }
}
