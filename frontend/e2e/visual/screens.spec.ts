import { expect, test } from '@playwright/test';
import { PROD } from './fixtures';
import { setupPage, type VisualTheme } from './mock';

// 대상 화면 — 사용 빈도와 디자인 패턴(셸·시트·ClusterSidebar·콘솔·실행→결과·차트·문서 밀도·폼) 대표 10개 +
// 1,300줄 이상이던 화면 5개(audit-2026-12 11번 — 파일을 나눠도 화면이 그대로인지 지킨다).
// click: 찍기 전에 누를 글자(목록에서 항목을 골라야 본문이 그려지는 화면). themes: 일부 테마만 찍을 때.
const SCREENS: { name: string; path: string; ready: string; click?: string; authed?: boolean; themes?: VisualTheme[] }[] = [
  { name: 'login', path: '/', ready: '로그인', authed: false },
  { name: 'home', path: '/', ready: 'prod-a 인증서 교체' },
  { name: 'manager-home', path: '/manager', ready: 'K8S 개별' },
  { name: 'manager-zones', path: '/manager?view=zone', ready: '판교' },
  { name: 'manager', path: '/manager?zone=all', ready: 'dev-a-w3 NotReady' },
  { name: 'inspect', path: '/inspect?zone=all', ready: '66/68' },
  { name: 'manager-cluster', path: `/k8s/${PROD}`, ready: '인증서 만료 21일 전' },
  { name: 'k8s-allocation', path: `/k8s-allocation/${PROD}`, ready: 'prod-a-m2' },
  { name: 'bulk-exec', path: '/bulk-exec', ready: 'prod-a-m1' },
  { name: 'tasks-mgmt', path: '/tasks-mgmt', ready: '배치 NS 쿼터 조정' },
  { name: 'weekly-report', path: '/weekly-report', ready: 'Cilium 업그레이드' },
  { name: 'documents', path: '/documents', ready: '노드 자산 대장', themes: ['dark'] },
  { name: 'settings', path: '/settings', ready: 'stage-a' },
  { name: 'cidr', path: '/cidr', ready: '255.255.255.0' },
  { name: 'workflow', path: '/workflow', click: '인증서 교체 절차', ready: '교체 승인', themes: ['dark'] },
  { name: 'sheet-editor', path: '/sheets/s1', ready: 'prod-a-w1' },
  { name: 'settings-llm', path: '/settings?tab=ai-llm', ready: 'corp-key' },
  { name: 'k8s-manage', path: `/manager/clusters/${PROD}/manage`, ready: 'batch-5c6d-p0w2r' },
];
const THEMES: VisualTheme[] = ['manager', 'dark'];

for (const theme of THEMES) {
  for (const s of SCREENS.filter((x) => !x.themes || x.themes.includes(theme))) {
    test(`${s.name} · ${theme}`, async ({ page }) => {
      const waitForApiQuiet = await setupPage(page, theme, { authed: s.authed ?? true });
      await page.goto(s.path);
      if (s.click) await page.getByText(s.click).first().click();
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

// 전역 CSS 가 입력칸 테두리를 덮으면 오류색이 사라진다 — 위 화면들은 정상 입력만 찍어 잡지 못한다.
test('잘못된 입력은 테두리 색이 바뀐다', async ({ page }) => {
  await setupPage(page, 'manager');
  await page.goto('/cidr');
  await page.addStyleTag({ content: '* { transition: none !important; }' });
  const input = page.locator('#cidr-input-main');
  const borderColor = () => input.evaluate((el) => getComputedStyle(el).borderTopColor);
  const normal = await borderColor();
  await input.fill('10.0.0.0/99');
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await input.blur(); // 포커스 테두리와 구분한다
  expect(await borderColor()).not.toBe(normal);
});

// 설명은 hover 에만 있으므로(D-266) 툴팁이 모달 뒤에 깔리면 읽을 방법이 없다.
test('모달 안 설명 툴팁은 모달 앞에 뜬다', async ({ page }) => {
  await setupPage(page, 'manager');
  await page.goto('/settings');
  await page.getByRole('button', { name: '수정', exact: true }).first().click();
  await page.getByRole('dialog').getByRole('heading', { name: '클러스터 수정' }).hover();
  const tip = page.locator('[data-side]').filter({ hasText: '이름·API Endpoint·지역' }).first();
  await expect(tip).toBeVisible();
  // 툴팁은 pointer-events: none 이라 켜야 elementFromPoint 에 잡힌다.
  await page.addStyleTag({ content: '[data-side], [data-side] * { pointer-events: auto !important; }' });
  await expect.poll(() => tip.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  })).toBe(true);
});
