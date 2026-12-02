// Database-level tenant isolation. The API-level JWT test belongs to Phase 2.
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { asTenant, insert, orderRow, seedTenant } from './fixtures.mjs';

let pool;
let a;
let b;
let orderB;

beforeAll(async () => {
  pool = new pg.Pool({ connectionString: inject('appUrl'), max: 4 });
  a = await seedTenant(pool, 'alpha');
  b = await seedTenant(pool, 'bravo');
  orderB = await asTenant(pool, b.tenant, (c) => insert(c, 'orders', orderRow(b)));
});
afterAll(() => pool.end());

const as = (world, sql, params) => asTenant(pool, world?.tenant, (c) => c.query(sql, params));

describe.each(['orders', 'restaurant_tables', 'customers', 'menu_items', 'inventory_items', 'outlets', 'tenants'])(
  'tenant A against %s',
  (table) => {
    const column = table === 'tenants' ? 'id' : 'tenant_id';
    const bId = () => ({
      orders: orderB, restaurant_tables: b.table, customers: b.customer, menu_items: b.item,
      inventory_items: b.stock, outlets: b.outlet, tenants: { id: b.tenant },
    })[table].id;

    it('sees only its own rows', async () => {
      const { rows } = await as(a, `SELECT ${column} AS t FROM ${table}`);
      expect(rows.every((r) => r.t === a.tenant)).toBe(true);
    });

    it("cannot read or count tenant B's row by id", async () => {
      expect((await as(a, `SELECT 1 FROM ${table} WHERE id = $1`, [bId()])).rowCount).toBe(0);
      expect((await as(a, `SELECT count(*)::int AS n FROM ${table} WHERE id = $1`, [bId()])).rows[0].n).toBe(0);
    });

    it("cannot update tenant B's row", async () => {
      expect((await as(a, `UPDATE ${table} SET deleted_at = now() WHERE id = $1`, [bId()])).rowCount).toBe(0);
      expect((await as(b, `SELECT deleted_at FROM ${table} WHERE id = $1`, [bId()])).rows[0].deleted_at).toBeNull();
    });

    it('cannot hard delete', async () => {
      await expect(as(a, `DELETE FROM ${table} WHERE id = $1`, [bId()])).rejects.toMatchObject({ code: '42501' });
    });
  },
);

describe('write paths', () => {
  it('returns nothing without a tenant context', async () => {
    expect((await as(null, 'SELECT 1 FROM orders')).rowCount).toBe(0);
    expect((await as(null, 'SELECT 1 FROM tenants')).rowCount).toBe(0);
  });

  it('does not leak context between pooled transactions', async () => {
    const single = new pg.Pool({ connectionString: inject('appUrl'), max: 1 });
    try {
      await asTenant(single, a.tenant, (c) => c.query('SELECT 1'));
      expect((await single.query('SELECT 1 FROM customers')).rowCount).toBe(0);
    } finally {
      await single.end();
    }
  });

  it('rejects inserting a row labelled as another tenant', async () => {
    await expect(asTenant(pool, a.tenant, (c) =>
      insert(c, 'customers', { tenant_id: b.tenant, name: 'x', phone: '9111111111' }))).rejects.toMatchObject({ code: '42501' });
  });

  it('rejects moving a row to another tenant', async () => {
    await expect(as(a, 'UPDATE customers SET tenant_id = $1 WHERE id = $2', [b.tenant, a.customer.id]))
      .rejects.toMatchObject({ code: '42501' });
  });

  it.each([
    ['table_id', () => ({ table_id: b.table.id })],
    ['customer_id', () => ({ customer_id: b.customer.id })],
    ['outlet_id', () => ({ outlet_id: b.outlet.id, order_source: 'TAKEAWAY', table_id: null })],
  ])("rejects an order that references another tenant's %s", async (_name, over) => {
    await expect(asTenant(pool, a.tenant, (c) => insert(c, 'orders', orderRow(a, over()))))
      .rejects.toMatchObject({ code: '23503' });
  });

  it('allows the same customer phone in different tenants but not twice in one', async () => {
    const add = (w) => asTenant(pool, w.tenant, (c) => insert(c, 'customers', { tenant_id: w.tenant, name: 'n', phone: '9222222222' }));
    await add(a);
    await add(b);
    await expect(add(a)).rejects.toMatchObject({ code: '23505' });
  });

  it('resolves a subdomain before login and nothing else', async () => {
    const { rows } = await as(null, 'SELECT * FROM app.resolve_tenant($1)', [b.subdomain]);
    expect(rows).toEqual([{ tenant_id: b.tenant, status: 'TRIAL' }]);
  });
});
