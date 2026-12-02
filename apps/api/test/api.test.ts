import { randomUUID } from 'node:crypto';
import type { PosData } from '@hospos/domain';
import { hashPin } from '@hospos/shared';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { buildApp } from '../src/app';
import { configFromEnv } from '../src/config';
import type { Email } from '../src/mailer';

const db = new pg.Pool({ connectionString: inject('appUrl'), max: 8 });
const owner = new pg.Pool({ connectionString: inject('ownerUrl'), max: 2 });
let app: Awaited<ReturnType<typeof buildApp>>;
const inbox: Email[] = [];
let mailDown = false;
const mail = {
  send: async (email: Email) => {
    if (mailDown) throw new Error('mail server unreachable');
    inbox.push(email);
  },
  appUrl: 'https://pos.example.test',
};

beforeAll(async () => {
  app = await buildApp(db, { production: false, webDir: null, trustProxy: false }, mail, { signup: 1000, login: 1000 });
});
afterAll(async () => {
  await app.close();
  await db.end();
  await owner.end();
});

const PASSWORD = 'correct horse battery';
const details = (over: Record<string, unknown> = {}) => ({
  businessName: `Cafe ${randomUUID().slice(0, 8)}`, ownerName: 'Olive Owner', email: 'olive@example.test',
  password: PASSWORD, pin: '4826', phone: '9876500000', addressLine1: '1 Test Road', city: 'Pune',
  state: 'Maharashtra', pincode: '411001', gstin: '27ABCDE1234F1Z5', sampleMenu: true, deviceKey: randomUUID(), ...over,
});

interface Account {
  tenantId: string;
  business: { businessId: string; status: string; trialEndsAt: string };
  deviceCode: string;
}
interface Reply { status: number; body: any; cookie: string; headers: Record<string, unknown> }

async function call(method: 'GET' | 'POST', url: string, cookie = '', body?: unknown, headers: Record<string, string> = {}): Promise<Reply> {
  const response = await app.inject({
    method, url,
    headers: { ...(method === 'POST' ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers },
    ...(method === 'POST' ? { payload: typeof body === 'string' ? body : JSON.stringify(body ?? {}) } : {}),
  });
  const set = response.cookies.find((c) => c.name === 'hospos_session');
  return { status: response.statusCode, body: response.json(), cookie: set ? `hospos_session=${set.value}` : '', headers: response.headers };
}

async function business(over: Record<string, unknown> = {}) {
  const input = details(over);
  const reply = await call('POST', '/api/auth/signup', '', input);
  expect(reply.status, JSON.stringify(reply.body)).toBe(200);
  const account = reply.body as Account;
  return { input, account, cookie: reply.cookie };
}

const op = (command: string, args: unknown, extra: Record<string, unknown> = {}) => ({
  id: randomUUID(), command, args, generatedIds: Array.from({ length: 6 }, () => randomUUID()),
  createdAt: new Date().toISOString(), ...extra,
});
const send = (cookie: string, ...operations: unknown[]) => call('POST', '/api/pos/sync', cookie, { version: 0, operations });
const pull = async (cookie: string) => (await send(cookie)).body.data as PosData;
const tableOf = (d: PosData, number: string) => Object.values(d.tables).find((t) => t.tableNumber === number)!;
const itemOf = (d: PosData, code: string) => Object.values(d.items).find((i) => i.itemCode === code)!;
const addItem = (d: PosData, table = 'T1', code = '101') =>
  op('addItem', { target: { tableId: tableOf(d, table).id }, menuItemId: itemOf(d, code).id });

/** Adds a cashier with PIN 1357 and returns their id. */
async function hireCashier(cookie: string) {
  const hire = op('saveStaff', { fullName: 'Casey', role: 'CASHIER', pinSalt: 'salt', pinHash: hashPin('1357', 'salt') });
  expect((await send(cookie, hire)).body.results[0]).toMatchObject({ ok: true });
  return Object.values((await pull(cookie)).staff).find((s) => s.fullName === 'Casey')!.id;
}

describe('creating an account', () => {
  it('signs the owner in with a protected cookie and a 14-day trial', async () => {
    const reply = await call('POST', '/api/auth/signup', '', details({ businessName: 'Spice Route' }));
    expect(reply.status).toBe(200);
    expect(reply.body.business).toMatchObject({ businessId: expect.stringMatching(/^spice-route/), status: 'TRIAL', plan: 'STARTER' });
    const days = (Date.parse(reply.body.business.trialEndsAt) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(13.9);
    const header = String(reply.headers['set-cookie']);
    expect(header).toContain('HttpOnly');
    expect(header).toContain('SameSite=Strict');
    expect((await call('GET', '/api/account', reply.cookie)).status).toBe(200);
    expect((await call('GET', '/api/account')).status).toBe(401);
  });

  it('starts with a menu but no orders, customers or other staff', async () => {
    const { cookie } = await business();
    const data = await pull(cookie);
    expect(Object.keys(data.items).length).toBeGreaterThan(10);
    expect([data.orders, data.customers, data.reservations].map((c) => Object.keys(c).length)).toEqual([0, 0, 0]);
    expect(Object.values(data.staff).map((s) => s.role)).toEqual(['OWNER']);
    expect(data.outlet.isDemo).toBe(false);
  });

  it('can start with an empty menu and no GSTIN', async () => {
    const { cookie } = await business({ sampleMenu: false, gstin: '' });
    const data = await pull(cookie);
    expect(Object.keys(data.items)).toHaveLength(0);
    expect(Object.values(data.tables).map((t) => t.tableNumber).sort()).toEqual(['T1', 'T2', 'T3', 'T4']);
    expect(data.outlet.taxScheme).toBe('NONE');
  });

  it.each([
    ['a short password', { password: 'short' }, /at least 10/],
    ['a bad email', { email: 'nobody' }, /email/],
    ['a bad PIN', { pin: '12' }, /PIN/],
    ['a bad GSTIN', { gstin: 'XYZ' }, /GSTIN/],
    ['an empty name', { businessName: '  ' }, /restaurant name/],
    ['an unknown field', { plan: 'ENTERPRISE' }, /./],
  ])('refuses %s', async (_label, over, message) => {
    const reply = await call('POST', '/api/auth/signup', '', details(over));
    expect(reply.status).toBe(400);
    expect(reply.body.error).toMatch(message);
  });

  it('gives restaurants with the same name different business IDs', async () => {
    const first = await business({ businessName: 'Twin Kitchen' });
    const second = await business({ businessName: 'Twin Kitchen' });
    expect(first.account.business.businessId).not.toBe(second.account.business.businessId);
  });

  it('never stores the password or the PIN', async () => {
    const { account } = await business();
    const { rows } = await owner.query('SELECT password_hash FROM users_and_staff WHERE tenant_id = $1', [account.tenantId]);
    expect(rows[0].password_hash).toMatch(/^scrypt\$32768\$/);
    const stored = await owner.query('SELECT data::text AS t FROM pos_records WHERE tenant_id = $1', [account.tenantId]);
    const everything = JSON.stringify(rows) + stored.rows.map((r) => r.t).join();
    expect(everything).not.toContain(PASSWORD);
    expect(everything).not.toContain('"4826"');
  });

  it('limits how fast accounts can be created', async () => {
    const strict = await buildApp(db, { production: false, webDir: null, trustProxy: false }, mail, { signup: 2, login: 2 });
    const attempt = () => strict.inject({ method: 'POST', url: '/api/auth/signup', headers: { 'content-type': 'application/json' }, payload: '{}' });
    expect([(await attempt()).statusCode, (await attempt()).statusCode, (await attempt()).statusCode]).toEqual([400, 400, 429]);
    await strict.close();
  });
});

describe('signing in', () => {
  it('gives one message for every wrong detail', async () => {
    const { input, account } = await business();
    const right = { businessId: account.business.businessId, email: input.email, password: PASSWORD, deviceKey: randomUUID() };
    const messages = new Set<string>();
    for (const wrong of [{ password: 'wrong password!' }, { email: 'other@example.test' }, { businessId: 'no-such-place' }]) {
      const reply = await call('POST', '/api/auth/login', '', { ...right, ...wrong });
      expect(reply.status).toBe(401);
      messages.add(reply.body.error);
    }
    expect(messages.size).toBe(1);
    expect((await call('POST', '/api/auth/login', '', right)).status).toBe(200);
  });

  it('gives each browser its own terminal code and keeps it', async () => {
    const { input, account } = await business();
    const login = (deviceKey: string) => call('POST', '/api/auth/login', '',
      { businessId: account.business.businessId, email: input.email, password: PASSWORD, deviceKey });
    expect((await login(input.deviceKey)).body.deviceCode).toBe('T1');
    const other = randomUUID();
    expect((await login(other)).body.deviceCode).toBe('T2');
    expect((await login(other)).body.deviceCode).toBe('T2');
  });

  it('ends a session on sign out and refuses forged cookies', async () => {
    const a = await business();
    const b = await business();
    const [, token] = a.cookie.split('=')[1]!.split('.');
    expect((await call('GET', '/api/account', `hospos_session=${b.account.tenantId}.${token}`)).status).toBe(401);
    expect((await call('GET', '/api/account', `${a.cookie}x`)).status).toBe(401);
    expect((await call('GET', '/api/account', 'hospos_session=junk')).status).toBe(401);
    await call('POST', '/api/auth/logout', a.cookie);
    expect((await call('GET', '/api/account', a.cookie)).status).toBe(401);
  });

  it('signs other browsers out when the password changes', async () => {
    const { input, account, cookie } = await business();
    const login = { businessId: account.business.businessId, email: input.email, password: PASSWORD, deviceKey: randomUUID() };
    const other = (await call('POST', '/api/auth/login', '', login)).cookie;
    expect((await call('POST', '/api/account/password', cookie, { current: 'nope', next: 'another long one' })).status).toBe(400);
    expect((await call('POST', '/api/account/password', cookie, { current: PASSWORD, next: 'another long one' })).status).toBe(200);
    expect((await call('GET', '/api/account', other)).status).toBe(401);
    expect((await call('GET', '/api/account', cookie)).status).toBe(200);
    expect((await call('POST', '/api/auth/login', '', login)).status).toBe(401);
  });

  it('refuses changes sent from another website', async () => {
    const { cookie } = await business();
    const body = { version: 0, operations: [] };
    expect((await call('POST', '/api/pos/sync', cookie, body, { origin: 'https://evil.example', host: 'localhost' })).status).toBe(403);
    expect((await call('POST', '/api/pos/sync', cookie, body, { origin: 'null', host: 'localhost' })).status).toBe(403);
    expect((await call('POST', '/api/pos/sync', cookie, 'version=0', { 'content-type': 'application/x-www-form-urlencoded' })).status).toBe(415);
    expect((await call('POST', '/api/pos/sync', cookie, body, { origin: 'http://localhost', host: 'localhost' })).status).toBe(200);
  });
});

describe('orders across terminals', () => {
  it('shares an order and applies a repeated request once', async () => {
    const { input, account, cookie } = await business();
    const data = await pull(cookie);
    const add = addItem(data);
    const first = await send(cookie, add);
    expect(first.body.results).toEqual([{ id: add.id, ok: true }]);
    const again = await send(cookie, add);
    expect(again.body.results).toEqual([{ id: add.id, ok: true }]);
    expect(again.body.version).toBe(first.body.version);

    const second = await call('POST', '/api/auth/login', '',
      { businessId: account.business.businessId, email: input.email, password: PASSWORD, deviceKey: randomUUID() });
    const seen = await pull(second.cookie);
    expect(Object.values(seen.lines).map((l) => l.quantity)).toEqual([1]);
    expect(seen.deviceCode).toBe('T2');
    expect(tableOf(seen, 'T1').status).toBe('OCCUPIED');
  });

  it('keeps the ids the terminal chose and sends data only when it is behind', async () => {
    const { cookie } = await business();
    const add = addItem(await pull(cookie));
    const reply = await send(cookie, add);
    expect(Object.keys(reply.body.data.orders)).toEqual([add.generatedIds[0]]);
    const quiet = await call('POST', '/api/pos/sync', cookie, { version: reply.body.version, operations: [] });
    expect(quiet.body).toEqual({ locked: false, version: reply.body.version, results: [] });
  });

  it('gives each terminal its own invoice series', async () => {
    const { input, account, cookie } = await business();
    const second = (await call('POST', '/api/auth/login', '',
      { businessId: account.business.businessId, email: input.email, password: PASSWORD, deviceKey: randomUUID() })).cookie;
    const data = await pull(cookie);
    const invoices: string[] = [];
    for (const [terminal, table] of [[cookie, 'T1'], [second, 'T2'], [cookie, 'T3']] as const) {
      const add = addItem(data, table);
      await send(terminal, add);
      const reply = await send(terminal, op('printBill', { orderId: add.generatedIds[0] }));
      invoices.push(reply.body.data?.orders[add.generatedIds[0]!]?.invoiceNumber ?? (await pull(terminal)).orders[add.generatedIds[0]!]!.invoiceNumber!);
    }
    expect(invoices.map((n) => n.replace(/\/\d{4}\//, '/'))).toEqual(['T1/000001', 'T2/000001', 'T1/000002']);
  });

  it('takes turns when two terminals write at the same moment', async () => {
    const { cookie } = await business();
    const data = await pull(cookie);
    const replies = await Promise.all(Array.from({ length: 6 }, () => send(cookie, addItem(data, 'T2'))));
    expect(replies.every((r) => r.status === 200 && r.body.results[0].ok)).toBe(true);
    const after = await pull(cookie);
    expect(Object.keys(after.orders)).toHaveLength(1);
    expect(Object.values(after.lines).reduce((a, l) => a + l.quantity, 0)).toBe(6);
  });

  it('settles a bill and records who did each step', async () => {
    const { account, cookie } = await business();
    const data = await pull(cookie);
    const add = addItem(data);
    const orderId = add.generatedIds[0]!;
    const reply = await send(cookie, add, op('printBill', { orderId }), op('recordPayment', { orderId, method: 'CASH', amountPaise: 29_400 }));
    expect(reply.body.results.map((r: { ok: boolean }) => r.ok)).toEqual([true, true, true]);
    expect((await pull(cookie)).orders[orderId]!.status).toBe('PAID');
    const log = await owner.query('SELECT command, staff_id, accepted FROM pos_operations WHERE tenant_id = $1 ORDER BY created_at, command', [account.tenantId]);
    expect(log.rows).toHaveLength(3);
    expect(log.rows.every((r) => r.staff_id && r.accepted)).toBe(true);
  });
});

describe('the server does not trust the terminal', () => {
  it('never sends PIN digests', async () => {
    const { cookie } = await business();
    await hireCashier(cookie);
    const staff = Object.values((await pull(cookie)).staff);
    expect(staff.map((s) => [s.pinHash, s.pinSalt])).toEqual([['set', 'server'], ['set', 'server']]);
  });

  it('enforces the signed-in person’s role', async () => {
    const { cookie } = await business();
    const cashier = await hireCashier(cookie);
    const add = addItem(await pull(cookie));
    await send(cookie, add, op('sendKot', { orderId: add.generatedIds[0] }));
    expect((await call('POST', '/api/pos/acting', cookie, { staffId: cashier, pin: '0000' })).status).toBe(403);
    expect((await call('POST', '/api/pos/acting', cookie, { staffId: cashier, pin: '1357' })).status).toBe(200);
    const [line] = Object.values((await pull(cookie)).lines);
    const reply = await send(cookie, op('voidLine', { lineId: line!.id, reason: 'x' }));
    expect(reply.body.results[0]).toMatchObject({ ok: false, error: expect.stringMatching(/Cashier is not allowed/) });
    expect(Object.values((reply.body.data as PosData).lines)[0]!.itemStatus).toBe('SENT_TO_KITCHEN');
    expect((await call('GET', '/api/pos/backup', cookie)).status).toBe(403);
  });

  it('slows down PIN guessing', async () => {
    const { cookie } = await business();
    const cashier = await hireCashier(cookie);
    const guess = (pin: string) => call('POST', '/api/pos/acting', cookie, { staffId: cashier, pin });
    for (let i = 0; i < 5; i += 1) expect((await guess('0000')).status).toBe(403);
    expect((await guess('1357')).status).toBe(429);
  });

  it('shows a renamed restaurant on the account', async () => {
    const { cookie } = await business();
    const data = await pull(cookie);
    const { id: _id, tenantId: _tenant, currency: _currency, timezone: _zone, ...outlet } = data.outlet;
    const reply = await send(cookie, op('updateOutlet', { ...outlet, deviceCode: data.deviceCode, outletName: 'New Name' }));
    expect(reply.body.results[0]).toMatchObject({ ok: true });
    expect((await call('GET', '/api/account', cookie)).body.business.name).toBe('New Name');
  });

  it('applies nothing while the terminal is locked', async () => {
    const { account, cookie } = await business();
    const data = await pull(cookie);
    const ownerId = Object.keys(data.staff)[0]!;
    await call('POST', '/api/pos/lock', cookie);
    const add = addItem(data);
    expect((await send(cookie, add)).body).toEqual({ locked: true });
    expect((await call('GET', '/api/pos/backup', cookie)).status).toBe(403);
    await call('POST', '/api/pos/acting', cookie, { staffId: ownerId, pin: '4826' });
    expect((await send(cookie, add)).body.results[0]).toMatchObject({ ok: true });
    expect(account.tenantId).toBeTruthy();
  });

  it.each([
    ['an unknown action', op('dropEverything', {})],
    ['an inherited name', op('constructor', {})],
    ['a prototype key as an id', op('removeItem', { id: '__proto__' })],
    ['a smuggled staff id', op('markClean', { tableId: randomUUID(), currentStaffId: randomUUID() })],
    ['text where a number belongs', op('setPax', { orderId: randomUUID(), paxCount: '5' })],
    ['an oversized value', op('createCustomer', { name: 'x'.repeat(5000), phone: '9111111111' })],
    ['missing arguments', op('addItem', null)],
  ])('rejects %s', async (_label, operation) => {
    const { cookie } = await business();
    const reply = await send(cookie, operation);
    expect(reply.status).toBe(200);
    expect(reply.body.results[0].ok).toBe(false);
    expect(({} as Record<string, unknown>).isArchived).toBeUndefined();
  });

  it('refuses a request body that tries to poison objects', async () => {
    const { cookie } = await business();
    const body = `{"version":0,"operations":[{"id":"${randomUUID()}","command":"removeItem","args":{"__proto__":{"isAdmin":true}},"generatedIds":[],"createdAt":"${new Date().toISOString()}"}]}`;
    expect((await call('POST', '/api/pos/sync', cookie, body)).status).toBe(400);
    expect(({} as Record<string, unknown>).isAdmin).toBeUndefined();
  });

  it('will not let a chosen id overwrite an existing record', async () => {
    const { cookie } = await business();
    const data = await pull(cookie);
    const victim = itemOf(data, '102');
    const create = op('saveItem', {
      categoryId: victim.categoryId, itemCode: '999', name: 'Impostor', description: '', dietaryType: 'VEG',
      basePricePaise: 100, packagingChargePaise: 0, hsnCode: '996331', gstRateBps: 500, isTaxInclusive: false,
      prepTimeMinutes: 1, isAvailable: true,
    }, { generatedIds: [victim.id] });
    expect((await send(cookie, create)).body.results[0]).toMatchObject({ ok: true });
    const after = await pull(cookie);
    expect(after.items[victim.id]!.name).toBe(victim.name);
    expect(itemOf(after, '999').id).not.toBe(victim.id);
  });

  it('ignores a clock far in the past', async () => {
    const { cookie } = await business();
    const add = { ...addItem(await pull(cookie)), createdAt: '2001-01-01T00:00:00Z' };
    await send(cookie, add);
    const order = (await pull(cookie)).orders[add.generatedIds[0]!]!;
    expect(Date.now() - Date.parse(order.createdAt)).toBeLessThan(60_000);
  });
});

describe('restaurants are separate', () => {
  it('cannot read or change another restaurant', async () => {
    const a = await business();
    const b = await business();
    const add = addItem(await pull(a.cookie));
    await send(a.cookie, add);
    const theirs = await pull(b.cookie);
    expect(Object.keys(theirs.orders)).toHaveLength(0);
    // Identical sample ids exist in both; an order id from A means nothing in B.
    const attempt = await send(b.cookie, op('cancelOrder', { orderId: add.generatedIds[0], reason: 'x' }));
    expect(attempt.body.results[0]).toMatchObject({ ok: false, error: expect.stringMatching(/not found/) });
    await send(b.cookie, op('setItemAvailability', { id: itemOf(theirs, '101').id, isAvailable: false }));
    expect(itemOf(await pull(a.cookie), '101').isAvailable).toBe(true);
    expect((await pull(a.cookie)).orders[add.generatedIds[0]!]!.status).toBe('OPEN');
  });

  it('keeps removed records out of the data but not the database', async () => {
    const { account, cookie } = await business();
    const data = await pull(cookie);
    const option = Object.values(data.modifiers)[0]!;
    await send(cookie, op('removeModifier', { id: option.id }));
    expect((await pull(cookie)).modifiers[option.id]).toBeUndefined();
    const row = await owner.query('SELECT deleted_at FROM pos_records WHERE tenant_id = $1 AND record_id = $2', [account.tenantId, option.id]);
    expect(row.rows[0].deleted_at).not.toBeNull();
  });
});

describe('delivery apps', () => {
  const connect = (cookie: string, provider = 'SWIGGY', storeId = `S-${randomUUID().slice(0, 8)}`) =>
    call('POST', '/api/channels/connect', cookie, { provider, storeId });
  const deliver = (path: string, token: string, body: unknown) =>
    call('POST', path, '', body, { authorization: `Bearer ${token}` });

  it('takes an order sent with the token, once, and sends it to the kitchen', async () => {
    const { cookie } = await business();
    const linked = await connect(cookie);
    expect(linked.status, JSON.stringify(linked.body)).toBe(200);
    const name = itemOf(await pull(cookie), '101').name;
    const order = { orderId: 'SW-1001', items: [{ name: name.toUpperCase(), quantity: 2 }] };

    const first = await deliver(linked.body.webhookPath, linked.body.token, order);
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    // The app retries when it misses our reply: nothing changes the second time.
    expect((await deliver(linked.body.webhookPath, linked.body.token, order)).status).toBe(200);

    const data = await pull(cookie);
    const taken = Object.values(data.orders).filter((o) => o.channelOrderRef === 'SW-1001');
    expect(taken).toHaveLength(1);
    expect(taken[0]).toMatchObject({ orderSource: 'SWIGGY', tableId: null, waiterId: null, status: 'KOT_SENT' });
    expect(Object.values(data.lines).find((l) => l.orderId === taken[0]!.id)).toMatchObject({ quantity: 2, itemStatus: 'SENT_TO_KITCHEN' });

    // A terminal brings it onto its counter to bill it.
    expect((await send(cookie, op('openCounterOrder', { orderId: taken[0]!.id }))).body.results[0]).toMatchObject({ ok: true });
  });

  it('refuses a wrong, replaced or disconnected token and unknown items', async () => {
    const { cookie } = await business();
    const old = (await connect(cookie)).body;
    const order = { orderId: 'Z-1', items: [{ name: itemOf(await pull(cookie), '101').name, quantity: 1 }] };
    expect((await deliver(old.webhookPath, 'not-the-token', order)).status).toBe(401);

    const renewed = (await connect(cookie)).body;
    expect(renewed.id).toBe(old.id);
    expect((await deliver(old.webhookPath, old.token, order)).status).toBe(401);

    const unknown = await deliver(renewed.webhookPath, renewed.token, { orderId: 'Z-2', items: [{ name: 'Dragon Egg', quantity: 1 }] });
    expect(unknown).toMatchObject({ status: 422, body: { error: expect.stringMatching(/not on the menu/) } });

    expect((await call('POST', '/api/channels/disconnect', cookie, { provider: 'SWIGGY' })).status).toBe(200);
    expect((await deliver(renewed.webhookPath, renewed.token, order)).status).toBe(401);
    expect((await call('GET', '/api/channels', cookie)).body).toMatchObject([{ provider: 'SWIGGY', active: false }]);
  });

  it('keeps the token digest only, and lets only the owner connect', async () => {
    const { account, cookie } = await business();
    const { token } = (await connect(cookie, 'ZOMATO')).body;
    const row = await owner.query('SELECT webhook_secret FROM channel_integrations WHERE tenant_id = $1', [account.tenantId]);
    expect(row.rows[0].webhook_secret).not.toContain(token);

    const cashier = await hireCashier(cookie);
    expect((await call('POST', '/api/pos/acting', cookie, { staffId: cashier, pin: '1357' })).status).toBe(200);
    expect((await connect(cookie)).status).toBe(403);
    expect((await call('GET', '/api/channels', cookie)).status).toBe(403);
  });

  it('does not take orders into another restaurant', async () => {
    const a = await business();
    const b = await business();
    const linked = (await connect(a.cookie)).body;
    const other = linked.webhookPath.replace(a.account.tenantId, b.account.tenantId);
    const order = { orderId: 'X-1', items: [{ name: itemOf(await pull(a.cookie), '101').name, quantity: 1 }] };
    expect((await deliver(other, linked.token, order)).status).toBe(401);
  });
});

/** The newest email of one kind about one business, and the token in its link. */
function emailed(page: 'verify-email' | 'reset-password', account: Account) {
  const found = inbox.filter((e) => e.text.includes(`/${page}#`) && e.text.includes(`${account.business.businessId}.`)).at(-1);
  expect(found, `no ${page} email`).toBeDefined();
  return { email: found!, token: found!.text.match(/#(\S+)/)![1]! };
}
const sentTo = (account: Account) => inbox.filter((e) => e.text.includes(`${account.business.businessId}.`)).length;
const verified = async (cookie: string) => (await call('GET', '/api/account', cookie)).body.user.emailVerified as boolean;
/** Moves a business's links into the past, as if time had passed. */
const age = (account: Account, set = "created_at = now() - interval '2 minutes'") =>
  owner.query(`UPDATE auth_email_tokens SET ${set} WHERE tenant_id = $1`, [account.tenantId]);
const verify = (token: string) => call('POST', '/api/auth/verify-email', '', { token });
const reset = (token: string, password = 'a brand new password') => call('POST', '/api/auth/reset-password', '', { token, password });
const forgot = (account: Account, email = 'olive@example.test') =>
  call('POST', '/api/auth/forgot-password', '', { businessId: account.business.businessId, email });
const logIn = (account: Account, password: string) => call('POST', '/api/auth/login', '', {
  businessId: account.business.businessId, email: 'olive@example.test', password, deviceKey: randomUUID(),
});

describe('confirming the email address', () => {
  it('emails a link at sign-up that works once', async () => {
    const { account, cookie } = await business({ ownerName: 'Click http://evil.example' });
    const { email, token } = emailed('verify-email', account);
    expect(email.to).toBe('olive@example.test');
    expect(email.text).toContain('https://pos.example.test/verify-email#');
    expect(email.text).not.toContain('evil.example');
    expect(await verified(cookie)).toBe(false);
    expect((await verify(token)).status).toBe(200);
    expect(await verified(cookie)).toBe(true);
    expect((await verify(token)).status).toBe(400);
  });

  it('keeps only a digest of the token', async () => {
    const { account } = await business();
    const secret = emailed('verify-email', account).token.split('.')[1]!;
    const { rows } = await owner.query('SELECT * FROM auth_email_tokens WHERE tenant_id = $1', [account.tenantId]);
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(secret);
  });

  it('sends a new link at most once a minute, and only the newest works', async () => {
    const { account, cookie } = await business();
    const first = emailed('verify-email', account).token;
    expect((await call('POST', '/api/account/send-verification', cookie)).status).toBe(429);
    await age(account);
    expect((await call('POST', '/api/account/send-verification', cookie)).status).toBe(200);
    const second = emailed('verify-email', account).token;
    expect((await verify(first)).status).toBe(400);
    expect((await verify(second)).status).toBe(200);
    // Nothing more to send once confirmed.
    const before = sentTo(account);
    expect((await call('POST', '/api/account/send-verification', cookie)).status).toBe(200);
    expect(sentTo(account)).toBe(before);
    expect((await call('POST', '/api/account/send-verification')).status).toBe(401);
  });

  it('refuses an expired, altered or borrowed link', async () => {
    const { account, cookie } = await business();
    const other = await business();
    const token = emailed('verify-email', account).token;
    const secret = token.split('.')[1]!;
    for (const bad of ['nonsense', `${randomUUID()}.${secret}`, `${other.account.tenantId}.${secret}`, `${token}x`]) {
      expect((await verify(bad)).status, bad).toBe(400);
    }
    // A confirmation link cannot set a password.
    expect((await reset(token)).status).toBe(400);
    await age(account, "expires_at = now() - interval '1 second'");
    expect((await verify(token)).status).toBe(400);
    expect(await verified(cookie)).toBe(false);
  });

  it('still creates the account when the mail server is down, and can send later', async () => {
    mailDown = true;
    const { cookie } = await business();
    expect((await call('POST', '/api/account/send-verification', cookie)).status).toBe(502);
    mailDown = false;
    // A failed send does not start the one-minute wait.
    expect((await call('POST', '/api/account/send-verification', cookie)).status).toBe(200);
  });
});

describe('forgotten password', () => {
  it('answers the same whether or not the account exists, and emails only real ones', async () => {
    const { account } = await business();
    const before = inbox.length;
    const replies = [
      await forgot(account, 'someone@example.test'),
      await call('POST', '/api/auth/forgot-password', '', { businessId: 'no-such-place', email: 'olive@example.test' }),
    ];
    expect(inbox.length).toBe(before);
    replies.push(await forgot(account));
    expect(inbox.length).toBe(before + 1);
    // Asking again straight away sends nothing, with the same answer.
    replies.push(await forgot(account));
    expect(inbox.length).toBe(before + 1);
    expect(replies.map((r) => [r.status, r.body])).toEqual(Array(4).fill([200, { ok: true }]));
  });

  it('sets a new password, signs every browser out and confirms the address', async () => {
    const { account, cookie } = await business();
    await forgot(account);
    const { token } = emailed('reset-password', account);
    expect((await reset(token, 'short')).status).toBe(400);
    expect((await reset(token)).status).toBe(200);
    expect((await call('GET', '/api/account', cookie)).status).toBe(401);
    expect((await logIn(account, PASSWORD)).status).toBe(401);
    const back = await logIn(account, 'a brand new password');
    expect(back.status).toBe(200);
    expect(await verified(back.cookie)).toBe(true);
    expect((await reset(token, 'yet another password')).status).toBe(400);
  });

  it('refuses a reset link after an hour', async () => {
    const { account } = await business();
    await forgot(account);
    const { rows } = await owner.query(
      "SELECT extract(epoch FROM expires_at - created_at)::int AS s FROM auth_email_tokens WHERE tenant_id = $1 AND purpose = 'RESET_PASSWORD'",
      [account.tenantId]);
    expect(rows[0].s).toBe(3600);
    await age(account, "expires_at = now() - interval '1 second'");
    expect((await reset(emailed('reset-password', account).token)).status).toBe(400);
    expect((await logIn(account, PASSWORD)).status).toBe(200);
  });

  it('drops a pending link when the password is changed from the account page', async () => {
    const { account, cookie } = await business();
    await forgot(account);
    const changed = await call('POST', '/api/account/password', cookie, { current: PASSWORD, next: 'changed while signed in' });
    expect(changed.status).toBe(200);
    expect((await reset(emailed('reset-password', account).token)).status).toBe(400);
  });
});

describe('production settings', () => {
  const base = { API_DATABASE_URL: 'postgres://x', NODE_ENV: 'production' };
  const email = { APP_URL: 'https://pos.example.test/', SMTP_URL: 'smtps://u:p@mail.example.test', MAIL_FROM: 'a@example.test' };

  it('refuses to start without email and the public address', () => {
    expect(() => configFromEnv(base)).toThrow(/SMTP_URL/);
    for (const missing of Object.keys(email)) expect(() => configFromEnv({ ...base, ...email, [missing]: '' })).toThrow();
    expect(configFromEnv({ ...base, ...email }).appUrl).toBe('https://pos.example.test');
  });
});

describe('purchasing', () => {
  it('orders from a supplier and receives the goods on the server', async () => {
    const { cookie } = await business();
    const flour = op('saveInventory', {
      sku: 'FLR', name: 'Flour', unitOfMeasure: 'KG', currentStock: 5, reorderLevel: 10, avgCostPerUnitPaise: 4_000,
    });
    const supplier = op('saveSupplier', {
      name: 'Metro', contactName: '', phone: '', email: '', gstin: '', address: '', leadTimeDays: 1,
    });
    expect((await send(cookie, flour, supplier)).body.results.map((r: { ok: boolean }) => r.ok)).toEqual([true, true]);
    let data = await pull(cookie);
    const itemId = Object.values(data.inventory)[0]!.id;
    const supplierId = Object.values(data.suppliers)[0]!.id;

    const order = op('savePurchaseOrder', {
      supplierId, expectedDate: null, notes: '', lines: [{ inventoryItemId: itemId, quantity: 20, unitCostPaise: 5_000 }],
    });
    expect((await send(cookie, order)).body.results[0]).toMatchObject({ ok: true });
    data = await pull(cookie);
    const po = Object.values(data.purchaseOrders)[0]!;
    expect(po.poNumber).toBe('PO-0001');
    const replies = await send(cookie,
      op('placePurchaseOrder', { id: po.id }),
      op('receivePurchaseOrder', { id: po.id, invoiceRef: 'M-1', lines: [{ lineId: po.lines[0]!.id, quantity: 20, unitCostPaise: 5_000 }] }),
      op('adjustStock', { inventoryItemId: itemId, kind: 'WASTAGE', quantityChange: -1, reason: 'Damp bag' }));
    expect(replies.body.results.map((r: { ok: boolean }) => r.ok)).toEqual([true, true, true]);
    data = await pull(cookie);
    expect(data.inventory[itemId]).toMatchObject({ currentStock: 24, avgCostPerUnitPaise: 4_800 });
    expect(data.purchaseOrders[po.id]!.status).toBe('RECEIVED');
    expect(Object.values(data.stockMovements).map((m) => m.kind).sort()).toEqual(['OPENING', 'RECEIVED', 'WASTAGE']);
  });

  it('keeps purchasing from a cashier and refuses malformed lines', async () => {
    const { cookie } = await business();
    const bad = op('receiveStock', { supplierId: null, invoiceRef: '', lines: [{ inventoryItemId: 'x', quantity: 1, unitCostPaise: 1 }] });
    expect((await send(cookie, bad)).body.results[0]).toMatchObject({ ok: false, error: 'The information sent was not valid.' });
    const cashier = await hireCashier(cookie);
    expect((await call('POST', '/api/pos/acting', cookie, { staffId: cashier, pin: '1357' })).status).toBe(200);
    const supplier = op('saveSupplier', { name: 'X', contactName: '', phone: '', email: '', gstin: '', address: '', leadTimeDays: 1 });
    expect((await send(cookie, supplier)).body.results[0]).toMatchObject({ ok: false, error: expect.stringMatching(/not allowed/) });
  });
});
