import { describe, expect, it } from 'vitest';
import {
  bestFitTable, businessDate, displayStatus, estimateWaitMinutes, expectedTurnMinutes, financialYear,
  invoiceNumber, parseMoney, stockLevel, suggestUpsell, upiPaymentUri,
  type BasketHistory, type MenuItem, type Reservation, type RestaurantTable,
} from '../src';

const now = new Date('2026-11-28T13:00:00Z');
const inMinutes = (m: number) => new Date(now.getTime() + m * 60_000).toISOString();

const table = (id: string, capacity: number, over: Partial<RestaurantTable> = {}): RestaurantTable => ({
  id, outletId: 'o', zoneId: 'z', tableNumber: id, seatingCapacity: capacity, shape: 'SQUARE',
  posX: 0, posY: 0, widthPx: 100, heightPx: 100, rotationDeg: 0, status: 'AVAILABLE',
  mergedParentTableId: null, activeOrderId: null, seatedAt: null, assignedWaiterId: null, version: 1, ...over,
});

const booking = (id: string, tableId: string | null, at: string, partySize = 2): Reservation => ({
  id, outletId: 'o', customerId: null, guestName: id, guestPhone: '9000000000', partySize,
  reservationType: 'ADVANCE_BOOKING', reservationTime: at, durationMinutes: 90,
  assignedTableId: tableId, status: 'CONFIRMED', specialRequests: '', whatsappReminderSent: false,
});

describe('floor', () => {
  it('shows a table as reserved only inside the 45 minute window', () => {
    const t = table('T1', 4);
    expect(displayStatus(t, [booking('r', 'T1', inMinutes(30))], now)).toBe('RESERVED');
    expect(displayStatus(t, [booking('r', 'T1', inMinutes(60))], now)).toBe('AVAILABLE');
  });

  it('picks the smallest table that fits and avoids a conflicting booking', () => {
    const tables = [table('T6', 6), table('T2', 2), table('T4', 4)];
    expect(bestFitTable(tables, [], 3, now, { turnMinutes: 60 })?.id).toBe('T4');
    const held = [booking('r', 'T4', inMinutes(50), 4)];
    expect(bestFitTable(tables, held, 3, now, { turnMinutes: 60 })?.id).toBe('T6');
    expect(bestFitTable(tables, [], 9, now, { turnMinutes: 60 })).toBeNull();
  });

  it('queues walk-ins behind each other', () => {
    const tables = [table('T2', 2)];
    const queue = [
      { ...booking('first', null, inMinutes(-10)), reservationType: 'WALK_IN_WAITLIST' as const },
      { ...booking('second', null, inMinutes(-5)), reservationType: 'WALK_IN_WAITLIST' as const },
      { ...booking('huge', null, inMinutes(-1), 12), reservationType: 'WALK_IN_WAITLIST' as const },
    ];
    expect(estimateWaitMinutes(queue, tables, [], [], now)).toEqual({ first: 0, second: 50, huge: null });
  });

  it('quotes a wait that ends after a booking which starts before the table frees up', () => {
    const seated = table('T4', 4, { status: 'OCCUPIED', seatedAt: inMinutes(-25) });
    const party = { ...booking('walk', null, inMinutes(0), 4), reservationType: 'WALK_IN_WAITLIST' as const };
    const held = booking('held', 'T4', inMinutes(10), 4);
    expect(estimateWaitMinutes([party], [seated], [held], [], now)).toEqual({ walk: 100 });
  });

  it('ignores a booking that is already past its grace period', () => {
    const stale = booking('stale', 'T4', inMinutes(-20), 4);
    expect(bestFitTable([table('T4', 4)], [stale], 4, now, { turnMinutes: 60 })?.id).toBe('T4');
  });

  it('prefers history over the default turn time', () => {
    const history = [30, 32, 34, 36, 38].map((minutes) => ({ partySize: 2, minutes }));
    expect(expectedTurnMinutes(history, 2)).toBe(34);
    expect(expectedTurnMinutes([], 6)).toBe(85);
  });
});

describe('insights', () => {
  const history: BasketHistory[] = Array.from({ length: 100 }, (_, i) => ({
    customerId: null, itemIds: i < 78 ? ['curry', 'naan'] : ['curry', 'rice'],
  }));

  it('reports the observed co-order rate', () => {
    expect(suggestUpsell(history, ['curry'], () => true)).toMatchObject({ itemId: 'naan', coOrderRate: 0.78 });
  });

  it('skips unsellable items and items already in the cart', () => {
    expect(suggestUpsell(history, ['curry'], (id) => id !== 'naan')?.itemId).toBe('rice');
    expect(suggestUpsell(history, [], () => true)).toBeNull();
  });

  it('treats negative stock as sold out', () => {
    const item = { id: 'curry', isAvailable: true, outOfStockUntil: null } as MenuItem;
    const level = stockLevel(
      item,
      [{ id: 'r', menuItemId: 'curry', variantId: null, inventoryItemId: 'i', quantityRequired: 1, wastagePercent: 0 }],
      { i: { id: 'i', outletId: 'o', sku: 's', name: 'n', unitOfMeasure: 'PCS', currentStock: -2, reorderLevel: 0, avgCostPerUnitPaise: 0 } },
      now,
    );
    expect(level).toEqual({ servings: 0, isOut: true, isLow: false });
  });

  it('derives servings from the recipe including wastage', () => {
    const item = { id: 'curry', isAvailable: true, outOfStockUntil: null } as MenuItem;
    const level = stockLevel(
      item,
      [{ id: 'r', menuItemId: 'curry', variantId: null, inventoryItemId: 'i', quantityRequired: 0.2, wastagePercent: 10 }],
      { i: { id: 'i', outletId: 'o', sku: 's', name: 'n', unitOfMeasure: 'KG', currentStock: 0.66, reorderLevel: 0, avgCostPerUnitPaise: 0 } },
      now,
    );
    expect(level).toEqual({ servings: 3, isLow: true, isOut: false });
  });
});

describe('numbering, money and UPI', () => {
  it('uses the outlet timezone for the business date and financial year', () => {
    expect(businessDate('2026-03-31T20:00:00Z', 'Asia/Kolkata')).toBe('20260401');
    expect(financialYear('2026-03-31T20:00:00Z', 'Asia/Kolkata')).toBe('2627');
    expect(financialYear('2026-03-31T10:00:00Z', 'Asia/Kolkata')).toBe('2526');
  });

  it('enforces the 16 character invoice limit', () => {
    expect(invoiceNumber('T1', '2627', 42)).toBe('T1/2627/000042');
    expect(() => invoiceNumber('TERMINAL', '2627', 1)).toThrow(/16/);
  });

  it('parses money strictly', () => {
    expect([parseMoney('125.5'), parseMoney('0.05'), parseMoney('1.234'), parseMoney('-1')]).toEqual([12_550, 5, null, null]);
  });

  it('builds an amount-locked UPI link', () => {
    expect(upiPaymentUri({ vpa: 'shop@upi', payeeName: 'Spice & Co', amountPaise: 12_345, reference: 'R1' }))
      .toBe('upi://pay?pa=shop@upi&pn=Spice%20%26%20Co&am=123.45&cu=INR&tr=R1');
  });
});
