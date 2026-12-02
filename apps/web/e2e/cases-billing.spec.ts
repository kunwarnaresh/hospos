// Test cases: tax, printed bills, payments and splits.
// Expected amounts are calculated by hand from the sample menu.
import type { Page } from '@playwright/test';
import {
  dialog, expandLine, expect, item, lastPrinted, line, money, openCounter, openTable, settle, table, test,
  testCase, toasts, toFloor,
} from './fixtures';

const total = (page: Page, label: string) => page.getByTestId(`total-${label}`);
const cash = (page: Page) => dialog(page).getByRole('button', { name: /^Record cash/ });
const received = (page: Page) => dialog(page).getByRole('button', { name: /^Payment received/ });
const amounts = async (page: Page) => ({
  total: await money(page.getByTestId('settle-total')),
  paid: await money(page.getByTestId('settle-paid')),
  due: await money(page.getByTestId('settle-due')),
});

/** T1 with one Paneer Tikka: ₹280 + ₹14 GST = ₹294. */
async function smallBill(page: Page) {
  await openTable(page, 'T1');
  await item(page, '101').click();
  await settle(page);
}

test.describe('Tax and totals', () => {
  testCase('TC-TAX-01', '5% GST is split equally into CGST and SGST',
    'Dine-in: one Paneer Tikka.', 'Subtotal ₹280, CGST ₹7, SGST ₹7, total ₹294.',
    async ({ page }) => {
      await openTable(page, 'T1');
      await item(page, '101').click();
      await expect(total(page, 'Subtotal')).toContainText('₹280');
      await expect(total(page, 'CGST')).toContainText('₹7');
      await expect(total(page, 'SGST')).toContainText('₹7');
      await expect(page.getByTestId('grand-total')).toHaveText('₹294');
    });

  testCase('TC-TAX-02', 'tax is taken out of a tax-inclusive price',
    'Dine-in: one Packaged Water (₹40 including 18% GST).',
    'Subtotal ₹33.90, CGST ₹3.05, SGST ₹3.05, total ₹40.',
    async ({ page }) => {
      await openTable(page, 'T1');
      await item(page, '403').click();
      await expect(total(page, 'Subtotal')).toContainText('33.90');
      await expect(total(page, 'CGST')).toContainText('3.05');
      await expect(page.getByTestId('grand-total')).toHaveText('₹40');
    });

  testCase('TC-TAX-03', 'two tax rates on one bill',
    'Paneer Tikka (5%) and Water (18% inclusive). Print the bill.',
    'CGST ₹10.05, total ₹334; the bill lists both rates.',
    async ({ page }) => {
      await openTable(page, 'T1');
      await item(page, '101').click();
      await item(page, '403').click();
      await expect(total(page, 'CGST')).toContainText('10.05');
      await expect(page.getByTestId('grand-total')).toHaveText('₹334');
      await page.keyboard.press('F4');
      await expect.poll(() => lastPrinted(page)).toContain('CGST @ 2.5%');
      expect(await lastPrinted(page)).toContain('CGST @ 9%');
    });

  testCase('TC-TAX-04', 'item discount lowers the taxable value and the total rounds',
    '20% off one Paneer Tikka, plus 2 Garlic Naan.', 'CGST ₹8.85; total ₹372 with ₹0.30 round off.',
    async ({ page }) => {
      await openTable(page, 'T1');
      await item(page, '101').click();
      await expandLine(page, 'Paneer Tikka');
      await page.getByRole('button', { name: 'Item discount' }).click();
      await dialog(page).getByRole('button', { name: '20%' }).click();
      await dialog(page).getByRole('button', { name: 'Apply', exact: true }).click();
      await item(page, '301').click();
      await item(page, '301').click();
      await expect(total(page, 'CGST')).toContainText('8.85');
      await expect(total(page, 'Round off')).toContainText('0.30');
      await expect(page.getByTestId('grand-total')).toHaveText('₹372');
    });

  testCase('TC-TAX-05', 'flat bill discount is taken before tax',
    '2 Paneer Tikka with ₹100 off the bill.', 'CGST ₹11.50, total ₹483.',
    async ({ page }) => {
      await openTable(page, 'T1');
      await item(page, '101').click();
      await item(page, '101').click();
      await page.getByRole('button', { name: 'Coupon / Discount' }).click();
      await dialog(page).getByRole('button', { name: 'Amount', exact: true }).click();
      await dialog(page).getByLabel('Discount value').fill('100');
      await dialog(page).getByLabel('Discount reason').fill('Manager');
      await dialog(page).getByRole('button', { name: 'Apply', exact: true }).click();
      await expect(total(page, 'CGST')).toContainText('11.50');
      await expect(page.getByTestId('grand-total')).toHaveText('₹483');
    });

  testCase('TC-TAX-06', 'rooftop prices carry the 10% zone surcharge',
    'On R4 add Paneer Tikka.', 'Price ₹308, total ₹323.',
    async ({ page }) => {
      await openTable(page, 'R4');
      await item(page, '101').click();
      await expect(line(page, 'Paneer Tikka')).toContainText('₹308');
      await expect(page.getByTestId('grand-total')).toHaveText('₹323');
    });
});

test.describe('Bills', () => {
  testCase('TC-BIL-01', 'the printed bill carries the legal details',
    'Print a bill for one Paneer Tikka.',
    'Tax invoice with GSTIN, FSSAI, invoice number, HSN, tax lines, total and demo warning.',
    async ({ page }) => {
      await openTable(page, 'T1');
      await item(page, '101').click();
      await page.keyboard.press('F4');
      await expect.poll(() => lastPrinted(page)).toContain('TAX INVOICE');
      const bill = await lastPrinted(page);
      for (const text of ['GSTIN: 29ABCDE1234F1Z5', 'FSSAI Lic. No.:', 'SAC 996331', 'Taxable value280.00', 'CGST @ 2.5%7.00', 'SGST @ 2.5%7.00',
        'GRAND TOTAL₹294.00', 'Rupees Two Hundred Ninety-Four Only', 'Place of supplyKarnataka (29)',
        'Tax payable on reverse charge: No', 'ORIGINAL FOR RECIPIENT', 'DEMO DATA']) {
        expect(bill).toContain(text);
      }
      expect(bill).toMatch(/Invoice No\.T1\/\d{4}\/\d{6}/);
    });

  testCase('TC-BIL-02', 'a printed bill is locked until reopened, and keeps its number',
    'Print, check editing, reopen, add an item, print again.',
    'Locked while printed; same invoice number after reprint.',
    async ({ page }) => {
      await openTable(page, 'T1');
      await item(page, '101').click();
      await page.keyboard.press('F4');
      await expect(item(page, '101')).toBeDisabled();
      await expect.poll(() => lastPrinted(page)).toContain('Invoice');
      const number = (await lastPrinted(page)).match(/Invoice No\.T1\/\d{4}\/\d{6}/)![0];
      await page.getByRole('button', { name: 'Reopen bill' }).click();
      await item(page, '301').click();
      await page.keyboard.press('F4');
      await expect.poll(() => lastPrinted(page)).toMatch(/TAX INVOICE.*Garlic Naan/s);
      expect(await lastPrinted(page)).toContain(number);
    });

  testCase('TC-BIL-03', 'invoice numbers run in sequence',
    'Print bills on T1 then T4.', 'The second number is one higher.',
    async ({ page }) => {
      const numbers: number[] = [];
      for (const t of ['T1', 'T4']) {
        await openTable(page, t);
        await item(page, '101').click();
        await page.keyboard.press('F4');
        await expect.poll(() => lastPrinted(page)).toContain(`Table${t}`);
        numbers.push(Number((await lastPrinted(page)).match(/Invoice No\.T1\/\d{4}\/(\d{6})/)![1]));
        await toFloor(page);
      }
      expect(numbers[1]).toBe(numbers[0]! + 1);
    });

  testCase('TC-BIL-08', 'a Zomato order is billed without GST under section 9(5)',
    'At the counter, choose Zomato, add Paneer Tikka and print the bill.',
    'The bill charges no CGST or SGST and says Zomato pays the GST.',
    async ({ page }) => {
      await openCounter(page);
      await page.getByRole('button', { name: 'Zomato' }).click();
      await item(page, '101').click();
      await page.keyboard.press('F4');
      await expect.poll(() => lastPrinted(page)).toContain('section 9(5)');
      const bill = await lastPrinted(page);
      expect(bill).toContain('paid by Zomato');
      expect(bill).not.toContain('TAX INVOICE');
      expect(bill).not.toMatch(/[CS]GST @/);
    });

  testCase('TC-BIL-04', 'a fully discounted bill closes without payment',
    '100% bill discount, then print.', 'Message that nothing is due; the table needs cleaning.',
    async ({ page }) => {
      await openTable(page, 'T1');
      await item(page, '101').click();
      await page.getByRole('button', { name: 'Coupon / Discount' }).click();
      await dialog(page).getByLabel('Discount value').fill('100');
      await dialog(page).getByLabel('Discount reason').fill('Complimentary');
      await dialog(page).getByRole('button', { name: 'Apply', exact: true }).click();
      await page.keyboard.press('F4');
      await expect(toasts(page).filter({ hasText: 'Nothing to pay' })).toBeVisible();
      await toFloor(page);
      await expect(table(page, 'T1')).toHaveAttribute('data-status', 'DIRTY_CLEANING');
    });
});

test.describe('Payments', () => {
  testCase('TC-PAY-01', 'cash shows the change and blocks a short amount',
    'Bill ₹294. Enter ₹200 received, then ₹500.', 'Short ₹94 and disabled; then change ₹206 and enabled.',
    async ({ page }) => {
      await smallBill(page);
      await dialog(page).getByLabel('Cash received').fill('200');
      await expect(dialog(page)).toContainText('Short ₹94');
      await expect(cash(page)).toBeDisabled();
      await dialog(page).getByLabel('Cash received').fill('500');
      await expect(dialog(page)).toContainText('Change ₹206');
      await expect(cash(page)).toBeEnabled();
    });

  testCase('TC-PAY-02', 'a cash tip counts against the money received',
    'Tip ₹20 with ₹300, then ₹400 received.', 'Short ₹14, then change ₹86.',
    async ({ page }) => {
      await smallBill(page);
      await dialog(page).getByLabel('Tip (optional)').fill('20');
      await dialog(page).getByLabel('Cash received').fill('300');
      await expect(dialog(page)).toContainText('Short ₹14');
      await dialog(page).getByLabel('Cash received').fill('400');
      await expect(dialog(page)).toContainText('Change ₹86');
    });

  testCase('TC-PAY-03', 'the UPI QR asks for the bill plus tip',
    'Choose UPI QR and add a ₹20 tip.', 'QR requests ₹314.00 and follows the amount.',
    async ({ page }) => {
      await smallBill(page);
      await dialog(page).getByRole('button', { name: 'UPI QR' }).click();
      const qr = dialog(page).getByRole('img', { name: 'UPI payment QR code' });
      await expect(qr).toHaveAttribute('data-uri', /am=294\.00/);
      await dialog(page).getByLabel('Tip (optional)').fill('20');
      await expect(qr).toHaveAttribute('data-uri', /am=314\.00/);
    });

  testCase('TC-PAY-04', 'part payments by different methods settle the bill',
    'Pay ₹100 by debit card, ₹100 by wallet, rest by credit card. Print receipt.',
    'Due falls each time; paid in full; receipt lists all three.',
    async ({ page }) => {
      await smallBill(page);
      for (const method of ['Debit card', 'Wallet']) {
        await dialog(page).getByRole('button', { name: method, exact: true }).click();
        await dialog(page).getByLabel('Amount', { exact: true }).fill('100');
        await dialog(page).getByLabel('Approval code (optional)').fill('A123');
        await received(page).click();
        await expect(dialog(page).getByRole('list').first()).toContainText(method);
      }
      expect(await amounts(page)).toEqual({ total: 294, paid: 200, due: 94 });
      await dialog(page).getByRole('button', { name: 'Credit card', exact: true }).click();
      await received(page).click();
      await expect(dialog(page)).toContainText('Paid in full');
      await dialog(page).getByRole('button', { name: 'Print receipt' }).click();
      await expect.poll(() => lastPrinted(page)).toContain('Paid by Credit card');
      expect(await lastPrinted(page)).toContain('Paid by Debit card (A123)100.00');
      expect(await lastPrinted(page)).toContain('Paid by Wallet (A123)100.00');
    });

  testCase('TC-PAY-05', 'more than the amount due is refused',
    'Enter ₹295, 0 and text as the amount.', 'The pay button stays disabled.',
    async ({ page }) => {
      await smallBill(page);
      for (const bad of ['295', '0', 'abc', '']) {
        await dialog(page).getByLabel('Amount', { exact: true }).fill(bad);
        await expect(cash(page)).toBeDisabled();
      }
    });

  testCase('TC-PAY-06', 'closing the payment window keeps part payments',
    'Pay ₹100, close, reopen settlement.', 'Paid ₹100, due ₹194; bill cannot be reopened.',
    async ({ page }) => {
      await smallBill(page);
      await dialog(page).getByLabel('Amount', { exact: true }).fill('100');
      await cash(page).click();
      await expect(dialog(page).getByTestId('settle-paid')).toHaveText('₹100');
      await dialog(page).getByRole('button', { name: 'Close' }).click();
      await page.getByRole('button', { name: 'Reopen bill' }).click();
      await expect(toasts(page).filter({ hasText: 'cannot be reopened' })).toBeVisible();
      await settle(page);
      expect(await amounts(page)).toEqual({ total: 294, paid: 100, due: 194 });
    });

  testCase('TC-PAY-07', 'a reversed payment is left off the receipt',
    'Pay ₹100 cash, reverse it, pay the full bill by UPI, print the receipt.',
    'Receipt shows only the UPI payment.',
    async ({ page }) => {
      await smallBill(page);
      await dialog(page).getByLabel('Amount', { exact: true }).fill('100');
      await cash(page).click();
      await dialog(page).getByRole('button', { name: 'Reverse Cash payment of ₹100' }).click();
      const confirm = page.getByRole('dialog', { name: 'Reverse payment' });
      await confirm.getByRole('button', { name: 'Wrong method' }).click();
      await confirm.getByRole('button', { name: 'Reverse payment' }).click();
      await dialog(page).getByRole('button', { name: 'UPI QR' }).click();
      await received(page).click();
      await dialog(page).getByRole('button', { name: 'Print receipt' }).click();
      await expect.poll(() => lastPrinted(page)).toContain('Paid by UPI294.00');
      expect(await lastPrinted(page)).not.toContain('Paid by Cash');
    });
});

test.describe('Split bills', () => {
  const billedT5 = async (page: Page) => {
    await table(page, 'T5').click();
    await dialog(page).getByRole('button', { name: 'Settle / Split' }).click();
  };

  testCase('TC-SPL-01', 'equal split adds up exactly',
    'Split the ₹756 bill 5 ways.', 'The five shares total ₹756.00.',
    async ({ page }) => {
      await billedT5(page);
      await dialog(page).getByRole('button', { name: 'Equally' }).click();
      for (let i = 0; i < 3; i += 1) await dialog(page).getByRole('button', { name: 'More splits' }).click();
      const shares = await dialog(page).getByRole('listitem').allInnerTexts();
      expect(shares).toHaveLength(5);
      const sum = shares.reduce((a, s) => a + Math.round(Number(s.split(':')[1]!.replace(/[^\d.]/g, '')) * 100), 0);
      expect(sum).toBe(75_600);
    });

  testCase('TC-SPL-02', 'custom split must cover the bill exactly, then each part is paid',
    'Try ₹500 + ₹200, then ₹500 + ₹256; pay both.',
    'The first is refused as unassigned; the second settles in two payments.',
    async ({ page }) => {
      await billedT5(page);
      await dialog(page).getByRole('button', { name: 'Custom' }).click();
      await dialog(page).getByLabel('Split 1 amount').fill('500');
      await dialog(page).getByLabel('Split 2 amount').fill('200');
      await expect(dialog(page).getByRole('alert')).toContainText('unassigned');
      await expect(dialog(page).getByRole('button', { name: 'Confirm split' })).toBeDisabled();
      await dialog(page).getByLabel('Split 2 amount').fill('256');
      await dialog(page).getByRole('button', { name: 'Confirm split' }).click();
      await dialog(page).getByRole('button', { name: 'Record cash ₹500' }).click();
      await dialog(page).getByRole('button', { name: 'Record cash ₹256' }).click();
      await expect(dialog(page)).toContainText('Paid in full');
    });

  testCase('TC-SPL-03', 'the split cannot change after money is taken',
    'Split equally, pay one share.', 'Split type buttons disappear; the paid share is marked paid.',
    async ({ page }) => {
      await billedT5(page);
      await dialog(page).getByRole('button', { name: 'Equally' }).click();
      await dialog(page).getByRole('button', { name: 'Confirm split' }).click();
      await cash(page).click();
      await expect(dialog(page).getByRole('group', { name: 'Split type' })).toHaveCount(0);
      await expect(dialog(page).getByRole('button', { name: 'Split 1 · paid' })).toBeDisabled();
    });

  testCase('TC-SPL-04', 'a split can be abandoned before any payment',
    'Confirm an equal split, then choose No split.', 'The full ₹756 is due as one payment.',
    async ({ page }) => {
      await billedT5(page);
      await dialog(page).getByRole('button', { name: 'Equally' }).click();
      await dialog(page).getByRole('button', { name: 'Confirm split' }).click();
      await dialog(page).getByRole('button', { name: 'No split' }).click();
      await expect(dialog(page).getByRole('button', { name: 'Record cash ₹756' })).toBeVisible();
    });
});
