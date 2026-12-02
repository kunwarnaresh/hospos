// A restaurant's POS data in the database: one row per record, so a change writes
// only what it touched. Records are never deleted, only marked.
import type { PosData } from '@hospos/domain';
import type { Tx } from '../db';

/** Collections stored one row per id. */
export const RECORD_COLLECTIONS = [
  'staff', 'zones', 'tables', 'categories', 'items', 'modifiers', 'inventory', 'orders', 'lines', 'kots',
  'payments', 'splitPlans', 'reservations', 'customers', 'suppliers', 'purchaseOrders', 'stockMovements',
] as const;
/** Parts stored whole, as a single row. */
export const VALUE_COLLECTIONS = [
  'outlet', 'rolePermissions', 'settings', 'recipe', 'coupons', 'history', 'turnHistory',
] as const;
const WHOLE = '*';

export interface Scope { tenantId: string; outletId: string }

/** Data shared by every terminal. The rest belongs to one terminal or session. */
export function emptyShared(): PosData {
  const data = Object.fromEntries(RECORD_COLLECTIONS.map((c) => [c, {}])) as unknown as PosData;
  return Object.assign(data, {
    recipe: [], coupons: [], history: [], turnHistory: [],
    deviceCode: '', currentStaffId: '', sequences: {}, counterOrderId: null,
  });
}

export async function loadRecords(tx: Tx, scope: Scope): Promise<PosData> {
  const { rows } = await tx.query(
    `SELECT collection, record_id, data FROM pos_records
      WHERE tenant_id = $1 AND outlet_id = $2 AND deleted_at IS NULL ORDER BY position`,
    [scope.tenantId, scope.outletId],
  );
  const data = emptyShared() as unknown as Record<string, unknown>;
  for (const row of rows as Array<{ collection: string; record_id: string; data: unknown }>) {
    if (row.record_id === WHOLE) data[row.collection] = row.data;
    else (data[row.collection] as Record<string, unknown>)[row.record_id] = row.data;
  }
  return data as unknown as PosData;
}

interface Change { collection: string; id: string; value: unknown }

/** Unchanged parts keep the same object, so comparing references finds every change. */
function changesBetween(before: PosData, after: PosData): Change[] {
  const changes: Change[] = [];
  for (const collection of VALUE_COLLECTIONS) {
    if (before[collection] !== after[collection]) changes.push({ collection, id: WHOLE, value: after[collection] });
  }
  for (const collection of RECORD_COLLECTIONS) {
    const old = (before[collection] ?? {}) as Record<string, unknown>;
    const next = (after[collection] ?? {}) as Record<string, unknown>;
    if (old === next) continue;
    for (const id of new Set([...Object.keys(old), ...Object.keys(next)])) {
      if (old[id] !== next[id]) changes.push({ collection, id, value: next[id] });
    }
  }
  return changes;
}

export async function saveRecords(tx: Tx, scope: Scope, before: PosData, after: PosData): Promise<void> {
  for (const { collection, id, value } of changesBetween(before, after)) {
    if (value === undefined) {
      await tx.query(
        `UPDATE pos_records SET deleted_at = now()
          WHERE tenant_id = $1 AND outlet_id = $2 AND collection = $3 AND record_id = $4`,
        [scope.tenantId, scope.outletId, collection, id],
      );
    } else {
      await tx.query(
        `INSERT INTO pos_records (tenant_id, outlet_id, collection, record_id, data) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (tenant_id, outlet_id, collection, record_id) DO UPDATE SET data = excluded.data, deleted_at = NULL`,
        [scope.tenantId, scope.outletId, collection, id, JSON.stringify(value)],
      );
    }
  }
}
