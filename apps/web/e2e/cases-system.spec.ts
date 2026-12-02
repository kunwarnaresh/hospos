// Test cases: saved data, tabs, settings, navigation and screen sizes.
import type { Page } from '@playwright/test';
import { expect, item, line, openTable, table, test, testCase, toFloor } from './fixtures';

test.describe('Saved data and tabs', () => {
  testCase('TC-SYS-01', 'orders and settings survive a reload',
    'Switch to light mode, add an item on T1, reload.', 'Light mode and the order are still there.',
    async ({ page }) => {
      await page.getByRole('button', { name: 'Switch to light mode' }).click();
      await openTable(page, 'T1');
      await item(page, '101').click();
      await expect(line(page, 'Paneer Tikka')).toBeVisible();
      await page.reload();
      await expect(line(page, 'Paneer Tikka')).toBeVisible();
      await expect(page.locator('html')).toHaveClass(/light/);
    });

  testCase('TC-SYS-02', 'reset asks first',
    'Add an item, press Reset demo and refuse; press again and accept.',
    'Refusing keeps the order; accepting restores the sample floor.',
    async ({ page }) => {
      await openTable(page, 'T1');
      await item(page, '101').click();
      await toFloor(page);
      page.once('dialog', (d) => void d.dismiss());
      await page.getByRole('button', { name: 'Reset demo' }).click();
      await expect(table(page, 'T1')).toHaveAttribute('data-status', 'OCCUPIED');
      page.once('dialog', (d) => void d.accept());
      await page.getByRole('button', { name: 'Reset demo' }).click();
      await expect(table(page, 'T1')).toHaveAttribute('data-status', 'AVAILABLE');
    });

  testCase('TC-SYS-03', 'without browser tab locks, an out-of-date tab cannot overwrite newer data',
    'In a browser without Web Locks (plain HTTP): open two tabs. Take an order in the second, then in the first.',
    'The first tab stops and asks for a reload; the second tab\'s order is kept.',
    async ({ page, context }) => {
      await context.addInitScript(() => { Object.defineProperty(navigator, 'locks', { value: undefined }); });
      await page.reload();
      await expect(table(page, 'T1')).toBeVisible();
      const second = await context.newPage();
      await second.goto('/pos/tables');
      await openTable(second, 'T4');
      await item(second, '101').click();
      await expect(second.getByText(/Online · 1 saved/)).toBeVisible();

      await table(page, 'T1').click();
      await page.getByRole('dialog').getByRole('button', { name: 'New order' }).click();
      await item(page, '301').click();
      await expect(page.getByText(/opened in another tab/)).toBeVisible();

      await page.getByRole('button', { name: 'Reload' }).click();
      await expect(page.getByTestId('table-badge')).toHaveText('T1');
      await expect(line(page, 'Garlic Naan')).toHaveCount(0);
      await toFloor(page);
      await expect(table(page, 'T4')).toHaveAttribute('data-status', 'OCCUPIED');
      await expect(table(page, 'T1')).toHaveAttribute('data-status', 'AVAILABLE');
    });

  testCase('TC-SYS-06', 'a terminal on a plain HTTP network address can take orders',
    'In a browser as served over plain HTTP (no secure-only features): add an item and print the bill.',
    'The order is taken and billed with no error.',
    async ({ page, context }) => {
      await context.addInitScript(() => {
        Object.defineProperty(navigator, 'locks', { value: undefined });
        Object.defineProperty(Crypto.prototype, 'randomUUID', { value: undefined });
      });
      await page.reload();
      await openTable(page, 'T1');
      await item(page, '101').click();
      await expect(line(page, 'Paneer Tikka')).toBeVisible();
      await page.keyboard.press('F4');
      await expect(page.getByText('Bill printed. Editing is locked.')).toBeVisible();
    });

  testCase('TC-SYS-04', 'unknown addresses return to the floor plan',
    'Visit /nowhere and /pos/terminal/unknown.', 'Both show the floor plan.',
    async ({ page }) => {
      for (const path of ['/nowhere', '/pos/terminal/unknown']) {
        await page.goto(path);
        await expect(page).toHaveURL(/\/pos\/tables$/);
      }
    });

  testCase('TC-SYS-05', 'billing works without a network and says so',
    'Go offline, take an order, go back online.', 'Offline badge while disconnected; the order remains.',
    async ({ page, context }) => {
      await context.setOffline(true);
      await expect(page.getByText(/^Offline ·/)).toBeVisible();
      await openTable(page, 'T1');
      await item(page, '101').click();
      await context.setOffline(false);
      await expect(page.getByText(/^Online ·/)).toBeVisible();
      await expect(line(page, 'Paneer Tikka')).toBeVisible();
    });
});

const SIZES = [
  ['TC-RSP-01', 'small phone', 360, 640],
  ['TC-RSP-02', 'large phone', 430, 932],
  ['TC-RSP-03', 'tablet upright', 768, 1024],
  ['TC-RSP-04', 'phone sideways', 844, 390],
  ['TC-RSP-05', 'full HD desktop', 1920, 1080],
] as const;

const noSidewaysScroll = async (page: Page, width: number) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

test.describe('Screen sizes', () => {
  for (const [id, name, width, height] of SIZES) {
    testCase(id, `a sale can be completed on a ${name}`,
      `At ${width}×${height}: open the counter, add an item, take cash.`,
      'No sideways scrolling; payment completes.',
      async ({ page }) => {
        await page.setViewportSize({ width, height });
        await noSidewaysScroll(page, width);
        await page.getByRole('link', { name: 'Counter' }).click();
        await item(page, '101').click();
        const cartTab = page.getByRole('navigation', { name: 'Switch panel' }).getByRole('button', { name: /^Cart/ });
        if (width < 768) await cartTab.click();
        await noSidewaysScroll(page, width);
        const pay = page.getByRole('button', { name: 'Settle & Pay (F8)' });
        await expect(pay).toBeInViewport({ ratio: 1 });
        await pay.click();
        await page.getByRole('dialog').getByRole('button', { name: /^Record cash/ }).click();
        await expect(page.getByRole('dialog')).toContainText('Paid in full');
      });
  }
});
