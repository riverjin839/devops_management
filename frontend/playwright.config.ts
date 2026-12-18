import { defineConfig, devices } from '@playwright/test';
import { BASE_URL } from './e2e/visual/mock';

// 화면 회귀 — 빌드 결과(dist)를 vite preview 로 띄우고 API 는 e2e/visual/fixtures.ts 로 고정한다.
// 기준 이미지는 글꼴 렌더링이 같은 Linux 컨테이너에서만 만든다(갱신 방법은 frontend/CLAUDE.md).
export default defineConfig({
  testDir: './e2e',
  snapshotPathTemplate: '{testDir}/{testFileDir}/__screenshots__/{arg}{ext}',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  expect: {
    toHaveScreenshot: { maxDiffPixels: 0, threshold: 0, animations: 'disabled', caret: 'hide', scale: 'css' },
  },
  use: {
    ...devices['Desktop Chrome'],
    baseURL: BASE_URL,
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
    colorScheme: 'light',
    trace: 'off',
  },
  webServer: {
    command: 'npx vite preview --host 127.0.0.1 --port 4173 --strictPort',
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
  },
});
