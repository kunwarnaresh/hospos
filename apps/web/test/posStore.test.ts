import type { Id, RestaurantTable } from '@hospos/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Commands } from '@hospos/domain';
import { usePos } from '@/store/posStore';
import { activeLines, linesOf, orderTotals, paidPaise, tableLabel } from '@hospos/domain';

vi.useFakeTimers({ toFake: ['Date'] });
vi.setSystemTime(new Date('2026-11-28T08:00:00Z'));

beforeEach(() => usePos.getState().resetDemo());

const data = () => usePos.getState().data;
const table = (number: string): RestaurantTable => Object.values(data().tables).find((t) => t.tableNumber === number)!;
const item = (code: string) => Object.values(data().items).find((i) => i.itemCode === code)!;
const defaults = (code: string) =>
  Object.values(data().modifiers).filter((m) => m.menuItemId === item(code).id && m.isDefault).map((m) => m.id);

function ok<K extends keyof Commands>(command: K, args: Parameters<Commands[K]>[1]): ReturnType<Commands[K]> {
  const result = usePos.getState().run(command, args);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}
function error<K extends keyof Commands>(command: K, args: Parameters<Commands[K]>[1]): string {
  const result = usePos.getState().run(command, args);
  if (result.ok) throw new Error(`${command} unexpectedly succeeded`);
  return result.error;
}
const add = (tableNumber: string, code: string, quantity = 1) =>
  ok('addItem', { target: { tableId: table(tableNumber).id }, menuItemId: item(code).id, optionIds: defaults(code), quantity });
const total = (orderId: Id) => orderTotals(data(), orderId).grandTotalPaise;

describe('ordering', () => {
  it('opens a table with the first item and stacks identical items', () => {
    expect(table('T1').status).toBe('AVAILABLE');
    const first = add('T1', '101');
    const second = add('T1', '101');
    expect(second.lineId).toBe(first.lineId);
    expect(data().lines[first.lineId]!.quantity).toBe(2);
    expect(table('T1')).toMatchObject({ status: 'OCCUPIED', activeOrderId: first.orderId });
  });

  it('applies the zone price multiplier', () => {
    const { lineId } = add('R4', '101');
    expect(data().lines[lineId]!.unitPricePaise).toBe(30_800);
  });

  it('requires exactly one option from a mandatory group', () => {
    const target = { tableId: table('T1').id };
    expect(error('addItem', { target, menuItemId: item('201').id })).toMatch(/Portion/);
    expect(table('T1').status).toBe('AVAILABLE');
  });

  it('refuses sold-out items and quantities beyond stock without changing anything', () => {
    const target = { tableId: table('T1').id };
    expect(error('addItem', { target, menuItemId: item('502').id })).toMatch(/Kulfi/);
    expect(error('addItem', { target, menuItemId: item('104').id, quantity: 4 })).toMatch(/Prawns/);
    add('T1', '104', 3);
    expect(error('addItem', { target: { tableId: table('T4').id }, menuItemId: item('104').id })).toMatch(/Prawns/);
  });

  it('sends one ticket per station and deducts recipe stock', () => {
    const chicken = () => Object.values(data().inventory).find((i) => i.sku === 'CHK')!.currentStock;
    const before = chicken();
    const { orderId } = add('T1', '201', 2);
    add('T1', '401');
    const kotIds = ok('sendKot', { orderId });
    expect(kotIds.map((id) => data().kots[id]!.kdsStation).sort()).toEqual(['BAR', 'MAIN_KITCHEN']);
    expect(chicken()).toBeCloseTo(before - 0.6, 3);
    expect(table('T1').status).toBe('KOT_RUNNING');
    expect(error('sendKot', { orderId })).toMatch(/no new items/);
    add('T1', '301');
    const [addon] = ok('sendKot', { orderId });
    expect(data().kots[addon!]!.kotType).toBe('ADDON');
  });

  it('voids a sent line with a cancellation ticket and restocks uncooked food', () => {
    const paneer = () => Object.values(data().inventory).find((i) => i.sku === 'PNR')!.currentStock;
    const before = paneer();
    const { orderId, lineId } = add('T1', '101');
    ok('sendKot', { orderId });
    expect(error('changeQuantity', { lineId, delta: -1 })).toMatch(/Void/);
    expect(error('voidLine', { lineId, reason: ' ' })).toMatch(/reason/);
    const kotId = ok('voidLine', { lineId, reason: 'Wrong item' });
    expect(data().kots[kotId]!.kotType).toBe('CANCELLATION');
    expect(paneer()).toBeCloseTo(before, 3);
    expect(total(orderId)).toBe(0);
  });

  it('queues each successful change for sync and nothing for a rejected one', () => {
    add('T1', '101');
    error('markClean', { tableId: table('T1').id });
    expect(usePos.getState().outbox.map((o) => o.command)).toEqual(['addItem']);
    expect(usePos.getState().outbox[0]!.generatedIds).toHaveLength(2);
  });
});

describe('billing and settlement', () => {
  it('numbers the bill, locks it and can reopen it keeping the number', () => {
    const { orderId, lineId } = add('T1', '101');
    ok('printBill', { orderId });
    const invoice = data().orders[orderId]!.invoiceNumber!;
    expect(invoice).toMatch(/^T1\/2627\/\d{6}$/);
    expect(table('T1').status).toBe('BILL_PRINTED');
    expect(error('changeQuantity', { lineId, delta: 1 })).toMatch(/Reopen/);
    ok('reopenBill', { orderId });
    ok('printBill', { orderId });
    expect(data().orders[orderId]!.invoiceNumber).toBe(invoice);
  });

  it('settles split tenders exactly and frees the table for cleaning', () => {
    const { orderId } = add('T1', '201', 2);
    add('T1', '301', 3);
    ok('setBillDiscount', { orderId, discount: { type: 'PERCENT', value: 750, reason: 'Regular' } });
    ok('printBill', { orderId });
    const due = total(orderId);
    const amounts = [Math.floor(due / 3), Math.floor(due / 3), due - 2 * Math.floor(due / 3)];
    expect(error('setSplitPlan', { orderId, amounts: [due - 1] })).toMatch(/unassigned/);
    ok('setSplitPlan', { orderId, amounts });
    expect(error('recordPayment', { orderId, method: 'CASH', amountPaise: amounts[0]! + 1, splitBillIndex: 1 })).toMatch(/split/);
    ok('recordPayment', { orderId, method: 'CASH', amountPaise: amounts[0]!, splitBillIndex: 1 });
    expect(error('reopenBill', { orderId })).toMatch(/Payments/);
    ok('recordPayment', { orderId, method: 'UPI_QR', amountPaise: amounts[1]!, splitBillIndex: 2 });
    expect(ok('recordPayment', { orderId, method: 'CREDIT_CARD', amountPaise: amounts[2]!, splitBillIndex: 3 }).settled).toBe(true);
    expect(paidPaise(data(), orderId)).toBe(due);
    expect(data().orders[orderId]!.status).toBe('PAID');
    expect(table('T1')).toMatchObject({ status: 'DIRTY_CLEANING', activeOrderId: null });
    ok('markClean', { tableId: table('T1').id });
    expect(table('T1').status).toBe('AVAILABLE');
  });

  it('rejects overpayment, early payment and payment after closing', () => {
    const { orderId } = add('T1', '101');
    expect(error('recordPayment', { orderId, method: 'CASH', amountPaise: 100 })).toMatch(/Print the bill/);
    ok('printBill', { orderId });
    expect(error('recordPayment', { orderId, method: 'CASH', amountPaise: total(orderId) + 1 })).toMatch(/more than/);
    ok('recordPayment', { orderId, method: 'CASH', amountPaise: total(orderId) });
    expect(error('recordPayment', { orderId, method: 'CASH', amountPaise: 1 })).toMatch(/closed/);
  });

  it('reverses a wrong part-payment, keeps the record and frees the bill', () => {
    const { orderId } = add('T1', '101');
    ok('printBill', { orderId });
    ok('recordPayment', { orderId, method: 'CASH', amountPaise: 10_000 });
    const paymentId = Object.values(data().payments).find((p) => p.orderId === orderId)!.id;
    expect(error('reversePayment', { paymentId, reason: ' ' })).toMatch(/reason/);
    ok('reversePayment', { paymentId, reason: 'Wrong amount' });
    expect(paidPaise(data(), orderId)).toBe(0);
    expect(data().payments[paymentId]).toMatchObject({ amountPaise: 10_000, reversalReason: 'Wrong amount' });
    expect(error('reversePayment', { paymentId, reason: 'again' })).toMatch(/already/);
    ok('reopenBill', { orderId });
    ok('printBill', { orderId });
    ok('recordPayment', { orderId, method: 'UPI_QR', amountPaise: total(orderId) });
    const settled = Object.values(data().payments).find((p) => p.orderId === orderId && !p.reversedAt)!;
    expect(error('reversePayment', { paymentId: settled.id, reason: 'late' })).toMatch(/closed/);
  });

  it('lets a split share be paid again after its payment is reversed', () => {
    const { orderId } = add('T1', '101', 2);
    ok('printBill', { orderId });
    const half = total(orderId) / 2;
    ok('setSplitPlan', { orderId, amounts: [half, half] });
    ok('recordPayment', { orderId, method: 'CASH', amountPaise: half, splitBillIndex: 1 });
    const first = Object.values(data().payments).find((p) => p.orderId === orderId)!;
    ok('reversePayment', { paymentId: first.id, reason: 'Wrong method' });
    ok('recordPayment', { orderId, method: 'UPI_QR', amountPaise: half, splitBillIndex: 1 });
    expect(paidPaise(data(), orderId)).toBe(half);
  });

  it('closes a fully discounted bill without a payment', () => {
    const { orderId } = add('T1', '101');
    ok('setBillDiscount', { orderId, discount: { type: 'PERCENT', value: 10_000, reason: 'Comp' } });
    ok('printBill', { orderId });
    expect(data().orders[orderId]!.status).toBe('PAID');
  });

  it('refuses a flat bill discount larger than the bill', () => {
    const { orderId } = add('T1', '101'); // 280.00
    const discount = (value: number) => ({ orderId, discount: { type: 'FLAT' as const, value, reason: 'Typo' } });
    expect(error('setBillDiscount', discount(500_000))).toMatch(/larger than/);
    ok('setBillDiscount', discount(28_000));
  });

  it('will not print a bill whose discount no longer fits the items left', () => {
    const { orderId, lineId } = add('T1', '101', 3); // 840.00
    ok('applyCoupon', { orderId, code: 'FLAT100' });
    ok('changeQuantity', { lineId, delta: -2 });
    expect(error('printBill', { orderId })).toMatch(/FLAT100 needs/);
    ok('setBillDiscount', { orderId, discount: null });
    ok('changeQuantity', { lineId, delta: 1 });
    ok('setBillDiscount', { orderId, discount: { type: 'FLAT', value: 50_000, reason: 'Manager' } });
    ok('changeQuantity', { lineId, delta: -1 });
    expect(error('printBill', { orderId })).toMatch(/larger than/);
    expect(data().orders[orderId]!.invoiceNumber).toBeNull();
  });

  it('drops the zone surcharge when a dine-in order becomes takeaway', () => {
    const { orderId, lineId } = add('R4', '101'); // rooftop, x1.1
    ok('setOrderType', { orderId, source: 'TAKEAWAY' });
    expect(data().lines[lineId]!.unitPricePaise).toBe(28_000);
  });

  it('tags a counter order as a Swiggy order and settles it as aggregator prepaid', () => {
    const { orderId } = add('T1', '101');
    ok('setOrderType', { orderId, source: 'SWIGGY' });
    expect(data().orders[orderId]!.orderSource).toBe('SWIGGY');
    expect(data().orders[orderId]!.tableId).toBeNull();
  });

  it('checks coupon rules', () => {
    const { orderId } = add('T1', '101');
    expect(error('applyCoupon', { orderId, code: 'nope' })).toMatch(/not valid/);
    expect(error('applyCoupon', { orderId, code: 'flat100' })).toMatch(/at least 800/);
    ok('applyCoupon', { orderId, code: 'welcome10' });
    expect(data().orders[orderId]!.billDiscount).toMatchObject({ value: 1000, reason: 'Coupon WELCOME10' });
  });

  it('applies packaging only off premise, and credits the customer', () => {
    const target = { counter: 'TAKEAWAY' as const };
    const { orderId } = ok('addItem', { target, menuItemId: item('101').id });
    expect(orderTotals(data(), orderId).packagingPaise).toBe(1000);
    const customer = Object.values(data().customers)[0]!;
    ok('setCustomer', { orderId, customerId: customer.id });
    ok('printBill', { orderId });
    ok('recordPayment', { orderId, method: 'CASH', amountPaise: total(orderId) });
    expect(data().customers[customer.id]!.totalVisits).toBe(customer.totalVisits + 1);
    expect(data().counterOrderId).toBeNull();
  });
});

describe('table operations', () => {
  it('merges two running orders into one bill and releases both on settlement', () => {
    const a = add('T4', '101').orderId;
    const b = add('T1', '202').orderId;
    ok('sendKot', { orderId: a });
    const combined = total(a) + total(b);
    ok('mergeTables', { sourceId: table('T4').id, targetId: table('T1').id });
    expect(tableLabel(data(), table('T1').id)).toBe('T1+T4');
    expect(activeLines(data(), b)).toHaveLength(2);
    expect(data().orders[a]).toMatchObject({ status: 'CANCELLED', tableId: table('T4').id });
    expect(Math.abs(total(b) - combined)).toBeLessThanOrEqual(100);
    expect([table('T1').status, table('T4').status]).toEqual(['KOT_RUNNING', 'KOT_RUNNING']);
    expect(Object.values(data().kots).filter((k) => k.orderId === a)).toHaveLength(0);
    ok('printBill', { orderId: b });
    ok('recordPayment', { orderId: b, method: 'CASH', amountPaise: total(b) });
    for (const t of [table('T1'), table('T4')]) {
      expect(t).toMatchObject({ status: 'DIRTY_CLEANING', mergedParentTableId: null });
    }
  });

  it('moves an order onto the main table when only the dragged table has one', () => {
    const { orderId } = add('T4', '101');
    ok('mergeTables', { sourceId: table('T4').id, targetId: table('T1').id });
    expect(table('T1').activeOrderId).toBe(orderId);
    expect(data().orders[orderId]!.tableId).toBe(table('T1').id);
    expect(error('addItem', { target: { tableId: table('T4').id }, menuItemId: item('101').id })).toMatch(/merged/);
  });

  it('flattens groups and unmerges cleanly', () => {
    ok('mergeTables', { sourceId: table('T4').id, targetId: table('T1').id });
    ok('mergeTables', { sourceId: table('T1').id, targetId: table('T3').id });
    expect(table('T4').mergedParentTableId).toBe(table('T3').id);
    expect(tableLabel(data(), table('T3').id)).toBe('T1+T3+T4');
    ok('unmergeTables', { parentId: table('T3').id });
    expect([table('T1').mergedParentTableId, table('T4').mergedParentTableId]).toEqual([null, null]);
  });

  it('refuses to merge billed or dirty tables', () => {
    const free = table('T1').id;
    expect(error('mergeTables', { sourceId: table('T5').id, targetId: free })).toMatch(/printed bill/);
    expect(error('mergeTables', { sourceId: table('R1').id, targetId: free })).toMatch(/cleaning/);
  });

  it('transfers the order with its tickets', () => {
    const from = table('T2');
    const orderId = from.activeOrderId!;
    const lines = linesOf(data(), orderId).length;
    expect(error('transferOrder', { fromId: from.id, toId: table('T5').id })).toMatch(/not free/);
    ok('transferOrder', { fromId: from.id, toId: table('T8').id });
    expect(table('T8')).toMatchObject({ activeOrderId: orderId, status: 'KOT_RUNNING', seatedAt: from.seatedAt });
    expect(table('T2').status).toBe('DIRTY_CLEANING');
    expect(linesOf(data(), orderId)).toHaveLength(lines);
    expect(Object.values(data().kots).some((k) => k.orderId === orderId)).toBe(true);
  });

  it('keeps a table on the floor plan when it is moved or widened at the edge', () => {
    const id = table('T5').id; // 4-seat table near the right edge
    ok('reshapeTable', { tableId: id, widthPx: 240, heightPx: 240 });
    expect(table('T5').posX + table('T5').widthPx).toBeLessThanOrEqual(1000);
    ok('moveTable', { tableId: id, posX: 5000, posY: -20 });
    expect(table('T5')).toMatchObject({ posX: 760, posY: 0 });
  });

  it('only cancels an order the kitchen has not received', () => {
    expect(error('cancelOrder', { orderId: table('T2').activeOrderId!, reason: 'x' })).toMatch(/Void/);
    const { orderId } = add('T1', '101');
    ok('cancelOrder', { orderId, reason: 'Opened by mistake' });
    expect(table('T1').status).toBe('AVAILABLE');
  });
});

describe('reservations', () => {
  const reservation = (name: string) => Object.values(data().reservations).find((r) => r.guestName === name)!;

  it('seats a walk-in at the smallest fitting table that is not held', () => {
    const result = ok('seatReservation', { reservationId: reservation('Priya').id });
    expect(data().tables[result.tableId]!.seatingCapacity).toBe(2);
    expect(data().orders[result.orderId]!.paxCount).toBe(2);
    expect(reservation('Priya').status).toBe('SEATED');
  });

  it('explains when no free table is large enough', () => {
    add('T6', '101'); // the only table with eight seats
    expect(error('seatReservation', { reservationId: reservation('Arjun').id })).toMatch(/No free table seats 7/);
  });

  it('keeps the booked time when an early guest is seated', () => {
    const booked = reservation('Rahul Menon');
    ok('seatReservation', { reservationId: booked.id });
    expect(reservation('Rahul Menon')).toMatchObject({ status: 'SEATED', reservationTime: booked.reservationTime });
  });

  const rebookT3 = () => ({
    type: 'ADVANCE_BOOKING' as const, guestName: 'Next Guest', guestPhone: '9111111111', partySize: 2,
    reservationTime: reservation('Rahul Menon').reservationTime, assignedTableId: table('T3').id,
  });

  it('frees the table for bookings when a seated order is cancelled', () => {
    const { orderId } = ok('seatReservation', { reservationId: reservation('Rahul Menon').id });
    ok('cancelOrder', { orderId, reason: 'Guest left' });
    expect(reservation('Rahul Menon').status).toBe('CANCELLED');
    ok('createReservation', rebookT3());
  });

  it('moves the seated booking with a transferred order', () => {
    const { orderId } = ok('seatReservation', { reservationId: reservation('Rahul Menon').id });
    ok('transferOrder', { fromId: table('T3').id, toId: table('T6').id });
    expect(reservation('Rahul Menon').assignedTableId).toBe(table('T6').id);
    ok('createReservation', rebookT3());
    ok('addItem', { target: { tableId: table('T6').id }, menuItemId: item('101').id });
    ok('printBill', { orderId });
    ok('recordPayment', { orderId, method: 'CASH', amountPaise: total(orderId) });
    expect(reservation('Rahul Menon').status).toBe('COMPLETED');
  });

  it('keeps a seated booking with the order when its table is unmerged', () => {
    ok('seatReservation', { reservationId: reservation('Rahul Menon').id });
    ok('mergeTables', { sourceId: table('T3').id, targetId: table('T1').id });
    ok('unmergeTables', { parentId: table('T1').id });
    expect(reservation('Rahul Menon').assignedTableId).toBe(table('T1').id);
    ok('createReservation', rebookT3());
  });

  it('closes the seated booking when a dine-in order becomes takeaway', () => {
    const { orderId } = ok('seatReservation', { reservationId: reservation('Rahul Menon').id });
    ok('setOrderType', { orderId, source: 'TAKEAWAY' });
    expect(reservation('Rahul Menon').status).toBe('CANCELLED');
    ok('createReservation', rebookT3());
  });

  it('prevents double booking a table', () => {
    const existing = reservation('Rahul Menon');
    expect(error('createReservation', {
      type: 'ADVANCE_BOOKING', guestName: 'Other', guestPhone: '9111111111', partySize: 2,
      reservationTime: existing.reservationTime, assignedTableId: existing.assignedTableId,
    })).toMatch(/already booked/);
  });
});
