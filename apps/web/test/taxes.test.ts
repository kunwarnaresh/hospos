import type { Id } from '@hospos/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { orderTotals, taxReport, type Commands, type TaxAmounts } from '@hospos/domain';
import { usePos } from '@/store/posStore';

vi.useFakeTimers({ toFake: ['Date'] });
vi.setSystemTime(new Date('2026-11-28T08:00:00Z'));

beforeEach(() => usePos.getState().resetDemo());

const data = () => usePos.getState().data;
const table = (number: string) => Object.values(data().tables).find((t) => t.tableNumber === number)!;
const item = (code: string) => Object.values(data().items).find((i) => i.itemCode === code)!;
const customer = () => Object.values(data().customers)[0]!;

function run<K extends keyof Commands>(command: K, args: Parameters<Commands[K]>[1]) {
  return usePos.getState().run(command, args);
}
function ok<K extends keyof Commands>(command: K, args: Parameters<Commands[K]>[1]): ReturnType<Commands[K]> {
  const result = run(command, args);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}
const add = (tableNumber: string, menuItemId: Id) => ok('addItem', { target: { tableId: table(tableNumber).id }, menuItemId });

const itemArgs = (over: Partial<Parameters<Commands['saveItem']>[1]> = {}) => {
  const base = item('101');
  return {
    categoryId: base.categoryId, itemCode: 'W1', name: 'Whisky 60 ml', description: '', dietaryType: 'VEGAN' as const,
    basePricePaise: 50_000, packagingChargePaise: 0, hsnCode: '2208', gstRateBps: 2000, isTaxInclusive: false,
    prepTimeMinutes: 0, isAvailable: true, isStateVat: true, ...over,
  };
};
const businessCustomer = () => ok('saveCustomer', {
  id: customer().id, name: customer().name, phone: customer().phone, email: '', dietaryPreferences: '',
  gstin: '27ABCDE1234F1Z5', address: '1 MG Road, Pune',
});

describe('GST rates', () => {
  it('allows only rates in force for GST items, and any rate for state VAT items', () => {
    const refused = run('saveItem', itemArgs({ isStateVat: false, gstRateBps: 1200 }));
    expect(refused.ok ? '' : refused.error).toMatch(/0, 0.25, 3, 5, 18 or 40/);
    expect(run('saveItem', itemArgs()).ok).toBe(true);
  });
});

describe('B2B invoices', () => {
  it('needs an address with a GSTIN, and fixes the buyer on the bill when it is printed', () => {
    const missing = run('saveCustomer', { name: 'Acme', phone: '9800000001', email: '', dietaryPreferences: '', gstin: '27ABCDE1234F1Z5' });
    expect(missing.ok ? '' : missing.error).toMatch(/address/);
    businessCustomer();
    const { orderId } = add('T1', item('101').id);
    ok('setCustomer', { orderId, customerId: customer().id });
    ok('printBill', { orderId });
    const buyer = { name: customer().name, gstin: '27ABCDE1234F1Z5', address: '1 MG Road, Pune' };
    expect(data().orders[orderId]!.buyer).toEqual(buyer);
    ok('saveCustomer', { id: customer().id, name: 'Renamed', phone: customer().phone, email: '', dietaryPreferences: '', gstin: '', address: '' });
    expect(data().orders[orderId]!.buyer).toEqual(buyer);
  });
});

describe('tax report', () => {
  it('adds up to the invoices, splits HSN codes exactly and lists B2B and cancelled invoices', () => {
    // The demo has bills of its own on the day it is loaded; these are made on a later day.
    vi.setSystemTime(new Date('2026-12-05T08:00:00Z'));
    const whisky = ok('saveItem', itemArgs());
    businessCustomer();
    // T1: a B2B bill with food on GST and whisky on VAT.
    const b2b = add('T1', item('101').id).orderId;
    add('T1', whisky);
    ok('setCustomer', { orderId: b2b, customerId: customer().id });
    ok('printBill', { orderId: b2b });
    // T2: a guest's bill with two HSN codes at different rates.
    const b2c = add('T2', item('101').id).orderId;
    add('T2', item('403').id);
    ok('printBill', { orderId: b2c });
    // T3: printed, reopened and cancelled, so its number counts as cancelled.
    const { orderId: gone, lineId } = add('T3', item('101').id);
    ok('printBill', { orderId: gone });
    ok('reopenBill', { orderId: gone });
    ok('voidLine', { lineId, reason: 'Guest left' });
    ok('cancelOrder', { orderId: gone, reason: 'Guest left' });

    const report = taxReport(data(), '20261205', '20261205');
    const sum = (rows: TaxAmounts[]) => rows.reduce((a, r) => a + r.taxablePaise + r.cgstPaise + r.sgstPaise + r.igstPaise + r.vatPaise, 0);
    expect(report.invoicePaise).toBe(orderTotals(data(), b2b).grandTotalPaise + orderTotals(data(), b2c).grandTotalPaise);
    expect(sum(report.rates) + report.roundOffPaise).toBe(report.invoicePaise);
    // The HSN summary covers GST sales only, to the paisa.
    expect(sum(report.hsn)).toBe(sum(report.rates.filter((r) => r.tax === 'GST')));
    expect(report.hsn.map((h) => h.hsnCode)).toEqual(['996331', '996331']);
    expect(report.rates.find((r) => r.tax === 'VAT')).toMatchObject({ sale: 'B2B', rateBps: 2000, vatPaise: 10_000 });
    expect(report.b2b.map((r) => [r.gstin, r.rateBps])).toEqual([['27ABCDE1234F1Z5', 500]]);
    expect(report.series).toEqual([expect.objectContaining({ issued: 3, cancelled: 1 })]);
    expect(taxReport(data(), '20261206', '20261210').series).toEqual([]);
  });
});
