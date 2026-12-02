// Concurrency, numbering and financial invariants enforced by the database.
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { asTenant, insert, orderRow, seedTenant } from './fixtures.mjs';

let pool;
let w;

beforeAll(() => { pool = new pg.Pool({ connectionString: inject('appUrl'), max: 40 }); });
beforeEach(async () => { w = await seedTenant(pool, 'integrity'); });
afterAll(() => pool.end());

const tx = (work) => asTenant(pool, w.tenant, work);
const create = (over) => tx((c) => insert(c, 'orders', orderRow(w, over)));
const pay = (order, amount, over = {}) => tx((c) => insert(c, 'payments_and_splits', {
  ...w.scope, id: randomUUID(), order_id: order.id, payment_method: 'CASH', amount, ...over,
}));
const tally = (results) => ({
  ok: results.filter((r) => r.status === 'fulfilled').length,
  failed: results.filter((r) => r.status === 'rejected').length,
});

describe('concurrency', () => {
  it('lets exactly one of two cashiers open an order on a table', async () => {
    const results = await Promise.allSettled([create(), create()]);
    expect(tally(results)).toEqual({ ok: 1, failed: 1 });
    expect(results.find((r) => r.status === 'rejected').reason.code).toBe('23505');
  });

  it('rejects a stale optimistic-locking write', async () => {
    const seat = () => tx((c) => c.query(
      "UPDATE restaurant_tables SET status = 'OCCUPIED' WHERE id = $1 AND version = $2", [w.table.id, w.table.version]));
    const counts = (await Promise.all([seat(), seat()])).map((r) => r.rowCount).sort();
    expect(counts).toEqual([0, 1]);
  });

  it('gives the last unit of stock to only one buyer', async () => {
    const take = () => tx((c) => c.query(
      'UPDATE inventory_items SET current_stock = current_stock - 1 WHERE id = $1 AND current_stock >= 1', [w.stock.id]));
    const results = await Promise.all(Array.from({ length: 10 }, take));
    expect(results.reduce((n, r) => n + r.rowCount, 0)).toBe(1);
  });

  it('blocks negative stock even for an unguarded update', async () => {
    const take = () => tx((c) => c.query('UPDATE inventory_items SET current_stock = current_stock - 1 WHERE id = $1', [w.stock.id]));
    expect(tally(await Promise.allSettled([take(), take(), take()]))).toEqual({ ok: 1, failed: 2 });
  });

  it('issues unique, gap-free order numbers to 40 concurrent requests', async () => {
    const results = await Promise.all(Array.from({ length: 40 }, () => tx(async (c) =>
      (await c.query('SELECT app.next_order_number($1, $2) AS n', [w.outlet.id, '2026-11-27'])).rows[0].n)));
    expect(results.sort()).toEqual(Array.from({ length: 40 }, (_, i) => `ORD-20261127-${String(i + 1).padStart(4, '0')}`));
  });

  it('releases a number when the transaction rolls back', async () => {
    const next = (fail) => tx(async (c) => {
      const { rows } = await c.query('SELECT app.next_kot_number($1, $2) AS n', [w.outlet.id, '2026-11-28']);
      if (fail) throw new Error('rollback');
      return rows[0].n;
    });
    await expect(next(true)).rejects.toThrow('rollback');
    expect(await next(false)).toBe('KOT-0001');
  });

  it('cannot be overpaid by concurrent tenders', async () => {
    const order = await create();
    const results = await Promise.allSettled([pay(order, '60.00'), pay(order, '60.00'), pay(order, '60.00')]);
    expect(tally(results)).toEqual({ ok: 1, failed: 2 });
  });

  it('cannot double-book a table for overlapping reservations', async () => {
    const book = (time) => tx((c) => insert(c, 'reservations_and_waitlist', {
      ...w.scope, guest_name: 'g', guest_phone: '9000000009', party_size: 2, reservation_type: 'ADVANCE_BOOKING',
      reservation_time: time, assigned_table_id: w.table.id, status: 'CONFIRMED',
    }));
    await book('2026-11-28T14:00:00Z');
    await expect(book('2026-11-28T15:00:00Z')).rejects.toMatchObject({ code: '23P01' });
    await book('2026-11-28T15:30:00Z'); // back to back is allowed
  });
});

describe('financial invariants', () => {
  it('settles a split-tender bill to the exact paisa', async () => {
    const order = await create({ status: 'BILLED' });
    await pay(order, '33.33', { split_bill_index: 1 });
    await pay(order, '71.66', { split_bill_index: 2, payment_method: 'UPI_QR' });
    const settle = () => tx((c) => c.query("UPDATE orders SET status = 'PAID' WHERE id = $1", [order.id]));
    await expect(settle()).rejects.toThrow(/cannot be PAID/);
    await pay(order, '0.01', { split_bill_index: 2 });
    expect((await settle()).rowCount).toBe(1);
  });

  it('accepts an item-level discount, which carries no bill-level reason', async () => {
    await expect(create({ discount_amount: '5.00', grand_total: '100.00' })).resolves.toBeDefined();
  });

  it('keeps a cancelled merged order on its table without blocking the next one', async () => {
    await create({ status: 'CANCELLED', cancel_reason: 'Merged into table T2' });
    await expect(create()).resolves.toBeDefined();
  });

  it('ignores a replayed payment with the same id', async () => {
    const order = await create();
    const id = randomUUID();
    await pay(order, '50.00', { id });
    await expect(pay(order, '50.00', { id })).rejects.toMatchObject({ code: '23505' });
  });

  it.each([
    ['totals that do not add up', { grand_total: '106.00' }],
    ['unequal CGST and SGST', { cgst_amount: '3.00', sgst_amount: '2.00' }],
    ['a dine-in order without a table', { table_id: null }],
    ['an invoice number over 16 characters', { invoice_number: 'T1/2026-27/000001' }],
  ])('rejects %s', async (_name, over) => {
    await expect(create(over)).rejects.toThrow();
  });

  it('will not shrink a bill below what was tendered, or cancel a paid one', async () => {
    const order = await create();
    await pay(order, '105.00');
    await expect(tx((c) => c.query(
      'UPDATE orders SET subtotal = 0, cgst_amount = 0, sgst_amount = 0, grand_total = 0 WHERE id = $1', [order.id])))
      .rejects.toThrow(/already tendered|below/);
    await expect(tx((c) => c.query("UPDATE orders SET status = 'CANCELLED', cancel_reason = 'x' WHERE id = $1", [order.id])))
      .rejects.toThrow(/has payments/);
  });

  it('formats server invoice numbers by financial year', async () => {
    const next = (date) => tx(async (c) =>
      (await c.query('SELECT app.next_invoice_number($1, $2, $3) AS n', [w.outlet.id, 'A', date])).rows[0].n);
    expect(await next('2027-03-31')).toBe('A/2627/000001');
    expect(await next('2027-04-01')).toBe('A/2728/000001');
  });
});

describe('structural guards', () => {
  it('keeps merged tables one level deep', async () => {
    const add = (n) => tx((c) => insert(c, 'restaurant_tables', { ...w.scope, zone_id: w.zone.id, table_number: n, seating_capacity: 2 }));
    const [t2, t3] = [await add('T2'), await add('T3')];
    const merge = (child, parent) => tx((c) => c.query(
      'UPDATE restaurant_tables SET merged_parent_table_id = $2 WHERE id = $1', [child, parent]));
    await merge(t2.id, w.table.id);
    await expect(merge(t3.id, t2.id)).rejects.toThrow(/already merged/);
    await expect(merge(w.table.id, t3.id)).rejects.toThrow(/has merged tables/);
  });

  it('forbids a ticket line pointing at another order', async () => {
    const order = await create();
    const other = await create({ order_source: 'TAKEAWAY', table_id: null });
    const kot = await tx((c) => insert(c, 'kitchen_order_tickets', {
      ...w.scope, order_id: other.id, business_date: '2026-11-28', kot_number: 'KOT-9', kds_station: 'BAR',
    }));
    await expect(tx((c) => insert(c, 'order_items', {
      ...w.scope, order_id: order.id, menu_item_id: w.item.id, item_name_snapshot: 'Dal', quantity: 1,
      unit_price: '100.00', gst_rate_percent: '5', is_tax_inclusive: false, kot_id: kot.id, item_status: 'SENT_TO_KITCHEN',
    }))).rejects.toMatchObject({ code: '23503' });
  });

  it('touches updated_at and bumps the version on update', async () => {
    const { rows } = await tx((c) => c.query(
      'UPDATE restaurant_tables SET pos_x = 10, version = 99 WHERE id = $1 RETURNING version, updated_at, created_at', [w.table.id]));
    expect(rows[0].version).toBe(w.table.version + 1);
    expect(rows[0].updated_at.getTime()).toBeGreaterThan(rows[0].created_at.getTime());
  });
});
