import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  allCommands, createDemoData, onOrder, purchaseOrderTotal, reorderSuggestions, upgradeSaved, type Commands,
} from '@hospos/domain';
import { hashPin } from '@hospos/shared';
import { usePos } from '@/store/posStore';

vi.useFakeTimers({ toFake: ['Date'] });
vi.setSystemTime(new Date('2026-11-30T08:00:00Z'));

beforeEach(() => usePos.setState({ data: createDemoData(), outbox: [] }));

const data = () => usePos.getState().data;
const stock = (sku: string) => Object.values(data().inventory).find((i) => i.sku === sku)!;
const supplier = (name: string) => Object.values(data().suppliers).find((s) => s.name === name)!;
const movements = () => Object.values(data().stockMovements);

function ok<K extends keyof Commands>(command: K, args: Parameters<Commands[K]>[1]): ReturnType<Commands[K]> {
  const result = usePos.getState().run(command, args);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}
function error<K extends keyof Commands>(command: K, args: Parameters<Commands[K]>[1]): string {
  const before = data();
  const result = usePos.getState().run(command, args);
  if (result.ok) throw new Error(`${command} unexpectedly succeeded`);
  expect(data()).toBe(before);
  return result.error;
}

function chickenOrder(quantity = 10, unitCostPaise = 30_000) {
  return ok('savePurchaseOrder', {
    supplierId: supplier('Fresh Farms Poultry').id, expectedDate: '2026-12-02', notes: '',
    lines: [{ inventoryItemId: stock('CHK').id, quantity, unitCostPaise }],
  });
}

describe('suppliers', () => {
  it('saves a supplier and refuses a duplicate name or bad GSTIN', () => {
    const id = ok('saveSupplier', {
      name: 'Metro Wholesale', contactName: 'Anil', phone: '98450 00000', email: 'orders@metro.example',
      gstin: '', address: 'Yeshwanthpur', leadTimeDays: 2,
    });
    expect(data().suppliers[id]).toMatchObject({ name: 'Metro Wholesale', isActive: true });
    const base = { contactName: '', phone: '', email: '', gstin: '', address: '', leadTimeDays: 1 };
    expect(error('saveSupplier', { ...base, name: 'metro wholesale' })).toMatch(/already a supplier/);
    expect(error('saveSupplier', { ...base, name: 'X', gstin: 'NOT-A-GSTIN' })).toMatch(/GSTIN/);
  });

  it('will not stop using a supplier with open orders', () => {
    expect(error('setSupplierActive', { id: supplier('Annapurna Dairy').id, isActive: false })).toMatch(/open purchase orders/);
    ok('setSupplierActive', { id: supplier('Coastal Seafood Traders').id, isActive: false });
    expect(supplier('Coastal Seafood Traders').isActive).toBe(false);
  });
});

describe('purchase orders', () => {
  it('numbers orders and keeps a draft editable until placed', () => {
    const id = chickenOrder();
    const po = data().purchaseOrders[id]!;
    expect(po).toMatchObject({ poNumber: 'PO-0002', status: 'DRAFT' });
    expect(purchaseOrderTotal(po)).toBe(300_000);
    ok('savePurchaseOrder', {
      id, supplierId: po.supplierId, expectedDate: null, notes: 'Cleaned',
      lines: [{ inventoryItemId: stock('CHK').id, quantity: 12, unitCostPaise: 30_000 }],
    });
    expect(data().purchaseOrders[id]!.lines[0]!.quantityOrdered).toBe(12);
    ok('placePurchaseOrder', { id });
    expect(data().purchaseOrders[id]!.status).toBe('ORDERED');
    expect(error('savePurchaseOrder', {
      id, supplierId: po.supplierId, expectedDate: null, notes: '', lines: [{ inventoryItemId: stock('CHK').id, quantity: 1, unitCostPaise: 1 }],
    })).toMatch(/can no longer be changed/);
  });

  it('refuses empty, zero or repeated lines', () => {
    const supplierId = supplier('Fresh Farms Poultry').id;
    const line = { inventoryItemId: stock('CHK').id, quantity: 1, unitCostPaise: 100 };
    expect(error('savePurchaseOrder', { supplierId, expectedDate: null, notes: '', lines: [] })).toMatch(/at least one/);
    expect(error('savePurchaseOrder', { supplierId, expectedDate: null, notes: '', lines: [{ ...line, quantity: 0 }] })).toMatch(/quantity/);
    expect(error('savePurchaseOrder', { supplierId, expectedDate: null, notes: '', lines: [line, line] })).toMatch(/twice/);
  });

  it('receives in parts, raising stock and averaging the cost', () => {
    const before = stock('CHK');
    const id = chickenOrder(10, 30_000);
    ok('placePurchaseOrder', { id });
    expect(onOrder(data(), before.id)).toBe(10);
    const lineId = data().purchaseOrders[id]!.lines[0]!.id;

    ok('receivePurchaseOrder', { id, invoiceRef: 'FF-881', lines: [{ lineId, quantity: 6, unitCostPaise: 30_000 }] });
    const after = stock('CHK');
    expect(after.currentStock).toBe(before.currentStock + 6);
    const expected = Math.round((before.currentStock * before.avgCostPerUnitPaise + 6 * 30_000) / (before.currentStock + 6));
    expect(after.avgCostPerUnitPaise).toBe(expected);
    expect(data().purchaseOrders[id]!.status).toBe('PARTLY_RECEIVED');
    expect(onOrder(data(), before.id)).toBe(4);
    expect(movements().find((m) => m.purchaseOrderId === id)).toMatchObject({
      kind: 'RECEIVED', quantityChange: 6, invoiceRef: 'FF-881', supplierId: supplier('Fresh Farms Poultry').id,
    });

    ok('receivePurchaseOrder', { id, invoiceRef: 'FF-889', lines: [{ lineId, quantity: 4, unitCostPaise: 30_000 }] });
    expect(data().purchaseOrders[id]!.status).toBe('RECEIVED');
    expect(error('receivePurchaseOrder', { id, invoiceRef: '', lines: [{ lineId, quantity: 1, unitCostPaise: 1 }] })).toMatch(/closed/);
  });

  it('cancels an order with nothing received and closes a part-received one short', () => {
    const a = chickenOrder();
    ok('closePurchaseOrder', { id: a, reason: 'Ordered by mistake' });
    expect(data().purchaseOrders[a]!.status).toBe('CANCELLED');

    const b = chickenOrder();
    ok('placePurchaseOrder', { id: b });
    ok('receivePurchaseOrder', { id: b, invoiceRef: '', lines: [{ lineId: data().purchaseOrders[b]!.lines[0]!.id, quantity: 3, unitCostPaise: 30_000 }] });
    ok('closePurchaseOrder', { id: b, reason: 'Supplier out of stock' });
    expect(data().purchaseOrders[b]).toMatchObject({ status: 'CLOSED', closeReason: 'Supplier out of stock' });
    expect(error('closePurchaseOrder', { id: b, reason: 'again' })).toMatch(/already closed/);
  });

  it('will not remove a stock item that is on an open order', () => {
    const id = stock('KUL').id;
    expect(error('removeInventory', { id })).toMatch(/PO-0001/);
  });
});

describe('stock changes without an order', () => {
  it('books a market purchase', () => {
    const before = stock('PNR').currentStock;
    ok('receiveStock', { supplierId: null, invoiceRef: '', lines: [{ inventoryItemId: stock('PNR').id, quantity: 2.5, unitCostPaise: 36_000 }] });
    expect(stock('PNR').currentStock).toBe(before + 2.5);
    expect(movements().at(-1)).toMatchObject({ kind: 'RECEIVED', supplierId: null });
  });

  it('records wastage with a reason and never below zero', () => {
    const prawns = stock('PRW');
    ok('adjustStock', { inventoryItemId: prawns.id, kind: 'WASTAGE', quantityChange: -0.2, reason: 'Spoiled' });
    expect(stock('PRW').currentStock).toBe(0.4);
    expect(error('adjustStock', { inventoryItemId: prawns.id, kind: 'WASTAGE', quantityChange: -5, reason: 'Spoiled' })).toMatch(/Not enough/);
    expect(error('adjustStock', { inventoryItemId: prawns.id, kind: 'WASTAGE', quantityChange: 1, reason: 'x' })).toMatch(/takes stock away/);
    expect(error('adjustStock', { inventoryItemId: prawns.id, kind: 'ADJUSTMENT', quantityChange: 1, reason: ' ' })).toMatch(/reason/);
  });

  it('sets counted stock and records only the differences', () => {
    const chicken = stock('CHK');
    const paneer = stock('PNR');
    ok('countStock', { counts: [{ inventoryItemId: chicken.id, counted: 15 }, { inventoryItemId: paneer.id, counted: paneer.currentStock }], note: 'Night count' });
    expect(stock('CHK').currentStock).toBe(15);
    expect(movements()).toHaveLength(1);
    expect(movements()[0]).toMatchObject({ kind: 'COUNT', quantityChange: Math.round((15 - chicken.currentStock) * 1000) / 1000, stockAfter: 15, reason: 'Night count' });
  });

  it('writes a typed stock quantity to the ledger', () => {
    const id = ok('saveInventory', { sku: 'OIL', name: 'Oil', unitOfMeasure: 'LITER', currentStock: 20, reorderLevel: 5, avgCostPerUnitPaise: 15_000 });
    expect(movements().find((m) => m.inventoryItemId === id)).toMatchObject({ kind: 'OPENING', quantityChange: 20 });
    ok('saveInventory', { id, sku: 'OIL', name: 'Oil', unitOfMeasure: 'LITER', currentStock: 18, reorderLevel: 5, avgCostPerUnitPaise: 15_000 });
    expect(movements().filter((m) => m.inventoryItemId === id).map((m) => m.kind)).toEqual(['OPENING', 'COUNT']);
  });
});

describe('reorder suggestions', () => {
  it('lists low items, less what is already on order', () => {
    const list = reorderSuggestions(data());
    const names = list.map((s) => s.item.sku);
    expect(names).toContain('PRW');
    // Kulfi: reorder at 10, none in stock, 40 already ordered.
    expect(names).not.toContain('KUL');
    expect(list.find((s) => s.item.sku === 'PRW')!.suggested).toBe(1.4);
  });
});

describe('access and saved data', () => {
  it('lets the inventory manager purchase but not a cashier', () => {
    const asha = Object.values(data().staff).find((s) => s.fullName === 'Asha Rao')!;
    usePos.setState({ data: { ...data(), currentStaffId: asha.id } });
    expect(error('receiveStock', { supplierId: null, invoiceRef: '', lines: [{ inventoryItemId: stock('PNR').id, quantity: 1, unitCostPaise: 1 }] })).toMatch(/not allowed/);
    const owner = Object.values(data().staff).find((s) => s.role === 'OWNER')!;
    usePos.setState({ data: { ...data(), currentStaffId: owner.id } });
    const id = ok('saveStaff', { fullName: 'Store Keeper', role: 'INVENTORY_MANAGER', pinSalt: 'sk', pinHash: hashPin('5678', 'sk') });
    usePos.setState({ data: { ...data(), currentStaffId: id } });
    ok('receiveStock', { supplierId: null, invoiceRef: '', lines: [{ inventoryItemId: stock('PNR').id, quantity: 1, unitCostPaise: 1 }] });
  });

  it('upgrades version 2 data with empty purchasing records', () => {
    const { suppliers: _s, purchaseOrders: _p, stockMovements: _m, ...old } = createDemoData();
    const upgraded = upgradeSaved({ data: old }, 2, () => 'x') as { data: ReturnType<typeof createDemoData> };
    expect(upgraded.data).toMatchObject({ suppliers: {}, purchaseOrders: {}, stockMovements: {} });
  });

  it('has a command for every purchasing action', () => {
    for (const c of ['saveSupplier', 'savePurchaseOrder', 'receivePurchaseOrder', 'receiveStock', 'adjustStock', 'countStock']) {
      expect(c in allCommands).toBe(true);
    }
  });
});
