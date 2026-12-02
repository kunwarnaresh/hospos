// Brings data saved by an earlier version up to date, and checks restored backups.
import { defaultRolePermissions, hashPin, STAFF_ROLES, type Id, type StaffMember } from '@hospos/shared';
import { isActiveStaff } from './access';
import type { PosData } from './domain';
import { orderTotals, tableViewModels } from './selectors';

export const DATA_VERSION = 3;

/** The sample owner. The PIN is public, so it must be changed before real use. */
export const DEFAULT_OWNER = { fullName: 'Naveen Kumar', pin: '1234' };

export function staffWithPin(id: Id, fullName: string, role: StaffMember['role'], pin: string): StaffMember {
  const pinSalt = `demo-${id}`;
  return { id, fullName, role, pinSalt, pinHash: hashPin(pin, pinSalt) };
}

/**
 * Version 1 had no roles or sign-in. Its orders are kept; an owner is added and
 * signed in, because the staff saved then could not open the admin screens.
 * Version 2 had no suppliers, purchase orders or stock ledger.
 */
export function upgradeSaved(saved: unknown, version: number, newId: () => Id): unknown {
  if (version !== 1 && version !== 2) throw new Error(`Saved data version ${version} is not supported.`);
  const state = saved as { data?: Partial<PosData> } | null;
  const data = state?.data;
  if (!data || typeof data.staff !== 'object' || !data.staff) throw new Error('Saved data has an unexpected shape.');
  if (version === 1) {
    data.rolePermissions ??= defaultRolePermissions();
    data.settings ??= { requireSignIn: false };
    if (!Object.values(data.staff).some((s) => s.role === 'OWNER')) {
      const owner = staffWithPin(newId(), DEFAULT_OWNER.fullName, 'OWNER', DEFAULT_OWNER.pin);
      data.staff[owner.id] = owner;
      data.currentStaffId = owner.id;
    }
  }
  data.suppliers ??= {};
  data.purchaseOrders ??= {};
  data.stockMovements ??= {};
  return state;
}

const kind = (v: unknown) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v);

/** True when every part of the saved data has the kind of value this version expects. */
export function hasShape(data: unknown, expected: PosData): data is PosData {
  const record = data as Record<string, unknown> | null;
  return !!record && Object.entries(expected)
    .every(([key, value]) => key === 'counterOrderId' || kind(record[key]) === kind(value));
}

/**
 * Deeper checks for a file chosen by a person. Returns what is wrong, or null.
 * A bad restore would otherwise leave the app unable to start.
 */
export function backupProblem(data: unknown, expected: PosData): string | null {
  if (!hasShape(data, expected)) return 'The file is not a HosPOS backup.';
  const collections = ['staff', 'zones', 'tables', 'categories', 'items', 'modifiers', 'inventory', 'orders', 'lines', 'customers', 'reservations', 'payments', 'kots', 'suppliers', 'purchaseOrders', 'stockMovements'] as const;
  for (const name of collections) {
    for (const [id, value] of Object.entries(data[name] as Record<string, { id?: unknown } | null>)) {
      if (value?.id !== id) return `The ${name} in the file are damaged.`;
    }
  }
  const text = (v: unknown) => typeof v === 'string';
  if (!Object.values(data.staff).every((s) => text(s.fullName) && STAFF_ROLES.includes(s.role))) return 'The staff in the file are damaged.';
  if (!STAFF_ROLES.every((r) => Array.isArray(data.rolePermissions[r]))) return 'The roles in the file are damaged.';
  if (!Object.values(data.staff).some((s) => s.role === 'OWNER' && isActiveStaff(s) && s.pinHash)) return 'The file has no owner who can sign in.';
  if (!Object.values(data.tables).every((t) => text(t.tableNumber) && data.zones[t.zoneId] !== undefined || t.isArchived)) return 'A table in the file has no zone.';
  if (!Object.values(data.items).every((i) => text(i.name) && text(i.itemCode) && Number.isInteger(i.basePricePaise) && !!data.categories[i.categoryId])) return 'A menu item in the file is damaged.';
  if (!Object.values(data.lines).every((l) => !!data.orders[l.orderId])) return 'An order line in the file has no order.';
  if (!data.coupons.every((c) => text(c?.code) && Number.isInteger(c.discount?.value))) return 'A coupon in the file is damaged.';
  try {
    tableViewModels(data, new Date());
    for (const id of Object.keys(data.orders)) orderTotals(data, id);
  } catch {
    return 'The orders in the file cannot be calculated.';
  }
  return null;
}
