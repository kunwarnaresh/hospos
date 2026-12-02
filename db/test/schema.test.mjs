import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

const SPEC_TABLES = [
  'tenants', 'outlets', 'users_and_staff', 'floor_zones', 'restaurant_tables', 'reservations_and_waitlist',
  'menu_categories', 'menu_items', 'item_variants_and_addons', 'inventory_items', 'recipe_bom', 'orders',
  'order_items', 'kitchen_order_tickets', 'payments_and_splits', 'channel_integrations',
  'quick_commerce_procurement_orders', 'customers', 'ai_recommendations_log',
];

let owner;
beforeAll(async () => {
  owner = new pg.Client({ connectionString: inject('ownerUrl') });
  await owner.connect();
});
afterAll(() => owner.end());

const rows = async (sql, params) => (await owner.query(sql, params)).rows;

describe('schema', () => {
  it('creates every specified table', async () => {
    const found = (await rows("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")).map((r) => r.tablename);
    expect(found).toEqual(expect.arrayContaining(SPEC_TABLES));
  });

  it.each(SPEC_TABLES)('%s has a uuid key and the three timestamps', async (table) => {
    const columns = Object.fromEntries(
      (await rows('SELECT column_name, data_type FROM information_schema.columns WHERE table_name = $1', [table]))
        .map((r) => [r.column_name, r.data_type]),
    );
    expect(columns.id).toBe('uuid');
    for (const name of ['created_at', 'updated_at', 'deleted_at']) {
      expect(columns[name]).toBe('timestamp with time zone');
    }
  });

  it('has row-level security and a policy on every application table', async () => {
    const unprotected = await rows(`
      SELECT c.relname FROM pg_class c
       WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname <> 'schema_migrations'
         AND (NOT c.relrowsecurity
              OR (NOT c.relforcerowsecurity AND c.relname <> 'tenants')
              OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid))`);
    expect(unprotected).toEqual([]);
  });

  // A unique or exclusion index is checked before foreign keys and ignores RLS, so
  // one without a leading tenant_id lets a tenant detect another tenant's rows.
  it('scopes every unique and exclusion index by tenant', async () => {
    const leaky = await rows(`
      SELECT i.relname FROM pg_index x
        JOIN pg_class i ON i.oid = x.indexrelid
        JOIN pg_class t ON t.oid = x.indrelid
       WHERE t.relnamespace = 'public'::regnamespace AND t.relname <> 'schema_migrations'
         AND (x.indisunique OR x.indisexclusion) AND NOT x.indisprimary
         AND i.relname <> 'tenants_subdomain_key'
         AND pg_get_indexdef(x.indexrelid, 1, true) <> 'tenant_id'`);
    expect(leaky).toEqual([]);
  });

  it('never grants DELETE or TRUNCATE to the application role', async () => {
    const grants = await rows(`SELECT table_name, privilege_type FROM information_schema.role_table_grants
      WHERE grantee = 'hospos_app' AND privilege_type IN ('DELETE', 'TRUNCATE')`);
    expect(grants).toEqual([]);
  });

  it('keeps the application role subject to RLS', async () => {
    const [role] = await rows("SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = 'hospos_app'");
    expect(role).toEqual({ rolsuper: false, rolbypassrls: false });
  });

  it('matches the TypeScript enums', async () => {
    const source = await readFile(new URL('../../packages/shared/src/enums.ts', import.meta.url), 'utf8');
    const declared = [...source.matchAll(/export const (\w+) = \[([\s\S]*?)\] as const;/g)]
      .map((m) => [...m[2].matchAll(/'([^']+)'/g)].map((v) => v[1]).join(',')).sort();
    const actual = (await rows(`SELECT string_agg(e.enumlabel, ',' ORDER BY e.enumsortorder) AS labels
      FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid GROUP BY t.typname`)).map((r) => r.labels).sort();
    expect(declared).toEqual(actual);
  });
});
