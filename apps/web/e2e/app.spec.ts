import { ADMIN, DEMO_PASSWORD, expect, isMobile, login, logout, noHorizontalScroll, shot, test, uniquePdf } from './fixtures';

test.describe('accounts and approval', () => {
  test('signup → pending → super_admin approves → login lands in the workspace', async ({ page, consoleErrors }, info) => {
    void consoleErrors;
    const email = `owner.${info.project.name}.${Date.now()}@example.com`;
    const company = `E2E Castings ${info.project.name} ${Date.now()}`;
    await page.goto('/signup');
    await page.fill('#s-name', 'Asha Verma');
    await page.fill('#s-email', email);
    await page.fill('#s-password', 'long-enough-password');
    await page.fill('#s-company', company);
    await page.fill('#s-city', 'Lucknow');
    await page.selectOption('#s-sector', 'castings');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByTestId('company-pending')).toBeVisible();
    await shot(page, info, 'signup-pending');
    await logout(page, isMobile(info));

    await login(page, ADMIN.email, ADMIN.password);
    await expect(page).toHaveURL(/\/admin$/);
    await page.getByTestId(`approve-${company}`).click();
    await expect(page.getByTestId(`approve-${company}`)).toHaveCount(0);
    await shot(page, info, 'admin-overview');
    await logout(page, isMobile(info));

    await login(page, email, 'long-enough-password');
    await expect(page.getByTestId('company-pending')).toHaveCount(0);
    await expect(page.getByText('No approved data yet')).toBeVisible();
    await noHorizontalScroll(page);
    await shot(page, info, 'new-company-overview');
  });
});

test.describe('data flow', () => {
  test('upload a bill → queue extraction → review with a reasoned edit → approve', async ({ page, consoleErrors }, info) => {
    void consoleErrors;
    await login(page, 'compliance@demo-fasteners.example', DEMO_PASSWORD);
    const base = new URL(page.url()).pathname.replace(/\/$/, '');
    await page.goto(`${base}/upload`);
    await page.getByTestId('file-input').setInputFiles(uniquePdf(`e2e-bill-${info.project.name}`));
    await expect(page.getByTestId('upload-items').locator('[data-state="done"]')).toBeVisible({ timeout: 45_000 });
    await shot(page, info, 'upload-done');

    await page.goto(`${base}/review`);
    const row = page.getByTestId('review-rows').locator('tr', { hasText: `e2e-bill-${info.project.name}` });
    await row.getByRole('link').click();
    await expect(page.getByText('Simulated extraction (MockProvider)')).toBeVisible();
    await page.fill('#f-unitsKwh', '45678');
    await expect(page.getByTestId('approve')).toBeDisabled(); // a reason is required
    await page.getByTestId('reason-unitsKwh').fill('Matches the meter reading on page 2');
    await shot(page, info, 'review-edit');
    await page.getByTestId('approve').click();
    await expect(page.getByTestId('activity-created')).toBeVisible();
    await expect(page.getByTestId('activity-created')).toContainText('45,678');
    await noHorizontalScroll(page);
    await shot(page, info, 'review-approved');

    await page.goto(`${base}/activity`);
    await expect(page.getByTestId('activity-rows')).toContainText('45,678');
  });

  test('emissions view shows totals, per-tonne by CN code and lineage', async ({ page, consoleErrors }, info) => {
    void consoleErrors;
    await login(page, 'owner@demo-fasteners.example', DEMO_PASSWORD);
    const base = new URL(page.url()).pathname.replace(/\/$/, '');
    await expect(page.getByTestId('overview-stats')).toBeVisible();
    await shot(page, info, 'overview');
    await page.goto(`${base}/emissions`);
    await expect(page.getByTestId('emission-totals')).toBeVisible();
    await expect(page.getByTestId('per-tonne-rows')).toContainText('731815');
    await expect(page.getByTestId('quality-flags')).toContainText('demo factor');
    await noHorizontalScroll(page);
    await shot(page, info, 'emissions');
    await page.getByRole('button', { name: /Grid electricity/ }).click();
    await expect(page.getByTestId('lineage-factor').first()).toContainText('demo-1.0');
    await shot(page, info, 'lineage');
    await page.keyboard.press('Escape');
    await page.goto(`${base}/insights`);
    await expect(page.getByTestId('insights').locator('[data-code="pf_low"]').first()).toBeVisible();
    await noHorizontalScroll(page);
    await shot(page, info, 'insights');
  });

  test('report generation: CBAM data pack becomes ready with downloadable files', async ({ page, consoleErrors }, info) => {
    void consoleErrors;
    await login(page, 'owner@demo-fasteners.example', DEMO_PASSWORD);
    const base = new URL(page.url()).pathname.replace(/\/$/, '');
    await page.goto(`${base}/reports`);
    await page.fill('#r-from', '2026-09-01');
    await page.fill('#r-to', '2026-09-30');
    await page.getByTestId('generate-cbam_pack').click();
    const row = page.getByTestId('report-rows').locator('tr[data-type="cbam_pack"]').first();
    await expect(row).toHaveAttribute('data-status', 'ready', { timeout: 60_000 });
    await expect(row.getByRole('button', { name: /cbam-data-pack_2026-09-01_2026-09-30\.xlsx/ })).toBeVisible();
    await expect(row.getByRole('button', { name: /\.pdf/ })).toBeVisible();
    await noHorizontalScroll(page);
    await shot(page, info, 'reports');
  });
});

test.describe('admin', () => {
  test('lead from the pilot form → admin converts it into a company with an owner invite link', async ({ page, consoleErrors }, info) => {
    void consoleErrors;
    const company = `E2E Lead Co ${info.project.name} ${Date.now()}`;
    await page.goto('/pilot');
    await page.fill('#p-name', 'Meera Singh');
    await page.fill('#p-company', company);
    await page.fill('#p-city', 'Kanpur');
    await page.selectOption('#p-sector', 'leather_tannery');
    await page.fill('#p-phone', '9123456780');
    await page.fill('#p-email', `meera.${info.project.name}.${Date.now()}@example.com`);
    await page.getByLabel('BRSR').check();
    await page.getByRole('button', { name: 'Book my pilot' }).click();
    await expect(page.getByTestId('pilot-thanks')).toBeVisible();

    await login(page, ADMIN.email, ADMIN.password);
    await page.goto('/admin/leads');
    await page.getByTestId('lead-rows').getByRole('link', { name: company }).click();
    await page.fill('#cv-end', '2027-03-31');
    await page.getByTestId('convert').click();
    await expect(page.getByTestId('convert-lead')).toContainText('Company created');
    const link = await page.getByTestId('copy-value').inputValue();
    expect(link).toMatch(/\/invite\/[A-Za-z0-9_-]{43}$/);
    await shot(page, info, 'lead-converted');
    await page.getByRole('link', { name: 'Open company' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(company);
    await noHorizontalScroll(page);
    await shot(page, info, 'admin-company');

    // view-as shows the read-only banner
    await page.getByTestId('view-as').click();
    await expect(page.getByTestId('view-as-banner')).toBeVisible();
    await shot(page, info, 'view-as');
  });

  test('admin pages render without overflow', async ({ page, consoleErrors }, info) => {
    void consoleErrors;
    await login(page, ADMIN.email, ADMIN.password);
    for (const p of ['/admin/companies', '/admin/reviews', '/admin/factors', '/admin/templates', '/admin/jobs', '/admin/audit', '/admin/users']) {
      await page.goto(p);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await page.waitForLoadState('networkidle');
      await noHorizontalScroll(page);
      await shot(page, info, p.slice(1).replace('/', '-'));
    }
  });
});
