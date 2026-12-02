// Test cases for business accounts: website, sign-up, terminals and staff.
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test as base, type Browser, type Page } from '@playwright/test';

const PASSWORD = 'correct horse battery';

// Fails on page errors and server faults. Refused requests (401, 403) are part of
// several cases, so the browser's "Failed to load resource" lines are ignored.
function watch(page: Page, problems: string[]) {
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) problems.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 500) problems.push(`${r.status()} ${r.url()}`); });
}

const test = base.extend<{ problems: string[] }>({
  problems: async ({}, use) => {
    const problems: string[] = [];
    await use(problems);
    expect(problems).toEqual([]);
  },
  page: async ({ page, problems }, use) => {
    watch(page, problems);
    await page.addInitScript(() => { window.print = () => {}; });
    await use(page);
  },
});

function testCase(id: string, title: string, steps: string, expected: string, body: Parameters<typeof test>[2]) {
  test(`${id} ${title}`, { annotation: [{ type: 'steps', description: steps }, { type: 'expected', description: expected }] }, body);
}

interface Business { name: string; id: string; email: string }

let made = 0;
async function signUp(page: Page): Promise<Business> {
  made += 1;
  const name = `Test Cafe ${process.pid}-${Date.now()}-${made}`;
  const email = 'owner@example.test';
  await page.goto('/signup');
  const fill = (label: string, value: string) => page.getByLabel(label, { exact: true }).fill(value);
  await fill('Your name', 'Meena Owner');
  await fill('Email', email);
  await fill('Password', PASSWORD);
  await fill('Till PIN', '4826');
  await fill('Restaurant name', name);
  await fill('Phone', '9876500000');
  await fill('Address', '1 Test Road');
  await fill('City', 'Pune');
  await fill('State', 'Maharashtra');
  await fill('PIN code', '411001');
  await fill('GSTIN (optional)', '27ABCDE1234F1Z5');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Your account is ready' })).toBeVisible();
  const welcome = await page.getByRole('status').filter({ hasText: 'Business ID' }).locator('b').innerText();
  return { name, email, id: welcome.split(': ')[1]!.trim() };
}

async function logIn(page: Page, business: Business, password = PASSWORD) {
  await page.goto('/login');
  await page.getByLabel('Business ID').fill(business.id);
  await page.getByLabel('Email').fill(business.email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
}

async function secondTerminal(browser: Browser, business: Business, problems: string[]) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await context.newPage();
  watch(page, problems);
  await page.addInitScript(() => { window.print = () => {}; });
  await logIn(page, business);
  await expect(page.getByTestId('table-T1')).toBeVisible();
  return page;
}

const saved = (page: Page) => expect(page.getByRole('banner')).toContainText('All saved');
const dialog = (page: Page) => page.getByRole('dialog');

async function openBilling(page: Page) {
  await page.getByRole('link', { name: 'Open billing' }).first().click();
  await expect(page.getByTestId('table-T1')).toBeVisible();
}

async function order(page: Page, table: string, code = '101') {
  await page.getByTestId(`table-${table}`).click();
  await dialog(page).getByRole('button', { name: /New order|Open order/ }).click();
  await page.getByTestId(`item-${code}`).click();
}
/** The link in the newest email of one kind about one business (see api/scripts/e2e-server.ts). */
async function emailedLink(business: Business, kind: 'verify-email' | 'reset-password') {
  let link = '';
  await expect.poll(() => {
    const mail = readFileSync(path.join(tmpdir(), 'hospos-e2e-mail.jsonl'), 'utf8').split('\n').filter(Boolean)
      .map((line) => (JSON.parse(line) as { text: string }).text)
      .filter((text) => text.includes(`${business.id}.`) && text.includes(`/${kind}#`)).at(-1);
    return (link = mail?.match(/http\S+/)?.[0] ?? '');
  }).not.toBe('');
  return link;
}

const toFloor = (page: Page) => page.getByRole('link', { name: 'Tables', exact: true }).click();

async function switchTo(page: Page, name: string, pin: string) {
  await page.getByRole('button', { name: 'Switch user' }).click();
  await dialog(page).getByRole('button', { name: new RegExp(`^${name}`) }).click();
  await dialog(page).getByLabel('PIN').fill(pin);
  await dialog(page).getByRole('button', { name: 'Sign in' }).click();
}

testCase('TC-SAS-01', 'the home page explains the product and leads to sign-up',
  'Open the home page on a desktop and a phone.', 'Features, pricing, log in, create account and demo are offered; no sideways scrolling.',
  async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Restaurant billing');
    await expect(page.getByRole('heading', { name: 'Pricing' })).toBeVisible();
    for (const name of ['Log in', 'Create account', 'Try the demo']) await expect(page.getByRole('link', { name })).toBeVisible();
    await page.setViewportSize({ width: 360, height: 640 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await page.getByRole('link', { name: 'Start your free 14-day trial' }).click();
    await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  });

testCase('TC-SAS-02', 'signing up creates a restaurant ready for billing',
  'Try a short password, then sign up properly and open billing.',
  'The short password is refused; account page shows Business ID and 14-day trial; the floor is empty and saved.',
  async ({ page }) => {
    await page.goto('/signup');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    const business = await signUp(page);
    await expect(page.getByRole('region', { name: 'Plan' })).toContainText(/Trial ends.*14 days left/);
    await expect(page.getByRole('region', { name: 'Business' })).toContainText(business.id);
    await openBilling(page);
    await expect(page.getByRole('banner')).toContainText(business.name);
    await expect(page.getByTestId('stat-OCCUPIED')).toContainText(': 0');
    await expect(page.getByRole('button', { name: 'Reset demo' })).toHaveCount(0);
    await saved(page);
  });

testCase('TC-SAS-03', 'an order appears on a second terminal',
  'Take an order on one terminal; log in on another.', 'The second sees the table occupied with the item.',
  async ({ page, browser, problems }) => {
    const business = await signUp(page);
    await openBilling(page);
    await order(page, 'T1');
    await saved(page);
    const other = await secondTerminal(browser, business, problems);
    await expect(other.getByTestId('table-T1')).toHaveAttribute('data-status', 'OCCUPIED');
    // And later changes arrive without reloading.
    await page.getByTestId('item-301').click();
    await other.getByTestId('table-T1').click();
    await expect(dialog(other)).toContainText('Garlic Naan', { timeout: 15_000 });
    await other.context().close();
  });

testCase('TC-SAS-04', 'billing continues offline and catches up',
  'Disconnect, take an order, reconnect, check a second terminal.',
  'Shows changes waiting; after reconnecting they are saved and visible elsewhere.',
  async ({ page, context, browser, problems }) => {
    const business = await signUp(page);
    await openBilling(page);
    await saved(page);
    await context.setOffline(true);
    await order(page, 'T2');
    await page.keyboard.press('F2');
    await expect(page.getByRole('banner')).toContainText(/Offline · [1-9]\d* waiting/);
    await context.setOffline(false);
    await saved(page);
    const other = await secondTerminal(browser, business, problems);
    await expect(other.getByTestId('table-T2')).toHaveAttribute('data-status', 'KOT_RUNNING');
    await other.context().close();
  });

testCase('TC-SAS-05', 'work survives a reload and each terminal numbers its own bills',
  'Print a bill on each of two terminals, then reload.', 'Invoice series T1 and T2; both bills remain.',
  async ({ page, browser, problems }) => {
    const business = await signUp(page);
    await openBilling(page);
    const other = await secondTerminal(browser, business, problems);
    for (const [terminal, table] of [[page, 'T1'], [other, 'T2']] as const) {
      await order(terminal, table);
      await terminal.keyboard.press('F4');
      await saved(terminal);
    }
    await page.reload();
    await expect(page.getByTestId('table-badge')).toContainText('T1');
    await expect(page.getByRole('complementary', { name: 'Cart' })).toContainText(/T1\/\d{4}\/000001/);
    await expect(other.getByRole('complementary', { name: 'Cart' })).toContainText(/T2\/\d{4}\/000001/);
    await toFloor(page);
    await expect(page.getByTestId('table-T2')).toHaveAttribute('data-status', 'BILL_PRINTED', { timeout: 15_000 });
    await other.context().close();
  });

testCase('TC-SAS-06', 'a wrong password is refused', 'Log in with a wrong password.', 'One general message; nothing opens.',
  async ({ page, browser, problems }) => {
    const business = await signUp(page);
    const context = await browser.newContext();
    const other = await context.newPage();
    watch(other, problems);
    await logIn(other, business, 'not the password');
    await expect(other.getByRole('alert')).toContainText('business ID, email or password is wrong');
    await expect(other).toHaveURL(/\/login$/);
    await context.close();
  });

testCase('TC-SAS-07', 'signing out removes the restaurant from the browser',
  'Take an order, sign out, then open the POS address.', 'The home page returns; the POS shows only the demo.',
  async ({ page }) => {
    await signUp(page);
    await openBilling(page);
    await order(page, 'T1');
    await saved(page);
    await page.goto('/account');
    await page.getByRole('button', { name: 'Sign out of this browser' }).click();
    await expect(page.getByRole('link', { name: 'Try the demo' })).toBeVisible();
    const kept = await page.evaluate(() => new Promise<string[]>((resolve) => {
      const open = indexedDB.open('hospos');
      open.onsuccess = () => {
        const keys = open.result.transaction('state').objectStore('state').getAllKeys();
        keys.onsuccess = () => resolve(keys.result.map(String));
      };
    }));
    expect(kept.filter((k) => k.startsWith('hospos-account:'))).toEqual([]);
    await page.goto('/pos/tables');
    await expect(page.getByRole('banner')).toContainText('Demo Spice Kitchen');
    await page.goto('/account');
    await expect(page).toHaveURL(/\/login$/);
  });

testCase('TC-SAS-08', 'staff switching and roles are checked by the server',
  'Add a cashier in Admin; switch with a wrong then right PIN; try to open Admin.',
  'Wrong PIN refused; the cashier has no admin screens; the owner can switch back.',
  async ({ page }) => {
    await signUp(page);
    await openBilling(page);
    await page.getByRole('link', { name: 'Admin' }).click();
    await page.getByRole('navigation', { name: 'Admin sections' }).getByRole('link', { name: 'Staff' }).click();
    await page.getByRole('button', { name: 'Add staff' }).click();
    await dialog(page).getByLabel('Full name').fill('Kiran');
    await dialog(page).getByLabel('PIN', { exact: true }).fill('1357');
    await dialog(page).getByRole('button', { name: 'Save' }).click();
    await saved(page);
    await switchTo(page, 'Kiran', '0000');
    await expect(page.locator('[aria-live="polite"] > button').filter({ hasText: 'Wrong PIN' })).toBeVisible();
    await dialog(page).getByLabel('PIN').fill('1357');
    await dialog(page).getByRole('button', { name: 'Sign in' }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Admin' })).toHaveCount(0);
    await toFloor(page);
    await order(page, 'T1');
    await saved(page);
    await switchTo(page, 'Meena Owner', '4826');
    await expect(page.getByRole('link', { name: 'Admin' })).toBeVisible();
  });

testCase('TC-SAS-09', 'a PIN-protected terminal starts locked',
  'Require a PIN, reload, unlock.', 'Locked after reload; opens with the owner PIN and keeps working.',
  async ({ page }) => {
    await signUp(page);
    await openBilling(page);
    await page.getByRole('link', { name: 'Admin' }).click();
    await page.getByRole('navigation', { name: 'Admin sections' }).getByRole('link', { name: 'Restaurant' }).click();
    await page.getByLabel('Ask for a PIN when the app opens').check();
    await saved(page);
    await page.reload();
    await expect(page.getByText('Sign in to continue.')).toBeVisible();
    await page.getByRole('button', { name: /^Meena Owner/ }).click();
    await page.getByLabel('PIN').fill('4826');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('link', { name: 'Tables', exact: true })).toBeVisible();
    await toFloor(page);
    await order(page, 'T3');
    await saved(page);
  });

testCase('TC-SAS-10', 'menu changes reach other terminals',
  'Mark a dish sold out on one terminal.', 'It is disabled on the other.',
  async ({ page, browser, problems }) => {
    const business = await signUp(page);
    await openBilling(page);
    const other = await secondTerminal(browser, business, problems);
    await order(other, 'T4', '102');
    await page.getByRole('link', { name: 'Admin' }).click();
    await page.getByRole('navigation', { name: 'Admin sections' }).getByRole('link', { name: 'Menu' }).click();
    await page.getByRole('button', { name: 'Mark sold out Paneer Tikka' }).click();
    await saved(page);
    await expect(other.getByTestId('item-101')).toBeDisabled({ timeout: 15_000 });
    await other.context().close();
  });

testCase('TC-SAS-11', 'a signed-out terminal keeps its unsent work until you log in again',
  'Change the password on another terminal, take an order on the first, log in again.',
  'The first says it is signed out and keeps the change; after login it is saved.',
  async ({ page, browser, problems }) => {
    const business = await signUp(page);
    await openBilling(page);
    await saved(page);
    const other = await secondTerminal(browser, business, problems);
    await other.goto('/account');
    await other.getByLabel('Current password').fill(PASSWORD);
    await other.getByLabel('New password').fill('a different long password');
    await other.getByRole('button', { name: 'Change password' }).click();
    await expect(other.locator('[aria-live="polite"] > button')).toContainText('Password changed');
    await order(page, 'T1');
    await expect(page.getByRole('banner')).toContainText(/Signed out · [1-9]/);
    await logIn(page, business, 'a different long password');
    await expect(page.getByTestId('table-T1')).toHaveAttribute('data-status', 'OCCUPIED');
    await saved(page);
    await expect(other.getByRole('button', { name: 'Sign out of this browser' })).toBeVisible();
    await other.goto('/pos/tables');
    await expect(other.getByTestId('table-T1')).toHaveAttribute('data-status', 'OCCUPIED', { timeout: 15_000 });
    await other.context().close();
  });

testCase('TC-SAS-13', 'sign-up and login work through the web server\'s API proxy',
  'Use the address of the web server (as in development) to sign up, take an order and log in again.',
  'The server accepts the requests and saves the order.',
  async ({ browser, problems }) => {
    const context = await browser.newContext({ baseURL: 'http://127.0.0.1:4320' });
    const page = await context.newPage();
    watch(page, problems);
    const business = await signUp(page);
    await openBilling(page);
    await order(page, 'T1');
    await saved(page);
    await page.goto('/account');
    await page.getByRole('button', { name: 'Sign out of this browser' }).click();
    await expect(page.getByRole('link', { name: 'Try the demo' })).toBeVisible();
    await logIn(page, business);
    await expect(page.getByTestId('table-T1')).toHaveAttribute('data-status', 'OCCUPIED');
    await context.close();
  });

testCase('TC-SAS-12', 'the demo and the account never share data',
  'Take a demo order, then sign up.', 'The new account has no orders; the demo is unchanged afterwards.',
  async ({ page }) => {
    await page.goto('/pos/tables');
    await order(page, 'T1');
    await signUp(page);
    await openBilling(page);
    await expect(page.getByTestId('table-T1')).toHaveAttribute('data-status', 'AVAILABLE');
    await page.goto('/account');
    await page.getByRole('button', { name: 'Sign out of this browser' }).click();
    await page.getByRole('link', { name: 'Try the demo' }).click();
    await expect(page.getByTestId('table-T1')).toHaveAttribute('data-status', 'OCCUPIED');
  });

testCase('TC-SAS-14', 'the account page in another tab leaves the POS saving',
  'With billing open, open the account page in a second tab of the same browser, then take an order in the first.',
  'The order is saved; the billing tab is not told that its data was opened elsewhere.',
  async ({ page, problems }) => {
    await signUp(page);
    await openBilling(page);
    await saved(page);
    const accountTab = await page.context().newPage();
    watch(accountTab, problems);
    await accountTab.goto('/account');
    await expect(accountTab.getByRole('button', { name: 'Sign out of this browser' })).toBeVisible();
    await order(page, 'T1');
    await saved(page);
    await expect(page.getByText('This data was opened in another tab.')).toHaveCount(0);
    await accountTab.close();
  });

testCase('TC-SAS-15', 'the email address is confirmed from the emailed link',
  'Sign up, open the emailed link, confirm, then open the same link again.',
  'The account page asks for confirmation until it is done; the link works only once.',
  async ({ page }) => {
    const business = await signUp(page);
    const prompt = page.getByRole('region', { name: 'Email confirmation' });
    await expect(prompt).toBeVisible();
    const link = await emailedLink(business, 'verify-email');
    await page.goto(link);
    await page.getByRole('button', { name: 'Confirm my email' }).click();
    await expect(page.getByRole('main').getByRole('status')).toContainText('confirmed');
    await page.getByRole('link', { name: 'Go to your account' }).click();
    await expect(page.getByRole('region', { name: 'Business' })).toContainText('· confirmed');
    await expect(prompt).toHaveCount(0);
    await page.goto(link);
    await page.getByRole('button', { name: 'Confirm my email' }).click();
    await expect(page.getByRole('alert')).toContainText('expired or was already used');
  });

testCase('TC-SAS-16', 'a forgotten password is replaced by an emailed link',
  'With billing open on one terminal, ask for a reset on a phone, choose a new password and log in.',
  'The old password stops working, the new one works, and the first terminal is signed out.',
  async ({ page, browser, problems }) => {
    const business = await signUp(page);
    await openBilling(page);
    await saved(page);
    const context = await browser.newContext({ viewport: { width: 360, height: 640 } });
    const phone = await context.newPage();
    watch(phone, problems);
    await phone.goto('/login');
    await phone.getByRole('link', { name: 'Forgot your password?' }).click();
    await phone.getByLabel('Business ID').fill(business.id);
    await phone.getByLabel('Email').fill(business.email);
    await phone.getByRole('button', { name: 'Email me a link' }).click();
    await expect(phone.getByRole('main').getByRole('status')).toContainText('If those details match an account');
    expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await phone.goto(await emailedLink(business, 'reset-password'));
    await phone.getByLabel('New password').fill('short');
    await phone.getByRole('button', { name: 'Set new password' }).click();
    await expect(phone.getByRole('alert')).toContainText('at least 10');
    await phone.getByLabel('New password').fill('a replacement password');
    await phone.getByRole('button', { name: 'Set new password' }).click();
    await expect(phone.getByRole('main').getByRole('status')).toContainText('Your password is changed');
    await expect(page.getByRole('banner')).toContainText('Signed out', { timeout: 15_000 });
    await logIn(phone, business);
    await expect(phone.getByRole('alert')).toContainText('password is wrong');
    await logIn(phone, business, 'a replacement password');
    await expect(phone.getByTestId('table-T1')).toBeVisible();
    await context.close();
  });
