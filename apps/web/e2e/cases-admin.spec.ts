// Test cases: admin screens, roles, sign-in and the upgrade of earlier saved data.
import type { Page } from '@playwright/test';
import {
  dialog, expect, item, lastPrinted, line, openCounter, openTable, table, test, testCase, toasts, toFloor,
} from './fixtures';

const admin = async (page: Page, section: string) => {
  await page.getByRole('link', { name: 'Admin' }).click();
  await page.getByRole('navigation', { name: 'Admin sections' }).getByRole('link', { name: section }).click();
};
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const field = (page: Page, name: string) => dialog(page).getByLabel(name, { exact: true });
const save = (page: Page) => dialog(page).getByRole('button', { name: 'Save', exact: true }).click();
const records = (page: Page, name: string) => page.getByRole('table', { name });

async function signInAs(page: Page, name: string, pin: string) {
  await button(page, 'Switch user').click();
  await dialog(page).getByRole('button', { name: new RegExp(`^${name}`) }).click();
  await dialog(page).getByLabel('PIN').fill(pin);
  await dialog(page).getByRole('button', { name: 'Sign in' }).click();
  await expect(dialog(page)).toHaveCount(0);
}

async function addDish(page: Page) {
  await admin(page, 'Menu');
  await button(page, 'Add item').click();
  await field(page, 'Item name').fill('Masala Dosa');
  await field(page, 'Item code').fill('601');
  await field(page, 'Price').fill('150');
  await save(page);
  await expect(records(page, 'Menu items')).toContainText('Masala Dosa');
}

test.describe('Admin: restaurant and menu', () => {
  testCase('TC-ADM-01', 'the owner can open every admin section',
    'Open Admin and visit each section.', 'Nine sections, each showing its screen.',
    async ({ page }) => {
      await page.getByRole('link', { name: 'Admin' }).click();
      const links = page.getByRole('navigation', { name: 'Admin sections' }).getByRole('link');
      await expect(links).toHaveCount(13);
      for (let i = 0; i < 13; i += 1) {
        await links.nth(i).click();
        await expect(page.getByRole('main').getByRole('heading').first()).toBeVisible();
      }
    });

  testCase('TC-ADM-02', 'restaurant details appear on new bills',
    'Try a wrong GSTIN, then save a new name. Print a bill.', 'The wrong GSTIN is refused; the bill shows the new name.',
    async ({ page }) => {
      await admin(page, 'Restaurant');
      await page.getByLabel('GSTIN', { exact: true }).fill('WRONG');
      await button(page, 'Save details').click();
      await expect(toasts(page).filter({ hasText: 'GSTIN' })).toBeVisible();
      await page.getByLabel('GSTIN', { exact: true }).fill('29ABCDE1234F1Z5');
      await page.getByLabel('Restaurant name', { exact: true }).fill('Spice Route');
      await button(page, 'Save details').click();
      await expect(page.getByRole('banner')).toContainText('Spice Route');
      await toFloor(page);
      await openTable(page, 'T1');
      await item(page, '101').click();
      await page.keyboard.press('F4');
      await expect.poll(() => lastPrinted(page)).toContain('Spice Route');
    });

  testCase('TC-ADM-03', 'a new dish can be sold and survives a reload',
    'Add Masala Dosa at ₹150, reload, order it.', 'It is on the menu and bills ₹158 with 5% GST.',
    async ({ page }) => {
      await addDish(page);
      await page.reload();
      await toFloor(page);
      await openTable(page, 'T1');
      await item(page, '601').click();
      await expect(page.getByTestId('grand-total')).toHaveText('₹158');
    });

  testCase('TC-ADM-04', 'a price change applies to new orders only',
    'Order Paneer Tikka on T1, raise its price to ₹300, order on T4.', 'T1 keeps ₹280; T4 shows ₹300.',
    async ({ page }) => {
      await openTable(page, 'T1');
      await item(page, '101').click();
      await admin(page, 'Menu');
      await button(page, 'Edit Paneer Tikka').click();
      await field(page, 'Price').fill('300');
      await save(page);
      await toFloor(page);
      await openTable(page, 'T4');
      await item(page, '101').click();
      await expect(line(page, 'Paneer Tikka')).toContainText('₹300');
      await toFloor(page);
      await openTable(page, 'T1');
      await expect(line(page, 'Paneer Tikka')).toContainText('₹280');
    });

  testCase('TC-ADM-05', 'options added to a dish are offered when ordering',
    'Give Paneer Tikka an optional "Extra Paneer" for ₹60, then order it.', 'The option is offered and priced.',
    async ({ page }) => {
      await admin(page, 'Menu');
      await button(page, 'Options for Paneer Tikka').click();
      await button(page, 'Add option').click();
      const form = page.getByRole('dialog', { name: 'New option' });
      await form.getByLabel('Group', { exact: true }).fill('Add-ons');
      await form.getByLabel('Option name').fill('Extra Paneer');
      await form.getByLabel('Price change').fill('60');
      await form.getByRole('button', { name: 'Save' }).click();
      await expect(records(page, 'Options')).toContainText('Extra Paneer');
      await page.keyboard.press('Escape');
      await toFloor(page);
      await openTable(page, 'T1');
      await item(page, '101').click();
      await dialog(page).getByRole('button', { name: /Extra Paneer/ }).click();
      await expect(dialog(page).getByRole('button', { name: 'Add ₹340' })).toBeVisible();
    });

  testCase('TC-ADM-06', 'a dish marked sold out cannot be ordered',
    'Mark Paneer Tikka sold out, then available again.', 'Its tile is disabled, then enabled.',
    async ({ page }) => {
      await admin(page, 'Menu');
      await button(page, 'Mark sold out Paneer Tikka').click();
      await toFloor(page);
      await openTable(page, 'T1');
      await expect(item(page, '101')).toBeDisabled();
      await admin(page, 'Menu');
      await button(page, 'Mark available Paneer Tikka').click();
      await toFloor(page);
      await openTable(page, 'T1');
      await expect(item(page, '101')).toBeEnabled();
    });

  testCase('TC-ADM-07', 'a removed dish leaves the menu but stays on open orders',
    'Remove Butter Chicken while T2 has it.', 'Not on the menu; T2 still lists it.',
    async ({ page }) => {
      await admin(page, 'Menu');
      await button(page, 'Remove Butter Chicken').click();
      await dialog(page).getByRole('button', { name: 'Remove item' }).click();
      await toFloor(page);
      await openTable(page, 'T2');
      await expect(item(page, '201')).toHaveCount(0);
      await expect(line(page, 'Butter Chicken')).toBeVisible();
    });

  testCase('TC-ADM-08', 'a new category appears on the order screen',
    'Add the category "Soups".', 'It is in the category list when ordering.',
    async ({ page }) => {
      await admin(page, 'Menu');
      await button(page, 'Add category').click();
      await field(page, 'Category name').fill('Soups');
      await save(page);
      await openCounter(page);
      await expect(page.getByRole('navigation', { name: 'Menu categories' }).getByRole('button', { name: 'Soups' })).toBeVisible();
    });
});

test.describe('Admin: floor, stock and other records', () => {
  testCase('TC-ADM-09', 'a new table appears on the floor and takes orders',
    'Add table T9 with 6 seats in Main Dining.', 'T9 is on the floor, available; an order can be taken.',
    async ({ page }) => {
      await admin(page, 'Tables and zones');
      await button(page, 'Add table').click();
      await field(page, 'Table number').fill('T9');
      await field(page, 'Seats').fill('6');
      await save(page);
      await toFloor(page);
      await expect(table(page, 'T9')).toHaveAttribute('data-status', 'AVAILABLE');
      await openTable(page, 'T9');
      await item(page, '101').click();
      await expect(line(page, 'Paneer Tikka')).toBeVisible();
    });

  testCase('TC-ADM-10', 'a busy table cannot be removed; a free one can',
    'Try to remove T2, then remove T4.', 'T2 is refused with a reason; T4 leaves the floor.',
    async ({ page }) => {
      await admin(page, 'Tables and zones');
      await button(page, 'Remove table T2').click();
      await dialog(page).getByRole('button', { name: 'Remove table' }).click();
      await expect(toasts(page).filter({ hasText: 'in use' })).toBeVisible();
      await button(page, 'Remove table T4').click();
      await dialog(page).getByRole('button', { name: 'Remove table' }).click();
      await toFloor(page);
      await expect(table(page, 'T4')).toHaveCount(0);
      await expect(page.getByTestId('stat-AVAILABLE')).toContainText(': 8');
    });

  testCase('TC-ADM-11', 'a new zone applies its price multiplier',
    'Add zone "Garden" at 1.2 and table G1 in it. Order Paneer Tikka there.', 'It costs ₹336.',
    async ({ page }) => {
      await admin(page, 'Tables and zones');
      await button(page, 'Add zone').click();
      await field(page, 'Zone name').fill('Garden');
      await field(page, 'Price multiplier').fill('1.2');
      await save(page);
      await button(page, 'Add table').click();
      await field(page, 'Table number').fill('G1');
      await field(page, 'Zone').selectOption({ label: 'Garden' });
      await save(page);
      await toFloor(page);
      await openTable(page, 'G1');
      await item(page, '101').click();
      await expect(line(page, 'Paneer Tikka')).toContainText('₹336');
    });

  testCase('TC-ADM-12', 'a recipe limits sales to the stock held',
    'Add Rice (1 kg) and give Jeera Rice a recipe of 0.4 kg.', 'The order screen shows only 2 left.',
    async ({ page }) => {
      await admin(page, 'Stock and recipes');
      await button(page, 'Add stock item').click();
      await field(page, 'Stock name').fill('Rice');
      await field(page, 'Stock code').fill('RIC');
      await field(page, 'Quantity in stock').fill('1');
      await save(page);
      await page.getByLabel('Recipe for').selectOption({ label: 'Jeera Rice' });
      await button(page, 'Add ingredient').click();
      await field(page, 'Ingredient').selectOption({ label: 'Rice (kg)' });
      await field(page, 'Quantity per portion').fill('0.4');
      await save(page);
      await openCounter(page);
      await expect(item(page, '303')).toContainText('Only 2 left');
    });

  testCase('TC-ADM-13', 'a new coupon can be applied to a bill',
    'Create SAVE50 (₹50 off, minimum ₹200). Apply it to ₹280.', 'Total ₹242.',
    async ({ page }) => {
      await admin(page, 'Coupons');
      await button(page, 'Add coupon').click();
      await field(page, 'Coupon code').fill('save50');
      await field(page, 'Type').selectOption({ label: 'Amount off' });
      await field(page, 'Value').fill('50');
      await field(page, 'Minimum bill').fill('200');
      await save(page);
      await toFloor(page);
      await openTable(page, 'T1');
      await item(page, '101').click();
      await button(page, 'Coupon / Discount').click();
      await dialog(page).getByLabel('Coupon code').fill('SAVE50');
      await dialog(page).getByRole('button', { name: 'Apply coupon' }).click();
      // 280 − 50 = 230; GST 11.50; 241.50 rounds to 242.
      await expect(page.getByTestId('grand-total')).toHaveText('₹242');
    });

  testCase('TC-ADM-14', 'a customer added in admin is found at the till',
    'Add customer "Leela", then type the number on an order.', 'Leela is offered.',
    async ({ page }) => {
      await admin(page, 'Customers');
      await button(page, 'Add customer').click();
      await field(page, 'Name').fill('Leela');
      await field(page, 'Phone').fill('9000012345');
      await save(page);
      await openCounter(page);
      await page.getByLabel('Customer phone').fill('9000012345');
      await expect(button(page, 'Add Leela · 0 pts')).toBeVisible();
    });

  testCase('TC-ADM-15', 'a backup restores earlier data',
    'Download a backup, rename the restaurant, restore the file.', 'The earlier name returns.',
    async ({ page }, info) => {
      await admin(page, 'Backup');
      const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'Download backup').click()]);
      const file = info.outputPath(download.suggestedFilename());
      await download.saveAs(file);
      await admin(page, 'Restaurant');
      await page.getByLabel('Restaurant name', { exact: true }).fill('Changed Name');
      await button(page, 'Save details').click();
      await expect(page.getByRole('banner')).toContainText('Changed Name');
      await admin(page, 'Backup');
      await page.getByLabel('Backup file').setInputFiles(file);
      await dialog(page).getByRole('button', { name: 'Replace and restore' }).click();
      await expect(toasts(page).filter({ hasText: 'Backup restored' })).toBeVisible();
      await expect(page.getByRole('banner')).toContainText('Demo Spice Kitchen');
    });

  testCase('TC-ADM-16', 'a file that is not a backup is refused',
    'Restore a text file.', 'A message; nothing changes.',
    async ({ page }) => {
      await admin(page, 'Backup');
      await page.getByLabel('Backup file').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('hello') });
      await dialog(page).getByRole('button', { name: 'Replace and restore' }).click();
      await expect(toasts(page).filter({ hasText: 'not a HosPOS backup' })).toBeVisible();
      await expect(page.getByRole('banner')).toContainText('Demo Spice Kitchen');
    });

  testCase('TC-ADM-17', 'the admin screens work on a phone',
    'At 360×640 add a menu item.', 'No sideways page scrolling; the item is saved.',
    async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 640 });
      await addDish(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    });
});

test.describe('Roles and sign-in', () => {
  testCase('TC-ROL-01', 'switching user needs the right PIN and removes admin access',
    'Switch to the cashier with a wrong PIN, then the right one. Visit /admin.',
    'Wrong PIN refused; no Admin link; the admin address is refused.',
    async ({ page }) => {
      await button(page, 'Switch user').click();
      await dialog(page).getByRole('button', { name: /^Asha Rao/ }).click();
      await dialog(page).getByLabel('PIN').fill('9999');
      await dialog(page).getByRole('button', { name: 'Sign in' }).click();
      await expect(toasts(page).filter({ hasText: 'Wrong PIN' })).toBeVisible();
      await dialog(page).getByLabel('PIN').fill('1111');
      await dialog(page).getByRole('button', { name: 'Sign in' }).click();
      await expect(dialog(page)).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'Admin' })).toHaveCount(0);
      await expect(button(page, 'Reset demo')).toHaveCount(0);
      await page.goto('/admin/staff');
      await expect(page.getByRole('main')).toContainText('cannot open the admin screens');
    });

  testCase('TC-ROL-02', 'the owner can give a role a new permission',
    'As cashier try to void a sent item. As owner allow it, then void as cashier.',
    'Refused first, allowed after the change.',
    async ({ page }) => {
      const tryVoid = async () => {
        await toFloor(page);
        await openTable(page, 'T2');
        await line(page, 'Butter Chicken').locator('button[aria-expanded]').click();
        await button(page, 'Void item').click();
        await dialog(page).getByRole('button', { name: 'Wrong item' }).click();
        await dialog(page).getByRole('button', { name: 'Void and notify kitchen' }).click();
      };
      await signInAs(page, 'Asha Rao', '1111');
      await tryVoid();
      await expect(toasts(page).filter({ hasText: 'Cashier is not allowed' })).toBeVisible();
      await page.keyboard.press('Escape');
      await signInAs(page, 'Naveen Kumar', '1234');
      await admin(page, 'Roles and permissions');
      await page.getByLabel('Void items already sent to the kitchen').check();
      await signInAs(page, 'Asha Rao', '1111');
      await tryVoid();
      await expect(line(page, 'Butter Chicken')).toContainText('void');
    });

  testCase('TC-ROL-03', 'a new staff member can sign in',
    'Add "Divya" as outlet manager with PIN 5678 and switch to her.',
    'She sees admin without Restaurant, Roles or Backup.',
    async ({ page }) => {
      await admin(page, 'Staff');
      await button(page, 'Add staff').click();
      await field(page, 'Full name').fill('Divya');
      await field(page, 'Role').selectOption({ label: 'Outlet manager' });
      await field(page, 'PIN').fill('12');
      await save(page);
      await expect(toasts(page).filter({ hasText: '4 to 6 digits' })).toBeVisible();
      await field(page, 'PIN').fill('5678');
      await save(page);
      await expect(records(page, 'Staff')).toContainText('Divya');
      await signInAs(page, 'Divya', '5678');
      const nav = page.getByRole('navigation', { name: 'Admin sections' });
      await expect(nav.getByRole('link')).toHaveCount(9);
      await expect(nav.getByRole('link', { name: 'Purchasing' })).toBeVisible();
      for (const hidden of ['Restaurant', 'Roles and permissions', 'Backup', 'Delivery apps']) {
        await expect(nav.getByRole('link', { name: hidden })).toHaveCount(0);
      }
    });

  testCase('TC-ROL-04', 'a deactivated person cannot sign in',
    'Deactivate Vikram, open Switch user.', 'Vikram is not listed.',
    async ({ page }) => {
      await admin(page, 'Staff');
      await button(page, 'Deactivate Vikram Shetty').click();
      await dialog(page).getByRole('button', { name: 'Deactivate', exact: true }).click();
      await button(page, 'Switch user').click();
      await expect(dialog(page).getByRole('button', { name: /^Asha Rao/ })).toBeVisible();
      await expect(dialog(page).getByRole('button', { name: /^Vikram/ })).toHaveCount(0);
    });

  testCase('TC-ROL-05', 'with sign-in required the app starts locked',
    'Turn on the PIN setting, reload, sign in, press Lock.', 'Nothing is shown until a correct PIN.',
    async ({ page }) => {
      await admin(page, 'Restaurant');
      await page.getByLabel('Ask for a PIN when the app opens').check();
      await expect(button(page, 'Lock')).toBeVisible();
      await page.reload();
      await expect(page.getByText('Sign in to continue.')).toBeVisible();
      await expect(page.getByRole('navigation')).toHaveCount(0);
      await page.getByRole('button', { name: /^Asha Rao/ }).click();
      await page.getByLabel('PIN').fill('1111');
      await button(page, 'Sign in').click();
      await expect(page.getByRole('link', { name: 'Tables' })).toBeVisible();
      await button(page, 'Lock').click();
      await expect(page.getByText('Sign in to continue.')).toBeVisible();
    });

  testCase('TC-ROL-06', 'a waiter is offered only waiter work',
    'Switch to the waiter; try to take payment on T5.', 'No layout editing; payment is refused.',
    async ({ page }) => {
      await signInAs(page, 'Vikram Shetty', '2222');
      await expect(button(page, 'Edit layout')).toHaveCount(0);
      await table(page, 'T5').click();
      await dialog(page).getByRole('button', { name: 'Settle / Split' }).click();
      await dialog(page).getByRole('button', { name: /^Record cash/ }).click();
      await expect(toasts(page).filter({ hasText: 'not allowed' })).toBeVisible();
      await expect(dialog(page).getByTestId('settle-paid')).toHaveText('₹0');
    });
});

test.describe('Upgrade', () => {
  testCase('TC-UPG-01', 'data saved by the earlier version opens with its orders',
    'Save data in the old format (no roles, cashier signed in) and reload.',
    'The order is kept, the sample owner is signed in and admin opens.',
    async ({ page }) => {
      await openTable(page, 'T1');
      await item(page, '101').click();
      await expect(page.getByText(/1 saved/)).toBeVisible();
      await page.evaluate(() => new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('hospos');
        open.onerror = reject;
        open.onsuccess = () => {
          const tx = open.result.transaction('state', 'readwrite');
          const store = tx.objectStore('state');
          const read = store.get('hospos-pos');
          read.onsuccess = () => {
            const saved = JSON.parse(read.result as string);
            const data = saved.state.data;
            delete data.rolePermissions;
            delete data.settings;
            const staff = Object.values<{ id: string; role: string; fullName: string }>(data.staff);
            const cashier = staff.find((s) => s.role === 'CASHIER')!;
            data.staff = { [cashier.id]: { id: cashier.id, role: cashier.role, fullName: cashier.fullName } };
            data.currentStaffId = cashier.id;
            saved.version = 1;
            store.put(JSON.stringify(saved), 'hospos-pos');
          };
          tx.oncomplete = () => resolve();
          tx.onerror = reject;
        };
      }));
      await page.reload();
      await expect(line(page, 'Paneer Tikka')).toBeVisible();
      await expect(page.getByRole('link', { name: 'Admin' })).toBeVisible();
      await page.reload();
      await expect(line(page, 'Paneer Tikka')).toBeVisible();
    });
});

test.describe('GST: B2B invoices, rates and returns', () => {
  testCase('TC-GST-01', 'a business customer gets a B2B tax invoice',
    'Add a customer with a GSTIN but no address, then with one. Bill them at the counter.',
    'The GSTIN alone is refused; the bill names the buyer, their address and GSTIN, and the place of supply.',
    async ({ page }) => {
      await admin(page, 'Customers');
      await button(page, 'Add customer').click();
      await field(page, 'Name').fill('Acme Traders');
      await field(page, 'Phone').fill('9000054321');
      await field(page, 'GSTIN (business customers)').fill('27abcde1234f1z5');
      await save(page);
      await expect(toasts(page).filter({ hasText: 'address' })).toBeVisible();
      await field(page, 'Billing address').fill('1 MG Road, Pune');
      await save(page);
      await expect(records(page, 'Customers')).toContainText('GSTIN 27ABCDE1234F1Z5');
      await openCounter(page);
      await item(page, '101').click();
      await page.getByLabel('Customer phone').fill('9000054321');
      await button(page, 'Add Acme Traders · 0 pts').click();
      await page.keyboard.press('F4');
      await expect.poll(() => lastPrinted(page)).toContain('Billed to');
      const bill = await lastPrinted(page);
      for (const text of ['Acme Traders', '1 MG Road, Pune', 'GSTIN: 27ABCDE1234F1Z5', 'State: Maharashtra (27)', 'Place of supplyKarnataka (29)', 'Authorised signatory']) {
        expect(bill).toContain(text);
      }
    });

  testCase('TC-GST-02', 'GST rates are checked and alcohol is billed with state VAT',
    'Save a dish at 12%, then a drink marked state VAT at 20%. Bill it with a Paneer Tikka.',
    'The 12% GST rate is refused; the bill shows CGST and SGST on the food and VAT on the drink.',
    async ({ page }) => {
      await admin(page, 'Menu');
      await button(page, 'Add item').click();
      await field(page, 'Item name').fill('Whisky 60 ml');
      await field(page, 'Item code').fill('701');
      await field(page, 'Price').fill('500');
      await field(page, 'HSN/SAC code').fill('2208');
      await field(page, 'Tax rate (%)').fill('12');
      await save(page);
      await expect(toasts(page).filter({ hasText: '0, 0.25, 3, 5, 18 or 40%' })).toBeVisible();
      await field(page, 'Tax rate (%)').fill('20');
      await field(page, 'State VAT instead of GST (alcohol)').check();
      await save(page);
      await expect(records(page, 'Menu items')).toContainText('Whisky 60 ml');
      await toFloor(page);
      await openTable(page, 'T1');
      await item(page, '101').click();
      await item(page, '701').click();
      await page.keyboard.press('F4');
      await expect.poll(() => lastPrinted(page)).toContain('VAT 20%500.00');
      const bill = await lastPrinted(page);
      expect(bill).toContain('GST 5%280.00');
      expect(bill).toContain('Liquor is outside GST');
      expect(bill).toContain('HSN 2208 | VAT 20%');
    });

  testCase('TC-GST-03', 'the GST returns reports cover bills printed today',
    'Print a bill, open Reports and look at each GST return report; download one.',
    'Rate, HSN and invoice series reports show today\'s bill; the download is a CSV file.',
    async ({ page }) => {
      await openTable(page, 'T1');
      await item(page, '101').click();
      await page.keyboard.press('F4');
      await expect.poll(() => lastPrinted(page)).toContain('TAX INVOICE');
      await admin(page, 'Reports');
      const show = async (title: string) => {
        await page.getByLabel('Report', { exact: true }).selectOption({ label: title });
        return records(page, title);
      };
      await expect(await show('Sales by tax rate')).toContainText('B2C');
      await expect(await show('HSN summary')).toContainText('996331');
      await expect(await show('Invoice series')).toContainText('T1/');
      await expect(await show('B2B invoices')).toBeVisible();
      await show('Sales by tax rate');
      await page.getByRole('button', { name: 'Print', exact: true }).click();
      await expect.poll(() => lastPrinted(page)).toContain('Sales by tax rate');
      expect(await lastPrinted(page)).toContain('GSTIN: 29ABCDE1234F1Z5');
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: 'Download CSV' }).click(),
      ]);
      expect(download.suggestedFilename()).toMatch(/^gst-rates-\d{8}-\d{8}\.csv$/);
    });
});
