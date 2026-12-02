// Shared setup for browser tests: every test fails on a console or page error,
// and printing is captured so ticket contents can be checked.
import { expect, test as base, type Locator, type Page } from '@playwright/test';

declare global {
  interface Window { printed: string[] }
}

export const test = base.extend<{ page: Page; startAt: string | null }>({
  /** Fixes the browser clock, for cases that depend on the time of day. */
  startAt: [null, { option: true }],
  page: async ({ page, startAt }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()); });
    if (startAt) await page.clock.setFixedTime(new Date(startAt));
    await page.addInitScript(() => {
      window.printed = [];
      window.print = () => { window.printed.push(document.getElementById('print-root')!.textContent ?? ''); };
    });
    await page.goto('/pos/tables');
    await expect(page.getByRole('button', { name: 'All Zones' })).toBeVisible();
    await use(page);
    expect(errors).toEqual([]);
  },
});

/** A numbered test case. The steps and expected result feed the written report. */
export function testCase(
  id: string, title: string, steps: string, expected: string,
  body: Parameters<typeof test>[2],
) {
  test(`${id} ${title}`, {
    annotation: [{ type: 'steps', description: steps }, { type: 'expected', description: expected }],
  }, body);
}

export { expect };

export const table = (page: Page, number: string) => page.getByTestId(`table-${number}`);
export const dialog = (page: Page) => page.getByRole('dialog');
export const item = (page: Page, code: string) => page.getByTestId(`item-${code}`);
export const line = (page: Page, name: string) => page.getByTestId(`line-${name}`);
export const toasts = (page: Page) => page.locator('[aria-live="polite"] > button');
export const dock = (page: Page) => page.getByRole('complementary', { name: 'Reservations and waitlist' });
export const printed = (page: Page) => page.evaluate(() => window.printed.join('\n'));
export const lastPrinted = (page: Page) => page.evaluate(() => window.printed.at(-1) ?? '');
export const money = async (locator: Locator) => Number((await locator.innerText()).replace(/[^\d.]/g, ''));

export async function openTable(page: Page, number: string) {
  await table(page, number).click();
  await dialog(page).getByRole('button', { name: /New order|Open order/ }).click();
  await expect(page.getByTestId('table-badge')).toContainText(number);
}

export async function openCounter(page: Page) {
  await page.getByRole('link', { name: 'Counter' }).click();
  await expect(page.getByTestId('table-badge')).toHaveText('Counter');
}

export async function toFloor(page: Page) {
  await page.getByRole('link', { name: 'Tables', exact: true }).click();
  await expect(page.getByRole('button', { name: 'All Zones' })).toBeVisible();
}

/** Opens the extra controls (notes, discount, void) under a cart line. */
export const expandLine = (page: Page, name: string) => line(page, name).locator('button[aria-expanded]').click();

export async function settle(page: Page) {
  await page.getByRole('button', { name: 'Settle & Pay (F8)' }).click();
  await expect(dialog(page).getByTestId('settle-due')).toBeVisible();
}

export async function dragOnto(page: Page, source: Locator, x: number, y: number) {
  const box = (await source.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 12 });
  await page.mouse.up();
}
