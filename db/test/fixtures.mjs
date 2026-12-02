import { randomUUID } from 'node:crypto';

/** Runs `work` in a transaction scoped to a tenant, exactly as the API will. */
export async function asTenant(pool, tenantId, work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId ?? '']);
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function insert(client, table, row) {
  const keys = Object.keys(row);
  const { rows } = await client.query(
    `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`,
    keys.map((k) => row[k]),
  );
  return rows[0];
}

let sequence = 0;

/** A tenant with one outlet, zone, table, customer, menu item and stock item. */
export async function seedTenant(pool, label) {
  const tenant = randomUUID();
  return asTenant(pool, tenant, async (c) => {
    sequence += 1;
    const suffix = `${label}-${sequence}-${tenant.slice(0, 6)}`.toLowerCase();
    await insert(c, 'tenants', {
      id: tenant, business_name: label, legal_entity_name: `${label} Pvt Ltd`,
      subdomain: suffix, billing_email: 'billing@example.test',
    });
    const outlet = await insert(c, 'outlets', {
      tenant_id: tenant, outlet_name: `${label} Central`, outlet_code: 'C1', address_line1: '1 Test Road',
      city: 'Pune', state: 'Maharashtra', pincode: '411001', gstin: '27ABCDE1234F1Z5',
      fssai_number: '11500000000001', phone: '+912000000000',
    });
    const scope = { tenant_id: tenant, outlet_id: outlet.id };
    const zone = await insert(c, 'floor_zones', { ...scope, zone_name: 'Main' });
    const table = await insert(c, 'restaurant_tables', { ...scope, zone_id: zone.id, table_number: 'T1', seating_capacity: 4 });
    const customer = await insert(c, 'customers', { tenant_id: tenant, name: 'Guest', phone: '9000000001' });
    const category = await insert(c, 'menu_categories', { ...scope, name: 'Mains' });
    const item = await insert(c, 'menu_items', {
      ...scope, category_id: category.id, item_code: 'M1', name: 'Dal', dietary_type: 'VEG', base_price: '100.00',
    });
    const stock = await insert(c, 'inventory_items', {
      ...scope, sku: 'S1', name: 'Lentils', unit_of_measure: 'PCS', current_stock: '1', reorder_level: '1',
    });
    return { tenant, subdomain: suffix, scope, outlet, zone, table, customer, category, item, stock };
  });
}

export function orderRow(world, over = {}) {
  return {
    ...world.scope, id: randomUUID(), order_number: `ORD-${randomUUID().slice(0, 12)}`, business_date: '2026-11-28',
    order_source: 'DINE_IN', table_id: world.table.id, subtotal: '100.00', cgst_amount: '2.50',
    sgst_amount: '2.50', grand_total: '105.00', ...over,
  };
}
