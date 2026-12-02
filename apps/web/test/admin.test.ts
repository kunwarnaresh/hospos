import { defaultRolePermissions, hashPin, PERMISSIONS, type RestaurantTable, type StaffRole } from '@hospos/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { COMMAND_PERMISSIONS } from '@hospos/domain';
import { usePos } from '@/store/posStore';
import { allCommands, type Commands } from '@hospos/domain';
import { createDemoData } from '@hospos/domain';
import { liveTables, orderTotals } from '@hospos/domain';
import { backupProblem, upgradeSaved } from '@hospos/domain';

vi.useFakeTimers({ toFake: ['Date'] });
vi.setSystemTime(new Date('2026-11-30T08:00:00Z'));

beforeEach(() => usePos.setState({ data: createDemoData(), outbox: [] }));

const data = () => usePos.getState().data;
const find = <T,>(records: Record<string, T>, match: (r: T) => boolean): T => Object.values(records).find(match)!;
const staff = (name: string) => find(data().staff, (s) => s.fullName === name);
const table = (number: string): RestaurantTable => liveTables(data()).find((t) => t.tableNumber === number)!;
const item = (code: string) => find(data().items, (i) => i.itemCode === code && !i.isArchived);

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
const as = (name: string) => usePos.setState({ data: { ...data(), currentStaffId: staff(name).id } });
const hire = (fullName: string, role: StaffRole, pin = '4321') =>
  ok('saveStaff', { fullName, role, pinSalt: fullName, pinHash: hashPin(pin, fullName) });

const outlet = () => ({ ...data().outlet, deviceCode: data().deviceCode });
const newItem = () => ({
  categoryId: item('101').categoryId, itemCode: '999', name: 'Test Dish', description: '', dietaryType: 'VEG' as const,
  basePricePaise: 20_000, packagingChargePaise: 0, hsnCode: '996331', gstRateBps: 500, isTaxInclusive: false,
  prepTimeMinutes: 10, isAvailable: true,
});

describe('permissions', () => {
  it('maps every command to a real permission', () => {
    const known = new Set(PERMISSIONS.map((p) => p.id));
    for (const command of Object.keys(allCommands) as Array<keyof Commands>) {
      expect(known.has(COMMAND_PERMISSIONS[command]), command).toBe(true);
    }
  });

  it('signs the owner in on sample data', () => {
    expect(data().staff[data().currentStaffId]!.role).toBe('OWNER');
  });

  it('stops a cashier voiding, reversing and editing the menu, changing nothing', () => {
    const t2 = table('T2').activeOrderId!;
    const sent = find(data().lines, (l) => l.orderId === t2);
    as('Asha Rao');
    const before = data();
    expect(error('voidLine', { lineId: sent.id, reason: 'x' })).toMatch(/Cashier is not allowed/);
    expect(error('reversePayment', { paymentId: 'any', reason: 'x' })).toMatch(/not allowed/);
    expect(error('saveItem', newItem())).toMatch(/edit the menu/);
    expect(error('moveTable', { tableId: table('T1').id, posX: 1, posY: 1 })).toMatch(/not allowed/);
    expect(data()).toBe(before);
  });

  it('follows a change to a role at once', () => {
    const cashier = data().rolePermissions.CASHIER;
    ok('saveRolePermissions', { role: 'CASHIER', permissions: [...cashier, 'order.void'] });
    as('Asha Rao');
    const line = find(data().lines, (l) => l.orderId === table('T2').activeOrderId);
    ok('voidLine', { lineId: line.id, reason: 'x' });
  });

  it('gives a deactivated user nothing', () => {
    ok('setStaffActive', { id: staff('Vikram Shetty').id, isActive: false });
    as('Vikram Shetty');
    expect(error('markClean', { tableId: table('R1').id })).toMatch(/not allowed/);
  });

  it('stops a manager raising their own or anyone’s access', () => {
    hire('Manager', 'OUTLET_MANAGER');
    as('Manager');
    const owner = staff('Naveen Kumar');
    expect(error('saveStaff', { id: owner.id, fullName: 'Mine now', role: 'OWNER', pinSalt: 's', pinHash: hashPin('0000', 's') })).toMatch(/more access/);
    expect(error('setStaffActive', { id: owner.id, isActive: false })).toMatch(/more access/);
    expect(error('saveStaff', { fullName: 'Puppet', role: 'OWNER', pinSalt: 's', pinHash: 'h' })).toMatch(/more access/);
    expect(error('saveStaff', { id: staff('Manager').id, fullName: 'Manager', role: 'CASHIER' })).toMatch(/own role/);
    expect(error('saveRolePermissions', { role: 'CASHIER', permissions: [] })).toMatch(/not allowed/);
    hire('New Cashier', 'CASHIER');
  });

  it('limits a role editor to permissions they hold', () => {
    ok('saveRolePermissions', { role: 'INVENTORY_MANAGER', permissions: ['admin.roles'] });
    hire('Editor', 'INVENTORY_MANAGER');
    as('Editor');
    expect(error('saveRolePermissions', { role: 'CASHIER', permissions: [...data().rolePermissions.CASHIER, 'payment.reverse'] })).toMatch(/more access/);
    expect(error('saveRolePermissions', { role: 'INVENTORY_MANAGER', permissions: ['admin.roles', 'admin.staff'] })).toMatch(/own role/);
  });

  it('always keeps an owner who can sign in', () => {
    const owner = staff('Naveen Kumar');
    expect(error('setStaffActive', { id: owner.id, isActive: false })).toMatch(/yourself/);
    expect(error('saveRolePermissions', { role: 'OWNER', permissions: [] })).toMatch(/always has every/);
    hire('Second Owner', 'OWNER');
    as('Second Owner');
    ok('setStaffActive', { id: owner.id, isActive: false });
    expect(data().staff[owner.id]!.isActive).toBe(false);
  });
});

describe('sign-in', () => {
  it('accepts the right PIN only, and never queues it', () => {
    const asha = staff('Asha Rao');
    expect(usePos.getState().signIn(asha.id, '0000')).toMatchObject({ ok: false });
    expect(usePos.getState().signIn(asha.id, '1111')).toMatchObject({ ok: true });
    expect(data().currentStaffId).toBe(asha.id);
    expect(usePos.getState().outbox).toEqual([]);
  });

  it('pauses after five wrong PINs', () => {
    const asha = staff('Asha Rao');
    usePos.getState().signIn(asha.id, '1111'); // clears earlier failures
    for (let i = 0; i < 5; i += 1) usePos.getState().signIn(asha.id, '0000');
    expect(usePos.getState().signIn(asha.id, '1111')).toMatchObject({ ok: false, error: expect.stringMatching(/Wait 30/) });
    vi.setSystemTime(new Date(Date.now() + 31_000));
    expect(usePos.getState().signIn(asha.id, '1111')).toMatchObject({ ok: true });
  });

  it('requires the person turning sign-in on to have a PIN', () => {
    const owner = staff('Naveen Kumar');
    usePos.setState({ data: { ...data(), staff: { ...data().staff, [owner.id]: { ...owner, pinHash: undefined } } } });
    expect(error('setRequireSignIn', { required: true })).toMatch(/PIN first/);
  });
});

describe('restaurant details', () => {
  it('validates registration numbers', () => {
    expect(error('updateOutlet', { ...outlet(), gstin: 'ABC' })).toMatch(/GSTIN/);
    expect(error('updateOutlet', { ...outlet(), gstin: '' })).toMatch(/needed for GST/);
    expect(error('updateOutlet', { ...outlet(), fssaiNumber: '12' })).toMatch(/FSSAI/);
    expect(error('updateOutlet', { ...outlet(), pincode: '12' })).toMatch(/PIN code/);
    expect(error('updateOutlet', { ...outlet(), upiVpa: 'nobank' })).toMatch(/UPI/);
    expect(error('updateOutlet', { ...outlet(), deviceCode: 'TOOLONG' })).toMatch(/series/);
    expect(error('updateOutlet', { ...outlet(), outletName: ' ' })).toMatch(/restaurant name/);
    expect(error('updateOutlet', { ...outlet(), serviceChargeBps: Number.NaN })).toMatch(/Service charge/);
    ok('updateOutlet', { ...outlet(), outletName: 'Spice Route' });
    expect(data().outlet.outletName).toBe('Spice Route');
  });

  it('never rewrites the tax on earlier bills', () => {
    expect(error('updateOutlet', { ...outlet(), taxScheme: 'NONE' })).toMatch(/open orders/);
    // Close everything, then change.
    const d = structuredClone(createDemoData());
    for (const order of Object.values(d.orders)) { order.status = 'PAID'; delete order.taxScheme; }
    usePos.setState({ data: d });
    const old = Object.values(d.orders)[0]!;
    const before = orderTotals(data(), old.id).grandTotalPaise;
    ok('updateOutlet', { ...outlet(), taxScheme: 'NONE' });
    expect(orderTotals(data(), old.id).grandTotalPaise).toBe(before);
    const added = ok('addItem', { target: { counter: 'TAKEAWAY' }, menuItemId: item('101').id });
    expect(orderTotals(data(), added.orderId).cgstPaise).toBe(0);
  });
});

describe('menu', () => {
  it('adds a dish that can be sold', () => {
    const id = ok('saveItem', newItem());
    const added = ok('addItem', { target: { tableId: table('T1').id }, menuItemId: id });
    expect(orderTotals(data(), added.orderId).grandTotalPaise).toBe(21_000);
  });

  it('rejects bad values', () => {
    expect(error('saveItem', { ...newItem(), itemCode: '101' })).toMatch(/already used/);
    expect(error('saveItem', { ...newItem(), basePricePaise: Number.NaN })).toMatch(/valid price/);
    expect(error('saveItem', { ...newItem(), basePricePaise: -1 })).toMatch(/valid price/);
    expect(error('saveItem', { ...newItem(), gstRateBps: 20_000 })).toMatch(/Tax rate/);
    expect(error('saveItem', { ...newItem(), hsnCode: '1' })).toMatch(/HSN/);
    expect(error('saveItem', { ...newItem(), categoryId: 'nope' })).toMatch(/Category/);
    expect(error('saveItem', { ...newItem(), id: 'nope' })).toMatch(/not found/);
  });

  it('keeps the price of items already ordered', () => {
    const line = ok('addItem', { target: { tableId: table('T1').id }, menuItemId: item('101').id });
    ok('saveItem', { ...item('101'), id: item('101').id, basePricePaise: 99_900 });
    expect(data().lines[line.lineId]!.unitPricePaise).toBe(28_000);
  });

  it('keeps the agreed price when a counter order moves to a table', () => {
    const added = ok('addItem', { target: { counter: 'TAKEAWAY' }, menuItemId: item('101').id });
    ok('saveItem', { ...item('101'), id: item('101').id, basePricePaise: 99_900 });
    ok('assignTable', { orderId: added.orderId, tableId: table('R4').id }); // rooftop, x1.1
    expect(data().lines[added.lineId]!.unitPricePaise).toBe(30_800);
  });

  it('removes a dish from sale but keeps it for old bills, freeing its code', () => {
    const old = item('101');
    const replacement = { ...newItem(), itemCode: '101' };
    ok('removeItem', { id: old.id });
    expect(data().items[old.id]!.isArchived).toBe(true);
    expect(error('addItem', { target: { tableId: table('T1').id }, menuItemId: old.id })).toMatch(/no longer/);
    ok('saveItem', replacement);
  });

  it('marks a dish sold out, which a chef may do', () => {
    hire('Chef', 'CHEF_KDS');
    as('Chef');
    ok('setItemAvailability', { id: item('101').id, isAvailable: false });
    expect(error('removeItem', { id: item('101').id })).toMatch(/not allowed/);
    as('Naveen Kumar');
    expect(error('addItem', { target: { tableId: table('T1').id }, menuItemId: item('101').id })).toMatch(/out of stock/);
  });

  it('keeps option groups consistent', () => {
    const menuItemId = item('101').id;
    const option = { menuItemId, groupName: 'Size', selectionType: 'SINGLE_MANDATORY' as const, priceDeltaPaise: 0, isDefault: true };
    const small = ok('saveModifier', { ...option, optionName: 'Small' });
    const large = ok('saveModifier', { ...option, optionName: 'Large', priceDeltaPaise: 5000 });
    expect([data().modifiers[small]!.isDefault, data().modifiers[large]!.isDefault]).toEqual([false, true]);
    expect(error('saveModifier', { ...option, optionName: 'small' })).toMatch(/already has/);
    expect(error('saveModifier', { ...option, optionName: 'X', selectionType: 'MULTI_OPTIONAL' })).toMatch(/same choice/);
    expect(error('saveModifier', { ...option, optionName: 'Free', priceDeltaPaise: -99_999 })).toMatch(/larger than/);
    ok('removeModifier', { id: small });
  });

  it('removes a category only when empty', () => {
    const categoryId = item('101').categoryId;
    expect(error('removeCategory', { id: categoryId })).toMatch(/items/);
    expect(error('saveCategory', { name: 'starters', kdsStation: 'BAR', sortOrder: 1 })).toMatch(/already/);
    const id = ok('saveCategory', { name: 'Soups', kdsStation: 'MAIN_KITCHEN', sortOrder: 6 });
    ok('removeCategory', { id });
    expect(data().categories[id]!.isActive).toBe(false);
  });
});

describe('floor', () => {
  const zoneId = () => table('T1').zoneId;

  it('adds a table on clear floor space', () => {
    const id = ok('saveTable', { tableNumber: 't9', seatingCapacity: 4, shape: 'SQUARE', zoneId: zoneId() });
    const added = data().tables[id]!;
    expect(added.tableNumber).toBe('T9');
    for (const other of liveTables(data()).filter((t) => t.zoneId === added.zoneId && t.id !== id)) {
      const apart = added.posX + added.widthPx <= other.posX || other.posX + other.widthPx <= added.posX
        || added.posY + added.heightPx <= other.posY || other.posY + other.heightPx <= added.posY;
      expect(apart, `overlaps ${other.tableNumber}`).toBe(true);
    }
  });

  it('says when a zone is full rather than stacking tables', () => {
    let last = '';
    for (let i = 20; i < 60 && !last; i += 1) {
      const result = usePos.getState().run('saveTable', { tableNumber: `X${i}`, seatingCapacity: 2, shape: 'ROUND', zoneId: zoneId() });
      if (!result.ok) last = result.error;
    }
    expect(last).toMatch(/no room/);
  });

  it('protects tables in use', () => {
    expect(error('saveTable', { tableNumber: 'T2', seatingCapacity: 4, shape: 'SQUARE', zoneId: zoneId() })).toMatch(/already exists/);
    expect(error('removeTable', { id: table('T2').id })).toMatch(/in use/);
    expect(error('removeTable', { id: table('T3').id })).toMatch(/booking/);
    const roof = table('R2').zoneId;
    expect(error('saveTable', { id: table('T2').id, tableNumber: 'T2', seatingCapacity: 4, shape: 'SQUARE', zoneId: roof })).toMatch(/before moving/);
  });

  it('removes a free table everywhere but keeps its record', () => {
    const t4 = table('T4');
    ok('removeTable', { id: t4.id });
    expect(table('T4')).toBeUndefined();
    expect(data().tables[t4.id]!.isArchived).toBe(true);
    expect(error('addItem', { target: { tableId: t4.id }, menuItemId: item('101').id })).toMatch(/removed/);
    expect(error('transferOrder', { fromId: table('T2').id, toId: t4.id })).toMatch(/not free/);
    expect(error('mergeTables', { sourceId: t4.id, targetId: table('T1').id })).toMatch(/removed/);
    ok('saveTable', { tableNumber: 'T4', seatingCapacity: 4, shape: 'SQUARE', zoneId: zoneId() });
  });

  it('removes only empty zones', () => {
    expect(error('removeZone', { id: zoneId() })).toMatch(/tables/);
    const id = ok('saveZone', { zoneName: 'Garden', sortOrder: 4, priceMultiplier: 1.25 });
    expect(error('saveZone', { zoneName: 'garden', sortOrder: 5, priceMultiplier: 1 })).toMatch(/already/);
    expect(error('saveZone', { zoneName: 'Roof 2', sortOrder: 5, priceMultiplier: 0 })).toMatch(/multiplier/);
    ok('removeZone', { id });
  });
});

describe('stock, coupons and customers', () => {
  it('tracks a new ingredient through a sale', () => {
    const inventoryItemId = ok('saveInventory', { sku: 'ric', name: 'Rice', unitOfMeasure: 'KG', currentStock: 1, reorderLevel: 0.5, avgCostPerUnitPaise: 8000 });
    ok('saveRecipeLine', { menuItemId: item('303').id, inventoryItemId, quantityRequired: 0.4, wastagePercent: 0 });
    const added = ok('addItem', { target: { tableId: table('T1').id }, menuItemId: item('303').id, quantity: 2 });
    expect(error('changeQuantity', { lineId: added.lineId, delta: 1 })).toMatch(/Rice/);
    ok('sendKot', { orderId: added.orderId });
    expect(data().inventory[inventoryItemId]!.currentStock).toBeCloseTo(0.2, 3);
    ok('removeInventory', { id: inventoryItemId });
    expect(data().recipe.some((r) => r.inventoryItemId === inventoryItemId)).toBe(false);
  });

  it('rejects negative stock and empty recipes', () => {
    expect(error('saveInventory', { sku: 'N', name: 'N', unitOfMeasure: 'KG', currentStock: -1, reorderLevel: 0, avgCostPerUnitPaise: 0 })).toMatch(/quantity/);
    const stock = Object.values(data().inventory)[0]!;
    expect(error('saveRecipeLine', { menuItemId: item('101').id, inventoryItemId: stock.id, quantityRequired: 0, wastagePercent: 0 })).toMatch(/more than zero/);
  });

  it('creates coupons that work and cannot give a bill away', () => {
    expect(error('saveCoupon', { code: 'BIG', discount: { type: 'FLAT', value: 50_000 }, minSubtotalPaise: 0 })).toMatch(/minimum bill/);
    expect(error('saveCoupon', { code: 'welcome10', discount: { type: 'PERCENT', value: 500 }, minSubtotalPaise: 0 })).toMatch(/exists/);
    ok('saveCoupon', { code: 'half', discount: { type: 'PERCENT', value: 5000 }, minSubtotalPaise: 0 });
    const added = ok('addItem', { target: { tableId: table('T1').id }, menuItemId: item('101').id });
    ok('applyCoupon', { orderId: added.orderId, code: 'HALF' });
    expect(orderTotals(data(), added.orderId).grandTotalPaise).toBe(14_700);
    ok('removeCoupon', { code: 'HALF' });
  });

  it('keeps customers who appear on records', () => {
    const meera = find(data().customers, (c) => c.name === 'Meera Iyer');
    expect(error('removeCustomer', { id: meera.id })).toMatch(/cannot be removed/);
    expect(error('saveCustomer', { name: 'Copy', phone: '+91 98765 43210', email: '', dietaryPreferences: '' })).toMatch(/already has/);
    const id = ok('saveCustomer', { name: 'New', phone: '9123456789', email: '', dietaryPreferences: '' });
    ok('removeCustomer', { id });
  });
});

describe('saved data from the earlier version', () => {
  const versionOne = () => {
    const old = structuredClone(createDemoData()) as unknown as Record<string, unknown> & { staff: Record<string, { id: string; role: string; fullName: string }>; currentStaffId: string };
    delete old.rolePermissions;
    delete old.settings;
    const cashier = Object.values(old.staff).find((s) => s.role === 'CASHIER')!;
    old.staff = { [cashier.id]: { id: cashier.id, fullName: cashier.fullName, role: cashier.role } };
    old.currentStaffId = cashier.id;
    return { data: old, outbox: [] };
  };

  it('keeps the orders and adds an owner who is signed in', () => {
    const saved = versionOne();
    const orders = Object.keys(saved.data.orders as object);
    const upgraded = upgradeSaved(saved, 1, () => 'new-owner') as { data: ReturnType<typeof createDemoData> };
    expect(Object.keys(upgraded.data.orders)).toEqual(orders);
    expect(upgraded.data.currentStaffId).toBe('new-owner');
    expect(upgraded.data.rolePermissions).toEqual(defaultRolePermissions());
    expect(backupProblem(upgraded.data, createDemoData())).toBeNull();
  });

  it('refuses other versions and damaged data', () => {
    expect(() => upgradeSaved(versionOne(), 0, () => 'x')).toThrow(/not supported/);
    expect(() => upgradeSaved({ data: { tables: null } }, 1, () => 'x')).toThrow(/shape/);
  });
});

describe('backup', () => {
  const backup = () => {
    const result = usePos.getState().exportBackup();
    if (!result.ok) throw new Error(result.error);
    return result.value;
  };

  it('restores what was downloaded', () => {
    ok('updateOutlet', { ...outlet(), outletName: 'Before' });
    const file = backup();
    ok('updateOutlet', { ...outlet(), outletName: 'After' });
    expect(usePos.getState().restoreBackup(file)).toMatchObject({ ok: true });
    expect(data().outlet.outletName).toBe('Before');
  });

  it('refuses damaged files and changes nothing', () => {
    const good = JSON.parse(backup()) as { data: Record<string, any>; version: number };
    const broken = (change: (copy: typeof good) => void) => {
      const copy = structuredClone(good);
      change(copy);
      return JSON.stringify(copy);
    };
    const before = data();
    for (const file of [
      'not json', 'null', '{}', broken((c) => { c.version = 99; }), broken((c) => { c.data.tables = null; }),
      broken((c) => { c.data.staff = {}; }), broken((c) => { Object.values<any>(c.data.items)[0].basePricePaise = 'free'; }),
      broken((c) => { Object.values<any>(c.data.lines)[0].orderId = 'gone'; }),
      broken((c) => { Object.values<any>(c.data.lines)[0].quantity = -3; }),
    ]) {
      expect(usePos.getState().restoreBackup(file)).toMatchObject({ ok: false });
    }
    expect(data()).toBe(before);
  });

  it('is for owners only', () => {
    const file = backup();
    as('Asha Rao');
    expect(usePos.getState().exportBackup()).toMatchObject({ ok: false });
    expect(usePos.getState().restoreBackup(file)).toMatchObject({ ok: false });
    expect(usePos.getState().resetDemo()).toMatchObject({ ok: false });
  });
});
