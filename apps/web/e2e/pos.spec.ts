import type { Page } from '@playwright/test';
import { dialog, dragOnto, expect, money, openTable, printed, table, test } from './fixtures';

test('floor shows live status, zones and the compact grid', async ({ page }) => {
  await expect(table(page, 'T2')).toHaveAttribute('data-status', 'KOT_RUNNING');
  await expect(table(page, 'T2')).toContainText(/00:4\d:\d\d/);
  await expect(table(page, 'T3')).toHaveAttribute('data-status', 'RESERVED');
  await expect(table(page, 'T5')).toHaveAttribute('data-status', 'BILL_PRINTED');
  await expect(page.getByTestId('stat-DIRTY_CLEANING')).toHaveText('Cleaning: 1');
  await table(page, 'R1').getByRole('button', { name: 'Mark Clean' }).click();
  await expect(table(page, 'R1')).toHaveAttribute('data-status', 'AVAILABLE');
  await expect(dialog(page)).toHaveCount(0);

  await page.getByRole('button', { name: 'Rooftop' }).click();
  await expect(table(page, 'T1')).toHaveCount(0);
  await page.getByRole('button', { name: 'Compact Grid' }).click();
  await expect(table(page, 'R2')).toBeVisible();
});

test('takes an order from menu to split settlement using the keyboard shortcuts', async ({ page }) => {
  await openTable(page, 'T1');

  await page.keyboard.press('/');
  await expect(page.getByLabel('Search menu')).toBeFocused();
  await page.keyboard.type('201');
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toContainText('Portion');
  await dialog(page).getByRole('button', { name: /Extra Butter/ }).click();
  await dialog(page).getByRole('button', { name: /^Add ₹410/ }).click();

  await expect(page.getByTestId('upsell')).toContainText('Garlic Naan');
  await expect(page.getByTestId('upsell')).toContainText('78% co-order rate');
  await page.getByTestId('upsell').click();
  const naan = page.getByTestId('line-Garlic Naan');
  await naan.getByRole('button', { name: 'Increase Garlic Naan' }).click();
  await naan.getByRole('button', { name: /Garlic Naan ₹65/ }).click();
  await naan.getByRole('button', { name: 'Less Spicy' }).click();
  await expect(naan).toContainText('Less Spicy');

  await page.getByLabel('Customer phone').fill('9876543210');
  await page.getByRole('button', { name: /Add Meera Iyer/ }).click();
  await expect(page.getByTestId('customer-card')).toContainText('Favourite: Butter Chicken');

  await page.keyboard.press('F2');
  await expect.poll(() => printed(page)).toContain('Less Spicy');
  await expect(naan).toContainText('sent');

  await page.getByRole('button', { name: 'Coupon / Discount' }).click();
  await dialog(page).getByLabel('Coupon code').fill('welcome10');
  await dialog(page).getByRole('button', { name: 'Apply coupon' }).click();
  // 410 + 130 = 540; less 10% = 486; plus 5% GST 24.30 = 510.30, rounded to 510.
  await expect(page.getByTestId('grand-total')).toHaveText('₹510');
  await expect(page.getByTestId('total-CGST')).toContainText('12.15');

  await page.keyboard.press('F4');
  await expect.poll(() => printed(page)).toContain('TAX INVOICE');
  const bill = await printed(page);
  for (const expected of ['GSTIN: 29ABCDE1234F1Z5', 'FSSAI Lic. No.: 11200000000000', 'SAC 996331', 'DEMO DATA']) {
    expect(bill).toContain(expected);
  }
  await expect(page.getByTestId('item-101')).toBeDisabled();

  await page.keyboard.press('F8');
  await dialog(page).getByRole('button', { name: 'Equally' }).click();
  await dialog(page).getByRole('button', { name: 'More splits' }).click();
  await dialog(page).getByRole('button', { name: 'Confirm split' }).click();
  await dialog(page).getByLabel('Cash received').fill('200');
  await expect(dialog(page)).toContainText('Change ₹30');
  await dialog(page).getByRole('button', { name: 'Record cash ₹170' }).click();

  await dialog(page).getByRole('button', { name: 'UPI QR' }).click();
  await expect(dialog(page).getByRole('img', { name: 'UPI payment QR code' }))
    .toHaveAttribute('data-uri', /pa=demo@upi.*am=170\.00/);
  await dialog(page).getByRole('button', { name: 'Payment received ₹170' }).click();
  await dialog(page).getByRole('button', { name: 'Credit card' }).click();
  await dialog(page).getByRole('button', { name: 'Payment received ₹170' }).click();

  await expect(dialog(page)).toContainText('Paid in full');
  expect(await money(page.getByTestId('settle-due'))).toBe(0);
  await dialog(page).getByRole('button', { name: 'Done' }).click();
  await page.getByRole('link', { name: 'Tables' }).click();
  await expect(table(page, 'T1')).toHaveAttribute('data-status', 'DIRTY_CLEANING');
});

test('splits a printed bill by item', async ({ page }) => {
  await table(page, 'T5').click();
  await dialog(page).getByRole('button', { name: 'Settle / Split' }).click();
  await dialog(page).getByRole('button', { name: 'By item' }).click();
  await expect(dialog(page).getByRole('button', { name: 'Confirm split' })).toBeDisabled();
  await dialog(page).getByRole('group', { name: 'Bill for Dal Makhani' }).getByRole('button', { name: 'Bill 2' }).click();
  await dialog(page).getByRole('button', { name: 'Confirm split' }).click();
  for (let i = 0; i < 2; i += 1) await dialog(page).getByRole('button', { name: /^Record cash/ }).click();
  await expect(dialog(page)).toContainText('Paid in full');
});

test('a double-click records only one payment', async ({ page }) => {
  await table(page, 'T5').click();
  await dialog(page).getByRole('button', { name: 'Settle / Split' }).click();
  await dialog(page).getByRole('button', { name: 'Equally' }).click();
  await dialog(page).getByRole('button', { name: 'More splits' }).click();
  await dialog(page).getByRole('button', { name: 'Confirm split' }).click();
  await dialog(page).getByRole('button', { name: /^Record cash/ }).dblclick();
  await expect(dialog(page).getByRole('button', { name: /^Record cash/ })).toBeEnabled();
  expect(await money(page.getByTestId('settle-paid'))).toBe(252);
});

test('reverses a payment taken by mistake', async ({ page }) => {
  await table(page, 'T5').click();
  await dialog(page).getByRole('button', { name: 'Settle / Split' }).click();
  await dialog(page).getByLabel('Amount', { exact: true }).fill('100');
  await dialog(page).getByRole('button', { name: /^Record cash/ }).click();
  await dialog(page).getByRole('button', { name: 'Reverse Cash payment of ₹100' }).click();
  const confirm = page.getByRole('dialog', { name: 'Reverse payment' });
  await confirm.getByRole('button', { name: 'Wrong amount' }).click();
  await confirm.getByRole('button', { name: 'Reverse payment' }).click();
  await expect(page.getByRole('list', { name: 'Reversed payments' })).toContainText('Wrong amount');
  expect(await money(page.getByTestId('settle-paid'))).toBe(0);
  expect(await money(page.getByTestId('settle-due'))).toBe(756);
});

test('cancels a counter order after voiding what the kitchen had', async ({ page }) => {
  await page.getByRole('link', { name: 'Counter' }).click();
  await page.getByTestId('item-101').click();
  await page.keyboard.press('F2');
  await expect(page.getByRole('button', { name: 'Cancel order' })).toHaveCount(0);
  await page.getByTestId('line-Paneer Tikka').getByRole('button', { name: /Paneer Tikka/ }).click();
  await page.getByRole('button', { name: 'Void item' }).click();
  await dialog(page).getByRole('button', { name: 'Wrong item' }).click();
  await dialog(page).getByRole('button', { name: 'Void and notify kitchen' }).click();
  await page.getByRole('button', { name: 'Cancel order' }).click();
  await dialog(page).getByRole('button', { name: 'Guest left' }).click();
  await dialog(page).getByRole('button', { name: 'Cancel order' }).click();
  await expect(page.getByText('Tap an item to start the order.')).toBeVisible();
});

test('shows a booking made for a later day', async ({ page }) => {
  await page.getByRole('button', { name: 'Add guest' }).click();
  await page.getByRole('button', { name: 'Booking', exact: true }).click();
  await page.getByLabel('Guest name').fill('Later Guest');
  await page.getByLabel('Guest phone').fill('9111122222');
  const when = new Date(Date.now() + 3 * 86_400_000);
  await page.getByLabel('Booking time').fill(`${when.toISOString().slice(0, 10)}T20:00`);
  await page.getByRole('button', { name: 'Add guest' }).last().click();
  await expect(page.getByRole('complementary', { name: 'Reservations and waitlist' })).toContainText('Later Guest');
});

test('finds a saved customer typed with the country code', async ({ page }) => {
  await openTable(page, 'T1');
  await page.getByLabel('Customer phone').fill('+91 98765 43210');
  await page.getByRole('button', { name: /Add Meera Iyer/ }).click();
  await expect(page.getByTestId('customer-card')).toContainText('Meera Iyer');
});

test('merges by dragging, then unmerges', async ({ page }) => {
  const target = (await table(page, 'T1').boundingBox())!;
  await dragOnto(page, table(page, 'T4'), target.x + target.width / 2, target.y + target.height / 2);
  await expect(dialog(page)).toContainText('T4 joins T1');
  await dialog(page).getByRole('button', { name: 'Merge' }).click();
  await expect(table(page, 'T1')).toContainText('T1+T4');
  await table(page, 'T4').click();
  await expect(dialog(page)).toContainText('Table T1+T4');
  await dialog(page).getByRole('button', { name: 'Unmerge' }).click();
  await expect(table(page, 'T1')).not.toContainText('T1+T4');
});

test('merges by multi-select and transfers a running order in two taps', async ({ page }) => {
  await table(page, 'T2').click();
  await dialog(page).getByRole('button', { name: 'Transfer table' }).click();
  await table(page, 'T8').click();
  await expect(table(page, 'T8')).toHaveAttribute('data-status', 'KOT_RUNNING');
  await expect(table(page, 'T2')).toHaveAttribute('data-status', 'DIRTY_CLEANING');

  await table(page, 'T8').click();
  await dialog(page).getByRole('button', { name: 'Merge tables' }).click();
  await table(page, 'T1').click();
  await table(page, 'T7').click();
  await page.getByRole('button', { name: 'Confirm merge' }).click();
  await expect(table(page, 'T8')).toContainText('T1+T7+T8');
});

test('rearranges the layout in edit mode and keeps it after reload', async ({ page }) => {
  const before = (await table(page, 'T8').boundingBox())!;
  await page.getByRole('button', { name: 'Edit layout' }).click();
  await dragOnto(page, table(page, 'T8'), before.x + before.width / 2 + 160, before.y + before.height / 2);
  await expect.poll(async () => (await table(page, 'T8').boundingBox())!.x).toBeGreaterThan(before.x + 120);
  await expect(dialog(page)).toHaveCount(0);
  const moved = (await table(page, 'T8').boundingBox())!;
  await page.reload();
  await expect.poll(async () => Math.round((await table(page, 'T8').boundingBox())!.x)).toBe(Math.round(moved.x));
});

test('seats a walk-in from the waitlist', async ({ page }) => {
  const entry = page.getByTestId('waitlist-Priya');
  await expect(entry).toContainText('Table ready');
  await entry.getByRole('button', { name: 'Seat at Best-Fit Table' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Priya seated at' })).toBeVisible();
  await expect(entry).toHaveCount(0);
});

test('keeps billing while offline and still has the order after a reload', async ({ page, context }) => {
  await context.setOffline(true);
  await expect(page.getByText(/^Offline ·/)).toBeVisible();
  await openTable(page, 'T4');
  await page.getByTestId('item-101').click();
  await page.keyboard.press('F2');
  await expect(page.getByTestId('line-Paneer Tikka')).toContainText('sent');
  await expect(page.getByText(/Offline · [1-9]\d* saved on this device/)).toBeVisible();
  // Reloading without a network needs the service worker planned for Phase 3.
  await context.setOffline(false);
  await page.reload();
  await expect(page.getByTestId('line-Paneer Tikka')).toContainText('sent');
});

test('allows one tab at a time so saved orders cannot overwrite each other', async ({ page, context }) => {
  await openTable(page, 'T4');
  await page.getByTestId('item-101').click();
  const locks = () => page.evaluate(async () => (await navigator.locks.query()).held!.map((l) => l.name));
  expect(await locks()).toContain('hospos-pos');
  const second = await context.newPage();
  await second.goto('/pos/tables');
  await expect(second.getByText('This POS is open in another tab.')).toBeVisible();
  expect(await locks()).toContain('hospos-pos');
  await page.close();
  await expect(second.getByTestId('table-T4')).toHaveAttribute('data-status', 'OCCUPIED');
});

for (const [name, saved] of [
  ['has the wrong shape', JSON.stringify({ state: { data: { tables: null }, outbox: [] }, version: 1 })],
  ['is from another version', JSON.stringify({ state: {}, version: 0 })],
] as const) {
  test(`refuses to start, and keeps the data, when what was saved ${name}`, async ({ page }) => {
    const saveSlot = (value: string | null) => page.evaluate((next) => new Promise<string>((resolve, reject) => {
      const open = indexedDB.open('hospos');
      open.onerror = reject;
      open.onsuccess = () => {
        const tx = open.result.transaction('state', 'readwrite');
        const store = tx.objectStore('state');
        if (next !== null) store.put(next, 'hospos-pos');
        const read = store.get('hospos-pos');
        tx.oncomplete = () => resolve(read.result as string);
        tx.onerror = reject;
      };
    }), value);
    await openTable(page, 'T4');
    await page.getByTestId('item-101').click();
    await expect.poll(() => saveSlot(null)).toContain('addItem');
    await saveSlot(saved);
    await page.reload();
    await expect(page.getByText(/Saved data could not be loaded/)).toBeVisible();
    expect(await saveSlot(null)).toBe(saved);
  });
}

test('keeps the payment buttons on screen on a landscape phone', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await table(page, 'T2').click();
  await dialog(page).getByRole('button', { name: 'Open order' }).click();
  await expect(page.getByRole('button', { name: 'Settle & Pay (F8)' })).toBeInViewport({ ratio: 1 });
});

test('sells from a phone, switching between menu and cart', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.getByRole('link', { name: 'Counter' }).click();
  await page.getByTestId('item-101').click();
  await page.getByRole('navigation', { name: 'Switch panel' }).getByRole('button', { name: /^Cart · 1/ }).click();
  await expect(page.getByTestId('line-Paneer Tikka')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Settle & Pay (F8)' })).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test('counter orders switch between takeaway and delivery', async ({ page }) => {
  await page.getByRole('link', { name: 'Counter' }).click();
  await page.getByTestId('item-101').click();
  await expect(page.getByTestId('total-Packaging')).toContainText('10');
  await page.getByRole('button', { name: 'Delivery' }).click();
  await expect(page.getByRole('button', { name: 'Delivery' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('line-Paneer Tikka')).toBeVisible();
});

test('lays out the three panes at 18/47/35 with no horizontal overflow', async ({ page }, info) => {
  await page.screenshot({ path: info.outputPath('floor-dark.png') });
  for (const size of [{ width: 1366, height: 768 }, { width: 1024, height: 768 }]) {
    await page.setViewportSize(size);
    await openTableByUrl(page);
    const widths = await Promise.all(['Menu categories', 'Menu', 'Cart'].map(async (name) =>
      (await page.getByLabel(name, { exact: true }).boundingBox())!.width / size.width));
    [0.18, 0.47, 0.35].forEach((share, i) => expect(widths[i]).toBeCloseTo(share, 2));
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width);
    await expect(page.getByRole('button', { name: 'Settle & Pay (F8)' })).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: info.outputPath(`terminal-${size.width}.png`) });
    await page.getByRole('link', { name: 'Tables' }).click();
  }
  await page.getByRole('button', { name: 'Switch to light mode' }).click();
  await expect(page.locator('html')).toHaveClass(/light/);
  await page.screenshot({ path: info.outputPath('floor-light.png') });
});

/** Opens the running order on T2 without depending on the floor layout at small sizes. */
async function openTableByUrl(page: Page) {
  await page.getByTestId('table-T2').click();
  await dialog(page).getByRole('button', { name: 'Open order' }).click();
}
