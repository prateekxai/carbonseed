import { test as base, expect, type Page, type TestInfo } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ADMIN = { email: process.env.E2E_ADMIN_EMAIL ?? '', password: process.env.E2E_ADMIN_PASSWORD ?? '' };
export const DEMO_PASSWORD = process.env.E2E_DEMO_PASSWORD ?? '';
const SHOTS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../test-results/screenshots');

/** Page fixture that fails the test on any console error or uncaught exception. */
export const test = base.extend<{ consoleErrors: string[] }>({
  consoleErrors: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    page.on('pageerror', (e) => errors.push(String(e)));
    await use(errors);
    expect(errors, 'console errors').toEqual([]);
  },
});
export { expect };

export async function shot(page: Page, info: TestInfo, name: string) {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${info.project.name}__${name}.png`), fullPage: true });
}

export async function noHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, 'horizontal overflow (px)').toBeLessThanOrEqual(1);
}

export async function login(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.fill('#l-email', email);
  await page.fill('#l-password', password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.waitForURL(/\/(app|admin)/);
}

export async function logout(page: Page, mobile: boolean) {
  if (mobile) await page.getByTestId('app-menu').click();
  await page.getByTestId('logout').filter({ visible: true }).first().click();
  await page.waitForURL(/\/login/);
}

export const isMobile = (info: TestInfo) => info.project.name.startsWith('mobile');

export function uniquePdf(label: string): { name: string; mimeType: string; buffer: Buffer } {
  const body = `%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n% ${label} ${Date.now()} ${Math.random()}\ntrailer<<>>\n%%EOF\n`;
  return { name: `${label.replace(/\W+/g, '-')}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from(body) };
}
