import { expect, noHorizontalScroll, shot, test } from './fixtures';

test.describe('public site', () => {
  test('landing page renders, prerendered, with all sections and sourced facts', async ({ page, consoleErrors }, info) => {
    void consoleErrors;
    const res = await page.goto('/');
    // prerendered HTML contains the hero before any JS runs
    expect(await res!.text()).toContain('Energy and carbon data your buyers and verifiers can trust.');
    await expect(page).toHaveTitle(/Carbonseed/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Energy and carbon data your buyers and verifiers can trust.');
    for (const id of ['how', 'product', 'who', 'why-now', 'not', 'pricing', 'faq']) await expect(page.locator(`#${id}`)).toBeAttached();
    await expect(page.locator('#why-now a[href^="https://"]')).toHaveCount(5);
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', /Carbonseed/);
    await expect(page.getByText('© 2026 Carbonseed')).toBeVisible();
    await expect(page.getByText('Made in Lucknow, Uttar Pradesh')).toBeVisible();
    await noHorizontalScroll(page);
    await shot(page, info, 'landing');
  });

  test('English / Hindi toggle switches and is remembered', async ({ page, consoleErrors }, info) => {
    void consoleErrors;
    await page.goto('/');
    if (info.project.name.startsWith('mobile')) await page.getByRole('button', { name: 'Menu' }).click();
    await page.getByTestId('lang-toggle').filter({ visible: true }).first().click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('भरोसा');
    await expect(page.locator('html')).toHaveAttribute('lang', 'hi');
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('भरोसा');
    await noHorizontalScroll(page);
    await shot(page, info, 'landing-hindi');
    await page.evaluate(() => localStorage.removeItem('cs_lang'));
  });

  test('privacy, terms and login pages load', async ({ page, consoleErrors }, info) => {
    void consoleErrors;
    for (const [path, text] of [
      ['/privacy', 'Privacy policy'],
      ['/terms', 'Terms of service'],
      ['/login', 'Log in to Carbonseed'],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(text);
      await noHorizontalScroll(page);
      await shot(page, info, path.slice(1));
    }
    await expect(page.getByText('Draft').first()).toBeVisible();
  });

  test('pilot form validates and submits to a thank-you screen', async ({ page, consoleErrors }, info) => {
    void consoleErrors;
    await page.goto('/pilot');
    await page.getByRole('button', { name: 'Book my pilot' }).click();
    await expect(page.getByText('Enter a valid email')).toBeVisible();
    await page.fill('#p-name', 'Ravi Kumar');
    await page.fill('#p-company', `E2E Wires ${info.project.name} ${Date.now()}`);
    await page.fill('#p-city', 'Kanpur');
    await page.selectOption('#p-sector', 'wire');
    await page.fill('#p-phone', '98765 43210');
    await page.fill('#p-email', `ravi.${info.project.name}.${Date.now()}@example.com`);
    await page.getByLabel('CBAM').check();
    await shot(page, info, 'pilot-form');
    await page.getByRole('button', { name: 'Book my pilot' }).click();
    await expect(page.getByTestId('pilot-thanks')).toBeVisible();
    await noHorizontalScroll(page);
    await shot(page, info, 'pilot-thanks');
  });
});
