import type { Id, RestaurantTable } from '@hospos/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildReports, orderTotals, reportCsv, reportTotals, type Commands } from '@hospos/domain';
import { usePos } from '@/store/posStore';

vi.useFakeTimers({ toFake: ['Date'] });
vi.setSystemTime(new Date('2026-11-28T08:00:00Z'));

beforeEach(() => usePos.getState().resetDemo());

const data = () => usePos.getState().data;
const table = (n: string): RestaurantTable => Object.values(data().tables).find((t) => t.tableNumber === n)!;
const item = (code: string) => Object.values(data().items).find((i) => i.itemCode === code)!;
const defaults = (code: string) =>
  Object.values(data().modifiers).filter((m) => m.menuItemId === item(code).id && m.isDefault).map((m) => m.id);
function ok<K extends keyof Commands>(command: K, args: Parameters<Commands[K]>[1]): ReturnType<Commands[K]> {
  const result = usePos.getState().run(command, args);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}
const add = (n: string, code: string, quantity = 1) =>
  ok('addItem', { target: { tableId: table(n).id }, menuItemId: item(code).id, optionIds: defaults(code), quantity });
function sell(n: string, code: string, quantity: number): Id {
  const { orderId } = add(n, code, quantity);
  ok('sendKot', { orderId });
  ok('printBill', { orderId });
  ok('recordPayment', { orderId, method: 'CASH', amountPaise: orderTotals(data(), orderId).grandTotalPaise });
  return orderId;
}
const today = { from: '20261128', to: '20261128' };
const report = (id: string, range = today) => buildReports(data(), range).find((r) => r.id === id)!;

describe('reports', () => {
  it('adds up settled bills, items and payments, and ignores other days', () => {
    const before = reportTotals(report('daily'));
    const cashBefore = Number(report('payments').rows.find((r) => r.method === 'Cash')?.amount ?? 0);
    const qty101 = () => Number(report('items').rows.find((r) => r.code === '101')?.qty ?? 0);
    const qtyBefore = qty101();
    const a = sell('T1', '101', 2);
    const b = sell('T2', '101', 1);
    const grand = orderTotals(data(), a).grandTotalPaise + orderTotals(data(), b).grandTotalPaise;

    const after = reportTotals(report('daily'))!;
    expect(Number(after.bills) - Number(before?.bills ?? 0)).toBe(2);
    expect(Number(after.total) - Number(before?.total ?? 0)).toBe(grand);
    expect(qty101() - qtyBefore).toBeGreaterThanOrEqual(3);
    expect(report('items').rows.reduce((n, r) => n + Number(r.share), 0)).toBeCloseTo(100, 0);
    expect(Number(report('payments').rows.find((r) => r.method === 'Cash')!.amount) - cashBefore).toBe(grand);
    expect(report('tables').rows.map((r) => r.table)).toEqual(expect.arrayContaining(['T1', 'T2']));
    expect(report('daily', { from: '20200101', to: '20200101' }).rows).toEqual([]);
  });

  it('the demo comes with a week of settled bills', () => {
    const week = buildReports(data(), { from: '20261122', to: '20261128' });
    const daily = week.find((r) => r.id === 'daily')!;
    expect(daily.rows.length).toBeGreaterThanOrEqual(6);
    expect(week.find((r) => r.id === 'foodcost')!.rows.some((r) => Number(r.cost) > 0)).toBe(true);
    expect(week.find((r) => r.id === 'voids')!.rows.length).toBeGreaterThan(0);
    expect(week.find((r) => r.id === 'cancelled')!.rows.length).toBeGreaterThan(0);
  });

  it('lists cancellations and voids, and leaves open bills out of sales', () => {
    const { orderId, lineId } = add('T3', '101', 1);
    ok('sendKot', { orderId });
    ok('voidLine', { lineId, reason: 'Guest changed mind' });
    const bills = () => Number(reportTotals(report('daily'))?.bills ?? 0);
    const billsBefore = bills();
    add('T4', '101');
    expect(report('voids').rows.at(-1)).toMatchObject({ qty: 1, reason: 'Guest changed mind' });
    expect(bills()).toBe(billsBefore);
  });

  it('writes CSV with rupees, a total row and formula-safe text', () => {
    const csv = reportCsv({
      id: 'x', group: 'g', title: 't', hint: '',
      columns: [{ key: 'name', header: 'Name', kind: 'text' }, { key: 'amt', header: 'Amount', kind: 'money', sum: true }],
      rows: [{ name: '=cmd', amt: 12_345 }, { name: 'Tea, "hot"', amt: 55 }],
    });
    expect(csv.split('\r\n')).toEqual(['"Name","Amount"', `"'=cmd","123.45"`, '"Tea, ""hot""","0.55"', '"Total","124.00"']);
  });
});
