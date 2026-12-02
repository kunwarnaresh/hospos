// The data a newly signed-up restaurant starts with.
import { defaultRolePermissions, type Id, type Outlet, type StaffMember } from '@hospos/shared';
import type { PosData } from './domain';
import { createDemoData } from './seed';

export interface StarterOptions {
  outlet: Outlet;
  owner: StaffMember;
  /** Include sample tables, categories and dishes to try and then edit. */
  sampleMenu: boolean;
}

const byId = <T extends { id: Id }>(records: T[]): Record<Id, T> => Object.fromEntries(records.map((r) => [r.id, r]));

/**
 * No orders, customers, stock or staff apart from the owner: everything a real
 * restaurant records has to come from the restaurant itself.
 */
export function createStarterData({ outlet, owner, sampleMenu }: StarterOptions): PosData {
  const sample = createDemoData();
  const outletId = outlet.id;
  const zones = Object.values(sample.zones).filter((z) => sampleMenu || z.zoneName === 'Main Dining')
    .map((z) => ({ ...z, outletId, priceMultiplier: sampleMenu ? z.priceMultiplier : 1 }));
  const zoneIds = new Set(zones.map((z) => z.id));
  const tables = Object.values(sample.tables)
    .filter((t) => zoneIds.has(t.zoneId) && (sampleMenu || ['T1', 'T2', 'T3', 'T4'].includes(t.tableNumber)))
    .map((t) => ({
      ...t, outletId, status: 'AVAILABLE' as const, activeOrderId: null, seatedAt: null,
      assignedWaiterId: null, mergedParentTableId: null, version: 1,
    }));
  const categories = sampleMenu ? Object.values(sample.categories).map((c) => ({ ...c, outletId })) : [];
  const items = sampleMenu ? Object.values(sample.items).map((i) => ({ ...i, outletId, isAvailable: true })) : [];

  return {
    deviceCode: 'T1', outlet, staff: { [owner.id]: owner }, currentStaffId: owner.id,
    rolePermissions: defaultRolePermissions(), settings: { requireSignIn: false },
    zones: byId(zones), tables: byId(tables), categories: byId(categories), items: byId(items),
    modifiers: sampleMenu ? structuredClone(sample.modifiers) : {},
    inventory: {}, recipe: [], suppliers: {}, purchaseOrders: {}, stockMovements: {}, orders: {}, lines: {}, kots: {}, payments: {}, splitPlans: {},
    reservations: {}, customers: {}, coupons: [], history: [], turnHistory: [], sequences: {},
    counterOrderId: null,
  };
}
