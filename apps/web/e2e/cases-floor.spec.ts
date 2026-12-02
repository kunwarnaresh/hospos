// Test cases: floor plan, table operations, bookings and the waitlist.
import type { Page } from '@playwright/test';
import {
  dialog, dock, dragOnto, expect, item, line, openTable, table, test, testCase, toasts, toFloor,
} from './fixtures';

// A fixed afternoon, so "later today" and "another day" mean the same on every run.
test.use({ startAt: '2026-11-30T13:00:00+05:30', timezoneId: 'Asia/Kolkata' });

const status = (page: Page, number: string, value: string) =>
  expect(table(page, number)).toHaveAttribute('data-status', value);

async function addGuest(page: Page, guest: { name: string; party?: string; when?: string; table?: string }) {
  await dock(page).getByRole('button', { name: 'Add guest' }).click();
  if (guest.when) await dock(page).getByRole('button', { name: 'Booking', exact: true }).click();
  await page.getByLabel('Guest name').fill(guest.name);
  await page.getByLabel('Guest phone').fill('9812345678');
  if (guest.party) await page.getByLabel('Party size').fill(guest.party);
  if (guest.when) await page.getByLabel('Booking time').fill(guest.when);
  if (guest.table) await page.getByLabel('Table', { exact: true }).selectOption({ label: guest.table });
  await dock(page).getByRole('button', { name: 'Add guest' }).click();
}

const booking = (page: Page, name: string) => dock(page).getByRole('listitem').filter({ hasText: name });

test.describe('Floor plan', () => {
  testCase('TC-FLR-01', 'table counts match the floor',
    'Load the floor plan.', '9 available, 1 occupied, 2 KOT running, 1 bill printed, 1 reserved, 1 cleaning.',
    async ({ page }) => {
      const expected = { AVAILABLE: 9, OCCUPIED: 1, KOT_RUNNING: 2, BILL_PRINTED: 1, RESERVED: 1, DIRTY_CLEANING: 1 };
      for (const [key, count] of Object.entries(expected)) {
        await expect(page.getByTestId(`stat-${key}`)).toContainText(`: ${count}`);
      }
    });

  testCase('TC-FLR-02', 'the table panel summarises the running order',
    'Tap T2.', 'Shows items with sent state, guests, total and actions.',
    async ({ page }) => {
      await table(page, 'T2').click();
      await expect(dialog(page)).toContainText('2 × Butter Chicken');
      await expect(dialog(page)).toContainText('sent');
      await expect(dialog(page)).toContainText('3 guests');
      for (const name of ['Open order', 'Print bill', 'Settle / Split', 'Transfer table', 'Merge tables']) {
        await expect(dialog(page).getByRole('button', { name })).toBeVisible();
      }
    });

  testCase('TC-FLR-03', 'a dirty table cannot take an order until cleaned',
    'Tap dirty table R1, check the actions offered, then Mark Clean.',
    'No New order button while dirty; available after Mark Clean.',
    async ({ page }) => {
      await table(page, 'R1').click();
      await expect(dialog(page).getByRole('button', { name: /New order/ })).toHaveCount(0);
      await dialog(page).getByRole('button', { name: 'Mark Clean' }).click();
      await status(page, 'R1', 'AVAILABLE');
    });

  testCase('TC-FLR-04', 'merged tables share one bill and are released together',
    'Order on T4 and T1, merge T4 into T1, pay.',
    'Label T1+T4, both items on one bill, both tables need cleaning after payment.',
    async ({ page }) => {
      await openTable(page, 'T4');
      await item(page, '101').click();
      await toFloor(page);
      await openTable(page, 'T1');
      await item(page, '301').click();
      await toFloor(page);
      await table(page, 'T1').click();
      await dialog(page).getByRole('button', { name: 'Merge tables' }).click();
      await table(page, 'T4').click();
      await page.getByRole('button', { name: 'Confirm merge' }).click();
      await expect(table(page, 'T1')).toContainText('T1+T4');
      await table(page, 'T4').click();
      await dialog(page).getByRole('button', { name: 'Open order' }).click();
      await expect(line(page, 'Paneer Tikka')).toBeVisible();
      await expect(line(page, 'Garlic Naan')).toBeVisible();
      await page.keyboard.press('F8');
      await dialog(page).getByRole('button', { name: /^Record cash/ }).click();
      await dialog(page).getByRole('button', { name: 'Done' }).click();
      await toFloor(page);
      await status(page, 'T1', 'DIRTY_CLEANING');
      await status(page, 'T4', 'DIRTY_CLEANING');
    });

  testCase('TC-FLR-05', 'billed and dirty tables cannot be merged',
    'Start a merge from T1 and choose billed T5.', 'A message explains why; nothing merges.',
    async ({ page }) => {
      await table(page, 'T1').click();
      await dialog(page).getByRole('button', { name: 'Merge tables' }).click();
      await table(page, 'T5').click();
      await page.getByRole('button', { name: 'Confirm merge' }).click();
      await expect(toasts(page).filter({ hasText: 'printed bill' })).toBeVisible();
      await expect(table(page, 'T1')).not.toContainText('T1+T5');
    });

  testCase('TC-FLR-06', 'transfer refuses a busy table and can be cancelled',
    'Transfer T2 to busy T7, then Cancel.', 'Message shown; T2 keeps its order.',
    async ({ page }) => {
      await table(page, 'T2').click();
      await dialog(page).getByRole('button', { name: 'Transfer table' }).click();
      await table(page, 'T7').click();
      await expect(toasts(page).filter({ hasText: 'not free' })).toBeVisible();
      await page.getByRole('status').filter({ hasText: /Tap a/ }).getByRole('button', { name: 'Cancel' }).click();
      await status(page, 'T2', 'KOT_RUNNING');
    });

  testCase('TC-FLR-07', 'an order opened by mistake can be cancelled from the floor',
    'Add an item on T1, return, cancel the order with a reason.', 'T1 is available again.',
    async ({ page }) => {
      await openTable(page, 'T1');
      await item(page, '101').click();
      await toFloor(page);
      await table(page, 'T1').click();
      await dialog(page).getByRole('button', { name: 'Cancel order' }).click();
      const confirm = page.getByRole('dialog', { name: /^Cancel order/ });
      await confirm.getByRole('button', { name: 'Opened by mistake' }).click();
      await confirm.getByRole('button', { name: 'Cancel order' }).click();
      await status(page, 'T1', 'AVAILABLE');
    });

  testCase('TC-FLR-08', 'rotating and resizing a table is saved',
    'Edit layout, select T8, rotate twice and widen, reload.', 'Rotation 30° and new width remain.',
    async ({ page }) => {
      const before = (await table(page, 'T8').boundingBox())!.width;
      await page.getByRole('button', { name: 'Edit layout' }).click();
      await table(page, 'T8').click();
      await page.getByRole('button', { name: 'Rotate 15°' }).click();
      await page.getByRole('button', { name: 'Rotate 15°' }).click();
      await page.getByRole('button', { name: 'Wider' }).click();
      await expect(page.getByText(/· 30°/)).toBeVisible();
      await page.reload();
      await page.getByRole('button', { name: 'Edit layout' }).click();
      await table(page, 'T8').click();
      await expect(page.getByText(/· 30°/)).toBeVisible();
      expect((await table(page, 'T8').boundingBox())!.width).toBeGreaterThan(before + 5);
    });

  testCase('TC-FLR-09', 'a table cannot be dragged off the floor plan',
    'Edit layout and drag T8 far past the bottom right.', 'Stored position keeps the table inside 1000 × 460.',
    async ({ page }) => {
      await page.getByRole('button', { name: 'Edit layout' }).click();
      await dragOnto(page, table(page, 'T8'), 1360, 760);
      await expect(page.getByText(/^870, 330 /)).toBeVisible();
    });

  testCase('TC-FLR-10', 'tables can be opened with the keyboard',
    'Focus T1, press Enter, press Escape.', 'The panel opens and focus returns to T1.',
    async ({ page }) => {
      await table(page, 'T1').focus();
      await page.keyboard.press('Enter');
      await expect(dialog(page)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(table(page, 'T1')).toBeFocused();
    });
});

test.describe('Bookings and waitlist', () => {
  testCase('TC-RES-01', 'a walk-in joins the queue and is seated',
    'Add walk-in "Neha", party of 2, then Seat at Best-Fit Table.',
    'Neha appears with a wait, is seated at a named table and leaves the queue.',
    async ({ page }) => {
      await addGuest(page, { name: 'Neha' });
      const entry = page.getByTestId('waitlist-Neha');
      await expect(entry).toContainText(/Table ready|min/);
      await entry.getByRole('button', { name: 'Seat at Best-Fit Table' }).click();
      await expect(toasts(page).filter({ hasText: /Neha seated at \w+/ })).toBeVisible();
      await expect(entry).toHaveCount(0);
    });

  testCase('TC-RES-02', 'a party too big for any table is told to merge',
    'Add a walk-in of 12 and try to seat them.', '"Merge needed" and a clear refusal.',
    async ({ page }) => {
      await addGuest(page, { name: 'Bigparty', party: '12' });
      const entry = page.getByTestId('waitlist-Bigparty');
      await expect(entry).toContainText('Merge needed');
      await entry.getByRole('button', { name: 'Seat at Best-Fit Table' }).click();
      await expect(toasts(page).filter({ hasText: 'No free table seats 12' })).toBeVisible();
    });

  testCase('TC-RES-03', 'bad bookings are refused',
    'Book in the past; book 6 people on a 4-seat table; book over an existing booking.',
    'Each shows its own message and nothing is saved.',
    async ({ page }) => {
      await addGuest(page, { name: 'Past', when: '2026-11-30T09:00' });
      await expect(toasts(page).filter({ hasText: 'in the past' })).toBeVisible();
      await dock(page).getByRole('button', { name: 'Close form' }).click();
      await addGuest(page, { name: 'Toobig', party: '6', when: '2026-11-30T19:00', table: 'T4 · 4 seats' });
      await expect(toasts(page).filter({ hasText: 'seats only 4' })).toBeVisible();
      await dock(page).getByRole('button', { name: 'Close form' }).click();
      await addGuest(page, { name: 'Clash', when: '2026-11-30T13:30', table: 'T3 · 4 seats' });
      await expect(toasts(page).filter({ hasText: 'already booked for Rahul' })).toBeVisible();
      await dock(page).getByRole('button', { name: 'Close form' }).click();
      for (const name of ['Past', 'Toobig', 'Clash']) await expect(booking(page, name)).toHaveCount(0);
    });

  testCase('TC-RES-04', 'a booking holds its table shortly before it is due',
    'Book T4 for 13:30 (30 minutes from now).', 'T4 shows Reserved with the guest name.',
    async ({ page }) => {
      await addGuest(page, { name: 'Soon Guest', when: '2026-11-30T13:30', table: 'T4 · 4 seats' });
      await status(page, 'T4', 'RESERVED');
      await expect(table(page, 'T4')).toContainText('Soon');
    });

  testCase('TC-RES-05', 'a booking for another day cannot be seated or marked no-show today',
    'Book a table for 3 December.', 'It is listed with its date and offers only Confirm or Cancel.',
    async ({ page }) => {
      await addGuest(page, { name: 'Thursday', when: '2026-12-03T20:00' });
      await expect(booking(page, 'Thursday')).toContainText(/3 Dec|Dec 3/);
      await expect(booking(page, 'Thursday').getByRole('button', { name: 'Seat', exact: true })).toHaveCount(0);
      await expect(booking(page, 'Thursday').getByRole('button', { name: 'No-show' })).toHaveCount(0);
      await expect(booking(page, 'Thursday').getByRole('button', { name: 'Cancel' })).toBeVisible();
    });

  testCase('TC-RES-06', 'a booking later today can still be seated early',
    'Look at the 15:30 booking.', 'Seat and No-show are offered.',
    async ({ page }) => {
      await expect(booking(page, 'Fatima Khan').getByRole('button', { name: 'Seat', exact: true })).toBeVisible();
      await expect(booking(page, 'Fatima Khan').getByRole('button', { name: 'No-show' })).toBeVisible();
    });

  testCase('TC-RES-07', 'confirm, no-show and cancel update the list and the floor',
    'Confirm Joseph; mark Rahul no-show; cancel Fatima.',
    'Joseph is confirmed; T3 is released; entries no longer offer actions.',
    async ({ page }) => {
      await booking(page, 'Joseph').getByRole('button', { name: 'Confirm' }).click();
      await expect(booking(page, 'Joseph')).toContainText('confirmed');
      await booking(page, 'Rahul').getByRole('button', { name: 'No-show' }).click();
      await status(page, 'T3', 'AVAILABLE');
      await expect(booking(page, 'Rahul').getByRole('button')).toHaveCount(0);
      await booking(page, 'Fatima').getByRole('button', { name: 'Cancel' }).click();
      await expect(booking(page, 'Fatima')).toContainText('cancelled');
    });

  testCase('TC-RES-08', 'a walk-in who leaves can be removed',
    'Remove Priya from the queue.', 'The queue drops to one.',
    async ({ page }) => {
      await page.getByTestId('waitlist-Priya').getByRole('button', { name: 'Remove' }).click();
      await expect(dock(page)).toContainText('Walk-in queue (1)');
    });
});
