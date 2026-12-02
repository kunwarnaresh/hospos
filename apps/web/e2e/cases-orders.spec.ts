// Test cases: menu, cart, kitchen tickets, discounts, customers.
// Money values are worked out by hand from the sample menu, not read from the app.
import {
  dialog, expandLine, expect, item, lastPrinted, line, openCounter, openTable, settle, table, test,
  testCase, toasts, toFloor,
} from './fixtures';

test.describe('Ordering', () => {
  testCase('TC-ORD-01', 'adding the same item twice stacks it',
    'Open T1. Tap Paneer Tikka twice.', 'One line, quantity 2, line total ₹560.',
    async ({ page }) => {
      await openTable(page, 'T1');
      await item(page, '101').click();
      await item(page, '101').click();
      await expect(line(page, 'Paneer Tikka')).toHaveCount(1);
      await expect(line(page, 'Paneer Tikka').locator('output')).toHaveText('2');
      await expect(line(page, 'Paneer Tikka')).toContainText('₹560');
    });

  testCase('TC-ORD-02', 'portion and add-on choices change the price',
    'Open T1. Tap Butter Chicken, choose Half and Extra Gravy, add.',
    'Button and cart show ₹300 (380 − 140 + 60).',
    async ({ page }) => {
      await openTable(page, 'T1');
      await item(page, '201').click();
      await dialog(page).getByRole('button', { name: /Half/ }).click();
      await dialog(page).getByRole('button', { name: /Extra Gravy/ }).click();
      await dialog(page).getByRole('button', { name: 'Add ₹300' }).click();
      await expect(line(page, 'Butter Chicken')).toContainText('Half, Extra Gravy');
      await expect(line(page, 'Butter Chicken')).toContainText('₹300');
    });

  testCase('TC-ORD-03', 'quantity can be chosen with the options',
    'Tap Chicken Biryani, choose Family and Boiled Egg, quantity 2.', 'Adds 2 at ₹685 = ₹1,370.',
    async ({ page }) => {
      await openTable(page, 'T1');
      await item(page, '304').click();
      await dialog(page).getByRole('button', { name: /Family/ }).click();
      await dialog(page).getByRole('button', { name: /Boiled Egg/ }).click();
      await dialog(page).getByRole('button', { name: 'Increase quantity' }).click();
      await dialog(page).getByRole('button', { name: 'Add ₹1,370' }).click();
      await expect(line(page, 'Chicken Biryani')).toContainText('₹1,370');
    });

  testCase('TC-ORD-04', 'stock cannot be oversold',
    'Prawns have stock for 3. Add 3, then try a fourth from the cart.', 'The fourth is refused with a message.',
    async ({ page }) => {
      await openTable(page, 'T1');
      await expect(item(page, '104')).toContainText('Only 3 left');
      for (let i = 0; i < 3; i += 1) await item(page, '104').click();
      await line(page, 'Tandoori Prawns').getByRole('button', { name: 'Increase Tandoori Prawns' }).click();
      await expect(toasts(page)).toContainText('Not enough Prawns in stock.');
      await expect(line(page, 'Tandoori Prawns').locator('output')).toHaveText('3');
    });

  testCase('TC-ORD-05', 'a sold-out item cannot be tapped or scanned',
    'Open T1. Check Kulfi, then type its code 502 and press Enter.',
    'Tile is disabled and labelled Out of stock; scanning shows a message and adds nothing.',
    async ({ page }) => {
      await openTable(page, 'T1');
      await expect(item(page, '502')).toBeDisabled();
      await expect(item(page, '502')).toContainText('Out of stock');
      await page.getByLabel('Search menu').fill('502');
      await page.keyboard.press('Enter');
      await expect(toasts(page)).toBeVisible();
      await expect(line(page, 'Kulfi')).toHaveCount(0);
    });

  testCase('TC-ORD-06', 'search finds by name or code and explains misses',
    'Search "paneer" + Enter; "zzz" + Enter; "301" + Enter; press Escape.',
    'Several-match and no-match messages; exact code adds Garlic Naan; Escape clears.',
    async ({ page }) => {
      await openTable(page, 'T1');
      const search = page.getByLabel('Search menu');
      await search.fill('paneer');
      await search.press('Enter');
      await expect(toasts(page).filter({ hasText: 'Several items match' })).toBeVisible();
      await search.fill('zzz');
      await search.press('Enter');
      await expect(toasts(page).filter({ hasText: 'No item matches' })).toBeVisible();
      await search.fill('301');
      await search.press('Enter');
      await expect(line(page, 'Garlic Naan')).toBeVisible();
      await expect(search).toHaveValue('');
      await search.fill('dal');
      await search.press('Escape');
      await expect(search).toHaveValue('');
    });

  testCase('TC-ORD-07', 'diet filters and categories narrow the menu',
    'Tap Veg Only, then Non-Veg, then the Beverages category.',
    'Only matching items show; the two diet filters replace each other.',
    async ({ page }) => {
      await openTable(page, 'T1');
      await page.getByRole('button', { name: 'Veg Only', exact: true }).click();
      await expect(item(page, '101')).toBeVisible();
      await expect(item(page, '102')).toHaveCount(0);
      await page.getByRole('button', { name: 'Non-Veg', exact: true }).click();
      await expect(item(page, '102')).toBeVisible();
      await expect(item(page, '101')).toHaveCount(0);
      await page.getByRole('button', { name: 'Non-Veg', exact: true }).click();
      await page.getByRole('button', { name: 'Beverages' }).click();
      await expect(item(page, '401')).toBeVisible();
      await expect(item(page, '101')).toHaveCount(0);
    });

  testCase('TC-ORD-08', 'guest count stays within limits',
    'Open T1, add two guests, remove them.', 'Shows 3 pax then 1 pax; cannot go below 1.',
    async ({ page }) => {
      await openTable(page, 'T1');
      const guests = page.getByRole('group', { name: 'Guests' });
      await guests.getByRole('button', { name: 'More guests' }).click();
      await guests.getByRole('button', { name: 'More guests' }).click();
      await expect(guests).toContainText('3 pax');
      await guests.getByRole('button', { name: 'Fewer guests' }).click();
      await guests.getByRole('button', { name: 'Fewer guests' }).click();
      await expect(guests.getByRole('button', { name: 'Fewer guests' })).toBeDisabled();
    });
});

test.describe('Kitchen tickets', () => {
  testCase('TC-KOT-01', 'one ticket per kitchen station, then an add-on ticket',
    'Add Paneer Tikka and Sweet Lassi, send. Add Garlic Naan, send.',
    'Two NEW tickets (tandoor, bar), then one ADDON ticket.',
    async ({ page }) => {
      await openTable(page, 'T1');
      await item(page, '101').click();
      await item(page, '401').click();
      await dialog(page).getByRole('button', { name: /^Add ₹110/ }).click();
      await page.keyboard.press('F2');
      await expect(toasts(page)).toContainText('Sent 2 ticket(s)');
      await expect.poll(() => lastPrinted(page)).toMatch(/KOT NEW[\s\S]*KOT NEW/);
      await item(page, '301').click();
      await page.keyboard.press('F2');
      await expect.poll(() => lastPrinted(page)).toContain('KOT ADD-ON');
    });

  testCase('TC-KOT-02', 'cooking notes reach the kitchen',
    'Add Paneer Tikka, pick "Jain" and type "No garlic", send.', 'Ticket shows both notes.',
    async ({ page }) => {
      await openTable(page, 'T1');
      await item(page, '101').click();
      await expandLine(page, 'Paneer Tikka');
      await page.getByRole('button', { name: 'Jain', exact: true }).click();
      await page.getByLabel('Custom cooking note').fill('No garlic');
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      await page.keyboard.press('F2');
      await expect.poll(() => lastPrinted(page)).toContain('Jain, No garlic');
    });

  testCase('TC-KOT-03', 'a sent item can only be voided, with a cancel ticket',
    'Send Paneer Tikka, open the line, void it with a reason.',
    'No quantity buttons after sending; a CANCEL ticket prints; the total returns to ₹0.',
    async ({ page }) => {
      await openTable(page, 'T1');
      await item(page, '101').click();
      await page.keyboard.press('F2');
      await expect(line(page, 'Paneer Tikka').getByRole('button', { name: /^Increase/ })).toHaveCount(0);
      await expandLine(page, 'Paneer Tikka');
      await page.getByRole('button', { name: 'Void item' }).click();
      await expect(dialog(page).getByRole('button', { name: 'Void and notify kitchen' })).toBeDisabled();
      await dialog(page).getByLabel('Reason').fill('Spilled');
      await dialog(page).getByRole('button', { name: 'Void and notify kitchen' }).click();
      await expect.poll(() => lastPrinted(page)).toContain('*** CANCEL ***');
      expect(await lastPrinted(page)).toContain('VOID: Spilled');
      await expect(page.getByTestId('grand-total')).toHaveText('₹0');
    });

  testCase('TC-KOT-04', 'turning auto-print off stops kitchen printing',
    'Turn auto-print off, add an item, send.', 'Ticket is sent but nothing prints.',
    async ({ page }) => {
      await page.getByRole('button', { name: 'Auto-print kitchen tickets' }).click();
      await openTable(page, 'T1');
      await item(page, '101').click();
      await page.keyboard.press('F2');
      await expect(line(page, 'Paneer Tikka')).toContainText('sent');
      await page.waitForTimeout(300);
      expect(await page.evaluate(() => window.printed)).toEqual([]);
    });

  testCase('TC-KOT-05', 'shortcuts are harmless on an empty order',
    'Open T1 and press F2, F4, F8 without adding anything.', 'Nothing happens; T1 stays free.',
    async ({ page }) => {
      await openTable(page, 'T1');
      for (const key of ['F2', 'F4', 'F8']) await page.keyboard.press(key);
      await expect(dialog(page)).toHaveCount(0);
      await toFloor(page);
      await expect(table(page, 'T1')).toHaveAttribute('data-status', 'AVAILABLE');
    });
});

test.describe('Discounts and coupons', () => {
  const openBillDiscount = (page: import('@playwright/test').Page) =>
    page.getByRole('button', { name: 'Coupon / Discount' }).click();

  testCase('TC-DSC-01', 'impossible discounts are refused',
    'Try an item discount of 101% and a flat ₹999 on a ₹280 line.', 'Both are refused with a message.',
    async ({ page }) => {
      await openTable(page, 'T1');
      await item(page, '101').click();
      await expandLine(page, 'Paneer Tikka');
      await page.getByRole('button', { name: 'Item discount' }).click();
      await dialog(page).getByLabel('Discount value').fill('101');
      await dialog(page).getByRole('button', { name: 'Apply', exact: true }).click();
      await expect(toasts(page).filter({ hasText: 'cannot exceed 100%' })).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Amount', exact: true }).click();
      await dialog(page).getByLabel('Discount value').fill('999');
      await dialog(page).getByRole('button', { name: 'Apply', exact: true }).click();
      await expect(toasts(page).filter({ hasText: 'larger than the line total' })).toBeVisible();
    });

  testCase('TC-DSC-02', 'a flat item discount cannot make the item free after the quantity drops',
    'Add 2 Paneer Tikka (₹560). Give ₹500 off the line. Reduce to 1. Print the bill.',
    'The bill is refused until the discount fits the line; it is never billed at ₹0.',
    async ({ page }) => {
      await openTable(page, 'T1');
      await item(page, '101').click();
      await item(page, '101').click();
      await expandLine(page, 'Paneer Tikka');
      await page.getByRole('button', { name: 'Item discount' }).click();
      await dialog(page).getByRole('button', { name: 'Amount', exact: true }).click();
      await dialog(page).getByLabel('Discount value').fill('500');
      await dialog(page).getByRole('button', { name: 'Apply', exact: true }).click();
      await line(page, 'Paneer Tikka').getByRole('button', { name: 'Decrease Paneer Tikka' }).click();
      await page.keyboard.press('F4');
      await expect(toasts(page).filter({ hasText: 'discount' })).toBeVisible();
      await expect(page.getByText('Bill printed. Editing is locked.')).toHaveCount(0);
    });

  testCase('TC-DSC-03', 'editing a bill discount keeps its reason',
    'Apply 10% with reason "Regular guest". Open the discount again.',
    'Value and reason are both filled in, ready to change.',
    async ({ page }) => {
      await openTable(page, 'T1');
      await item(page, '101').click();
      await openBillDiscount(page);
      await dialog(page).getByRole('button', { name: '10%' }).click();
      await dialog(page).getByLabel('Discount reason').fill('Regular guest');
      await dialog(page).getByRole('button', { name: 'Apply', exact: true }).click();
      await page.getByRole('button', { name: 'Regular guest' }).click();
      await expect(dialog(page).getByLabel('Discount value')).toHaveValue('10');
      await expect(dialog(page).getByLabel('Discount reason')).toHaveValue('Regular guest');
    });

  testCase('TC-DSC-04', 'coupons check the code and the minimum bill',
    'On a ₹280 order try "nope", then FLAT100, then welcome10.',
    'Invalid and below-minimum refused; WELCOME10 gives 10% (total ₹265).',
    async ({ page }) => {
      await openTable(page, 'T1');
      await item(page, '101').click();
      await openBillDiscount(page);
      await dialog(page).getByLabel('Coupon code').fill('nope');
      await dialog(page).getByRole('button', { name: 'Apply coupon' }).click();
      await expect(toasts(page).filter({ hasText: 'not valid' })).toBeVisible();
      await dialog(page).getByLabel('Coupon code').fill('FLAT100');
      await dialog(page).getByRole('button', { name: 'Apply coupon' }).click();
      await expect(toasts(page).filter({ hasText: 'at least 800' })).toBeVisible();
      await dialog(page).getByLabel('Coupon code').fill('welcome10');
      await dialog(page).getByRole('button', { name: 'Apply coupon' }).click();
      // 280 − 28 = 252; GST 12.60; 264.60 rounds to 265.
      await expect(page.getByTestId('grand-total')).toHaveText('₹265');
    });

  testCase('TC-DSC-05', 'a discount can be removed',
    'Apply 20% bill discount, then Remove.', 'Total goes back from ₹235 to ₹294.',
    async ({ page }) => {
      await openTable(page, 'T1');
      await item(page, '101').click();
      await openBillDiscount(page);
      await dialog(page).getByRole('button', { name: '20%' }).click();
      await dialog(page).getByLabel('Discount reason').fill('Staff');
      await dialog(page).getByRole('button', { name: 'Apply', exact: true }).click();
      // 224 + 11.20 = 235.20
      await expect(page.getByTestId('grand-total')).toHaveText('₹235');
      await page.getByRole('button', { name: 'Staff' }).click();
      await dialog(page).getByRole('button', { name: 'Remove' }).click();
      await expect(page.getByTestId('grand-total')).toHaveText('₹294');
    });
});

test.describe('Counter orders', () => {
  testCase('TC-CTR-01', 'a counter order moves to a table when the guest decides to eat in',
    'At the counter add Paneer Tikka, tap Dine-In, then tap table T4.',
    'The same order opens on T4 with the item; no packaging charge; total ₹294; counter is empty.',
    async ({ page }) => {
      await openCounter(page);
      await item(page, '101').click();
      await page.getByRole('button', { name: 'Dine-In' }).click();
      await table(page, 'T4').click();
      await expect(page.getByTestId('table-badge')).toContainText('T4');
      await expect(line(page, 'Paneer Tikka')).toBeVisible();
      await expect(page.getByTestId('total-Packaging')).toHaveCount(0);
      await expect(page.getByTestId('grand-total')).toHaveText('₹294');
      await openCounter(page);
      await expect(page.getByText('Tap an item to start the order.')).toBeVisible();
    });

  testCase('TC-CTR-02', 'moving a counter order to the rooftop applies the rooftop price',
    'Add Paneer Tikka at the counter, tap Dine-In, tap table R4.', 'Item costs ₹308; total ₹323.',
    async ({ page }) => {
      await openCounter(page);
      await item(page, '101').click();
      await page.getByRole('button', { name: 'Dine-In' }).click();
      await table(page, 'R4').click();
      await expect(line(page, 'Paneer Tikka')).toContainText('₹308');
      await expect(page.getByTestId('grand-total')).toHaveText('₹323');
    });

  testCase('TC-CTR-03', 'choosing a busy table keeps the counter order waiting',
    'Add an item at the counter, tap Dine-In, tap busy table T2, then Cancel.',
    'A message explains T2 is not free; the counter order is still there.',
    async ({ page }) => {
      await openCounter(page);
      await item(page, '101').click();
      await page.getByRole('button', { name: 'Dine-In' }).click();
      await table(page, 'T2').click();
      await expect(toasts(page).filter({ hasText: 'not free' })).toBeVisible();
      await page.getByRole('status').filter({ hasText: /Tap a/ }).getByRole('button', { name: 'Cancel' }).click();
      await openCounter(page);
      await expect(line(page, 'Paneer Tikka')).toBeVisible();
    });

  testCase('TC-CTR-04', 'packaging is charged on takeaway only',
    'Add Paneer Tikka at the counter.', 'Packaging ₹10; total ₹305 (rounded up from ₹304.50).',
    async ({ page }) => {
      await openCounter(page);
      await item(page, '101').click();
      await expect(page.getByTestId('total-Packaging')).toContainText('₹10');
      await expect(page.getByTestId('total-Round off')).toContainText('₹0.50');
      await expect(page.getByTestId('grand-total')).toHaveText('₹305');
    });
});

test.describe('Customers', () => {
  testCase('TC-CUS-01', 'a new customer is saved, removed and found again',
    'Type a new number, save "Ravi", remove, type the number again.', 'Ravi is offered for the order.',
    async ({ page }) => {
      await openTable(page, 'T1');
      await page.getByLabel('Customer phone').fill('9811100000');
      await page.getByLabel('New customer name').fill('Ravi');
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.getByTestId('customer-card')).toContainText('Ravi · 0 pts');
      await page.getByRole('button', { name: 'Remove customer' }).click();
      await page.getByLabel('Customer phone').fill('98111 00000');
      await expect(page.getByRole('button', { name: /Add Ravi/ })).toBeVisible();
    });

  testCase('TC-CUS-02', 'a paid bill adds a visit and loyalty points',
    'Attach Meera (142 pts, 11 visits) to a ₹294 order and pay. Look her up again.',
    '144 points and 12 visits.',
    async ({ page }) => {
      await openTable(page, 'T1');
      await item(page, '101').click();
      await page.getByLabel('Customer phone').fill('9876543210');
      await page.getByRole('button', { name: /Add Meera Iyer/ }).click();
      await settle(page);
      await dialog(page).getByRole('button', { name: 'Record cash ₹294' }).click();
      await dialog(page).getByRole('button', { name: 'Done' }).click();
      await openCounter(page);
      await page.getByLabel('Customer phone').fill('9876543210');
      await page.getByRole('button', { name: /Add Meera Iyer/ }).click();
      await expect(page.getByTestId('customer-card')).toContainText('144 pts');
      await expect(page.getByTestId('customer-card')).toContainText('12 visits');
    });
});
