// Drives the store with thousands of random operator actions, most of them
// nonsense, and checks after each one that the restaurant still adds up.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Commands } from '@hospos/domain';
import { COUNTER_SOURCES } from '@hospos/shared';
import { usePos } from '@/store/posStore';
import { activeLines, orderTotals, paidPaise } from '@hospos/domain';

vi.useFakeTimers({ toFake: ['Date'] });

// Set QA_SEEDS for a longer soak run, e.g. QA_SEEDS=500.
const SEEDS = Array.from({ length: Number(process.env.QA_SEEDS ?? 40) }, (_, i) => i + 1);
const STEPS = 250;
const CLOSED = new Set(['PAID', 'CANCELLED', 'VOIDED']);

beforeEach(() => {
  vi.setSystemTime(new Date('2026-11-28T08:00:00Z'));
  usePos.getState().resetDemo();
});

function mulberry(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomAction(random: () => number): [keyof Commands, unknown] {
  const d = usePos.getState().data;
  const pick = <T,>(list: T[]): T => list[Math.floor(random() * list.length)]!;
  const int = (max: number) => Math.floor(random() * max);
  const tables = Object.values(d.tables);
  const busy = tables.filter((t) => t.activeOrderId);
  const table = () => (busy.length && random() < 0.6 ? pick(busy) : pick(tables));
  const open = Object.values(d.orders).filter((o) => !CLOSED.has(o.status));
  const orderId = open.length ? pick(open).id : 'missing';
  const lines = Object.values(d.lines).filter((l) => !CLOSED.has(d.orders[l.orderId]!.status));
  const lineId = lines.length ? pick(lines).id : 'missing';
  const reservationId = pick(Object.keys(d.reservations));
  const item = pick(Object.values(d.items));
  const options = Object.values(d.modifiers).filter((m) => m.menuItemId === item.id);
  const target = random() < 0.2 ? { counter: 'TAKEAWAY' as const } : { tableId: table().id };
  const total = open.length ? orderTotals(d, orderId).grandTotalPaise : 0;
  const due = total - (open.length ? paidPaise(d, orderId) : 0);
  const discount = random() < 0.2 ? null
    : { type: pick(['PERCENT', 'FLAT'] as const), value: pick([1, 500, 5000, 10_000, 200_000]), reason: 'r' };

  const actions: Array<[keyof Commands, unknown]> = [
    ['addItem', { target, menuItemId: item.id, optionIds: options.filter((o) => o.isDefault).map((o) => o.id), quantity: 1 + int(3) }],
    ['changeQuantity', { lineId, delta: pick([-2, -1, 1, 2]) }],
    ['sendKot', { orderId }],
    // Master data edited while service is running.
    ['removeTable', { id: table().id }],
    ['saveTable', { id: random() < 0.5 ? table().id : undefined, tableNumber: pick(['T1', 'T9', 'N1', 'N2', 'N3']), seatingCapacity: 1 + int(8), shape: pick(['SQUARE', 'ROUND', 'RECTANGLE'] as const), zoneId: pick(Object.keys(d.zones)) }],
    ['removeZone', { id: pick(Object.keys(d.zones)) }],
    ['removeItem', { id: random() < 0.1 ? item.id : 'missing' }],
    ['setItemAvailability', { id: item.id, isAvailable: random() < 0.8 }],
    ['removeModifier', { id: random() < 0.1 ? pick(Object.keys(d.modifiers)) ?? 'missing' : 'missing' }],
    ['removeInventory', { id: random() < 0.1 ? pick(Object.keys(d.inventory)) ?? 'missing' : 'missing' }],
    ['saveInventory', { id: pick([...Object.keys(d.inventory), undefined]), sku: pick(['CHK', 'PNR', 'NEW']), name: 'S', unitOfMeasure: 'KG', currentStock: int(20), reorderLevel: 1, avgCostPerUnitPaise: 0 }],
    ['removeCustomer', { id: pick(Object.keys(d.customers)) }],
    ['assignTable', { orderId: d.counterOrderId ?? orderId, tableId: table().id }],
    ['voidLine', { lineId, reason: 'r' }],
    ['setLineDiscount', { lineId, discount: discount && { type: discount.type, value: discount.value } }],
    ['setBillDiscount', { orderId, discount }],
    ['applyCoupon', { orderId, code: pick(['WELCOME10', 'FLAT100']) }],
    ['setPax', { orderId, paxCount: int(8) }],
    ['setOrderType', { orderId, source: pick([...COUNTER_SOURCES]) }],
    ['printBill', { orderId }],
    ['reopenBill', { orderId }],
    ['setSplitPlan', { orderId, amounts: random() < 0.2 ? null : [Math.floor(total / 2), total - Math.floor(total / 2)] }],
    ['recordPayment', { orderId, method: 'CASH', amountPaise: random() < 0.6 ? due : int(total + 100), splitBillIndex: 1 + int(3) }],
    ['recordPayment', { orderId, method: 'CASH', amountPaise: Math.ceil(due / 2), splitBillIndex: 1 + int(2) }],
    ['cancelOrder', { orderId, reason: 'r' }],
    ['reversePayment', { paymentId: pick([...Object.keys(d.payments), 'missing']), reason: 'r' }],
    ['markClean', { tableId: table().id }],
    ['mergeTables', { sourceId: table().id, targetId: table().id }],
    ['unmergeTables', { parentId: table().id }],
    ['transferOrder', { fromId: table().id, toId: pick(tables).id }],
    ['createReservation', { type: pick(['WALK_IN_WAITLIST', 'ADVANCE_BOOKING'] as const), guestName: 'G', guestPhone: '9000000009', partySize: 1 + int(8), reservationTime: new Date(Date.now() + int(300) * 60_000).toISOString(), assignedTableId: random() < 0.7 ? pick(tables).id : null }],
    ['setReservationStatus', { reservationId, status: pick(['CONFIRMED', 'NO_SHOW', 'CANCELLED'] as const) }],
    ['seatReservation', { reservationId, tableId: random() < 0.5 ? pick(tables).id : undefined }],
  ];
  return pick(actions);
}

/** Returns a description of everything inconsistent in the current state. */
function problems(): string[] {
  const d = usePos.getState().data;
  const out: string[] = [];
  const tables = Object.values(d.tables);
  for (const t of tables) {
    const order = t.activeOrderId ? d.orders[t.activeOrderId] : undefined;
    if (t.activeOrderId && (!order || CLOSED.has(order.status) || order.tableId !== t.id)) out.push(`${t.tableNumber} points at a bad order`);
    if (t.mergedParentTableId) {
      const parent = d.tables[t.mergedParentTableId];
      if (t.activeOrderId) out.push(`merged ${t.tableNumber} holds an order`);
      if (!parent || parent.mergedParentTableId) out.push(`${t.tableNumber} has a bad parent`);
      else if (parent.status !== t.status) out.push(`${t.tableNumber} is ${t.status} but its group is ${parent.status}`);
    } else if (!t.activeOrderId && !['AVAILABLE', 'DIRTY_CLEANING'].includes(t.status)) {
      out.push(`${t.tableNumber} is ${t.status} with no order`);
    }
  }
  for (const order of Object.values(d.orders)) {
    if (!CLOSED.has(order.status)) {
      if (order.tableId && d.tables[order.tableId]?.activeOrderId !== order.id) out.push(`open order ${order.offlineRef} is orphaned`);
      if (!order.tableId && d.counterOrderId !== order.id) out.push(`counter order ${order.offlineRef} is unreachable`);
      const total = orderTotals(d, order.id).grandTotalPaise;
      if (paidPaise(d, order.id) > total) out.push(`${order.offlineRef} is overpaid`);
      if (order.status === 'BILLED' && activeLines(d, order.id).some((l) => l.itemStatus === 'PENDING_KOT')) out.push(`billed ${order.offlineRef} has unsent items`);
    }
    if (order.status === 'PAID' && paidPaise(d, order.id) !== orderTotals(d, order.id).grandTotalPaise) out.push(`paid ${order.offlineRef} does not balance`);
  }
  for (const line of Object.values(d.lines)) {
    if (!d.orders[line.orderId]) out.push('line without order');
    if (line.quantity < 1) out.push('line with no quantity');
  }
  for (const t of Object.values(d.tables)) {
    if (!t.isArchived) continue;
    if (t.activeOrderId || t.mergedParentTableId || tables.some((o) => o.mergedParentTableId === t.id)) out.push(`removed ${t.tableNumber} is still in use`);
  }
  const numbers = tables.filter((t) => !t.isArchived).map((t) => t.tableNumber);
  if (new Set(numbers).size !== numbers.length) out.push('two tables share a number');
  if (tables.some((t) => !t.isArchived && !d.zones[t.zoneId])) out.push('a table has no zone');
  for (const stock of Object.values(d.inventory)) if (stock.currentStock < 0) out.push(`${stock.name} is negative`);
  for (const r of Object.values(d.reservations)) {
    if (r.status !== 'SEATED') continue;
    // A seating may point at a joined table; the group's order lives on its main table.
    const at = r.assignedTableId ? d.tables[r.assignedTableId] : undefined;
    const main = at?.mergedParentTableId ? d.tables[at.mergedParentTableId] : at;
    if (!main?.activeOrderId) out.push(`${r.guestName} is seated at an empty table`);
  }
  const invoices = Object.values(d.orders).map((o) => o.invoiceNumber).filter(Boolean);
  if (new Set(invoices).size !== invoices.length) out.push('duplicate invoice number');
  return out;
}

describe('random operator sessions', () => {
  it.each(SEEDS)('stays consistent (seed %i)', (seed) => {
    const random = mulberry(seed);
    const log: string[] = [];
    for (let step = 0; step < STEPS; step += 1) {
      vi.setSystemTime(new Date(Date.now() + Math.floor(random() * 90_000)));
      const [command, args] = randomAction(random);
      const result = usePos.getState().run(command, args as never);
      if (result.ok) log.push(`${step} ${command} ${JSON.stringify(args)}`);
      const found = problems();
      expect(found, `after:\n${log.slice(-6).join('\n')}`).toEqual([]);
    }
  });
});
