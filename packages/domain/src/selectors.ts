import {
  computeOrderBill, displayStatus, isEcoOrder, upcomingReservation,
  type BillTotals, type Id, type OrderLine, type Paise, type Reservation, type RestaurantTable,
  type TableStatus,
} from '@hospos/shared';
import type { PosData } from './domain';

export function linesOf(d: PosData, orderId: Id): OrderLine[] {
  return Object.values(d.lines).filter((l) => l.orderId === orderId);
}

export function activeLines(d: PosData, orderId: Id): OrderLine[] {
  return linesOf(d, orderId).filter((l) => l.itemStatus !== 'CANCELLED');
}

export function orderTotals(d: PosData, orderId: Id): BillTotals {
  const order = d.orders[orderId];
  return computeOrderBill(order ? linesOf(d, orderId) : [], {
    billDiscount: order?.billDiscount ?? null,
    serviceChargeBps: order?.serviceChargeBps ?? 0,
    isDineIn: order?.orderSource === 'DINE_IN',
    taxScheme: order?.taxScheme ?? d.outlet.taxScheme,
    gstPaidByOperator: !!order && isEcoOrder(order.orderSource),
  });
}

/** Payments that count towards the bill. */
export function paymentsOf(d: PosData, orderId: Id) {
  return Object.values(d.payments).filter((p) => p.orderId === orderId && !p.reversedAt);
}

export function reversedPaymentsOf(d: PosData, orderId: Id) {
  return Object.values(d.payments).filter((p) => p.orderId === orderId && !!p.reversedAt);
}

export function paidPaise(d: PosData, orderId: Id): Paise {
  return paymentsOf(d, orderId).reduce((a, p) => a + p.amountPaise, 0);
}

const byNumber = (a: RestaurantTable, b: RestaurantTable) =>
  a.tableNumber.localeCompare(b.tableNumber, undefined, { numeric: true });

export function mergedChildren(d: PosData, tableId: Id): RestaurantTable[] {
  return Object.values(d.tables).filter((t) => t.mergedParentTableId === tableId);
}

/** Tables that are on the floor today. */
export function liveTables(d: PosData): RestaurantTable[] {
  return Object.values(d.tables).filter((t) => !t.isArchived);
}

/** "T4+T5" for a merged group, otherwise the table number. */
export function tableLabel(d: PosData, tableId: Id): string {
  const table = d.tables[tableId];
  if (!table) return '?';
  return [table, ...mergedChildren(d, tableId)].sort(byNumber).map((t) => t.tableNumber).join('+');
}

export interface TableViewModel {
  table: RestaurantTable;
  status: TableStatus;
  label: string;
  capacity: number;
  totalPaise: Paise | null;
  seatedAt: string | null;
  captain: string | null;
  reservation: Reservation | null;
  /** Set when this table is merged into another. */
  parentLabel: string | null;
}

export function tableViewModels(d: PosData, now: Date): TableViewModel[] {
  const reservations = Object.values(d.reservations);
  return liveTables(d).sort(byNumber).map((table) => {
    const children = mergedChildren(d, table.id);
    const waiter = table.assignedWaiterId ? d.staff[table.assignedWaiterId] : undefined;
    return {
      table,
      status: table.mergedParentTableId ? table.status : displayStatus(table, reservations, now),
      label: table.mergedParentTableId ? table.tableNumber : tableLabel(d, table.id),
      capacity: table.seatingCapacity + children.reduce((a, t) => a + t.seatingCapacity, 0),
      totalPaise: table.activeOrderId ? orderTotals(d, table.activeOrderId).grandTotalPaise : null,
      seatedAt: table.seatedAt,
      captain: waiter ? waiter.fullName.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() : null,
      reservation: upcomingReservation(table.id, reservations, now),
      parentLabel: table.mergedParentTableId ? tableLabel(d, table.mergedParentTableId) : null,
    };
  });
}
