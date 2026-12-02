// Sample restaurant used until the Phase 2 API supplies real data. Floor state is
// produced by running real commands, so it always satisfies the domain rules.
import {
  businessDate, defaultRolePermissions, type DietaryType, type Id, type KdsStation, type StaffRole, type TableShape,
  type PaymentMethod, type UnitOfMeasure,
} from '@hospos/shared';
import { produce } from 'immer';
import { commands, type CommandContext, type OrderTarget, type PosData } from './domain';
import { purchasingCommands } from './purchasing';
import { orderTotals } from './selectors';
import { DEFAULT_OWNER, staffWithPin } from './upgrade';

const uuid = (n: number): Id => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

export function createDemoData(now = new Date()): PosData {
  let next = 1;
  const id = () => uuid(next++);
  const outletId = id();
  const tenantId = id();

  const base: PosData = {
    deviceCode: 'T1',
    rolePermissions: defaultRolePermissions(), settings: { requireSignIn: false },
    outlet: {
      id: outletId, tenantId, outletName: 'Demo Spice Kitchen', outletCode: 'DEMO', addressLine1: '12 Sample Street',
      city: 'Bengaluru', state: 'Karnataka', pincode: '560001', gstin: '29ABCDE1234F1Z5',
      fssaiNumber: '11200000000000', phone: '080 0000 0000', taxScheme: 'REGULAR_GST', currency: 'INR',
      timezone: 'Asia/Kolkata', upiVpa: 'demo@upi', serviceChargeBps: 0, isDemo: true,
    },
    staff: {}, currentStaffId: '', zones: {}, tables: {}, categories: {}, items: {}, modifiers: {}, inventory: {},
    recipe: [], suppliers: {}, purchaseOrders: {}, stockMovements: {},
    orders: {}, lines: {}, kots: {}, payments: {}, splitPlans: {}, reservations: {}, customers: {},
    coupons: [
      { code: 'WELCOME10', discount: { type: 'PERCENT', value: 1000 }, minSubtotalPaise: 0 },
      { code: 'FLAT100', discount: { type: 'FLAT', value: 10_000 }, minSubtotalPaise: 80_000 },
    ],
    history: [], turnHistory: [], sequences: {}, counterOrderId: null,
  };

  const hire = (fullName: string, role: StaffRole, pin: string) => {
    const staffId = id();
    base.staff[staffId] = staffWithPin(staffId, fullName, role, pin);
    return staffId;
  };
  // Sample orders are taken by the cashier; the owner is signed in afterwards.
  base.currentStaffId = hire('Asha Rao', 'CASHIER', '1111');
  const waiterId = hire('Vikram Shetty', 'CAPTAIN_WAITER', '2222');
  const ownerId = hire(DEFAULT_OWNER.fullName, 'OWNER', DEFAULT_OWNER.pin);

  const zone = (zoneName: string, sortOrder: number, priceMultiplier: number) => {
    const zoneId = id();
    base.zones[zoneId] = { id: zoneId, outletId, zoneName, sortOrder, priceMultiplier };
    return zoneId;
  };
  const main = zone('Main Dining', 1, 1);
  const roof = zone('Rooftop', 2, 1.1);
  const bar = zone('Bar', 3, 1);

  const tableIds: Record<string, Id> = {};
  const table = (zoneId: Id, tableNumber: string, seats: number, shape: TableShape, posX: number, posY: number) => {
    const tableId = id();
    const width = shape === 'RECTANGLE' ? 200 : seats > 4 ? 140 : 130;
    base.tables[tableId] = {
      id: tableId, outletId, zoneId, tableNumber, seatingCapacity: seats, shape, posX, posY, widthPx: width,
      heightPx: shape === 'RECTANGLE' ? 130 : width, rotationDeg: 0, status: 'AVAILABLE', mergedParentTableId: null,
      activeOrderId: null, seatedAt: null, assignedWaiterId: null, version: 1,
    };
    tableIds[tableNumber] = tableId;
  };
  table(main, 'T1', 2, 'ROUND', 40, 40);
  table(main, 'T2', 4, 'SQUARE', 230, 40);
  table(main, 'T3', 4, 'SQUARE', 420, 40);
  table(main, 'T4', 4, 'SQUARE', 610, 40);
  table(main, 'T5', 4, 'SQUARE', 800, 40);
  table(main, 'T6', 8, 'RECTANGLE', 40, 250);
  table(main, 'T7', 6, 'RECTANGLE', 320, 250);
  table(main, 'T8', 2, 'ROUND', 610, 250);
  table(roof, 'R1', 4, 'ROUND', 60, 60);
  table(roof, 'R2', 4, 'ROUND', 280, 60);
  table(roof, 'R3', 6, 'RECTANGLE', 500, 60);
  table(roof, 'R4', 2, 'SQUARE', 790, 60);
  table(bar, 'B1', 2, 'ROUND', 60, 60);
  table(bar, 'B2', 2, 'ROUND', 250, 60);
  table(bar, 'B3', 4, 'RECTANGLE', 440, 60);

  const category = (name: string, kdsStation: KdsStation, sortOrder: number) => {
    const categoryId = id();
    base.categories[categoryId] = { id: categoryId, outletId, parentCategoryId: null, name, kdsStation, sortOrder, isActive: true };
    return categoryId;
  };
  const starters = category('Starters', 'TANDOOR', 1);
  const mains = category('Mains', 'MAIN_KITCHEN', 2);
  const breads = category('Breads & Rice', 'TANDOOR', 3);
  const drinks = category('Beverages', 'BAR', 4);
  const desserts = category('Desserts', 'DESSERT', 5);

  const itemIds: Record<string, Id> = {};
  const item = (
    categoryId: Id, itemCode: string, name: string, dietaryType: DietaryType, rupees: number,
    prepTimeMinutes: number, extra: { gst?: number; packing?: number; inclusive?: boolean } = {},
  ) => {
    const itemId = id();
    base.items[itemId] = {
      id: itemId, outletId, categoryId, itemCode, name, description: '', dietaryType, basePricePaise: rupees * 100,
      packagingChargePaise: (extra.packing ?? 10) * 100, hsnCode: '996331', gstRateBps: extra.gst ?? 500,
      isTaxInclusive: extra.inclusive ?? false, prepTimeMinutes, isAvailable: true, outOfStockUntil: null, imageUrl: null,
    };
    itemIds[itemCode] = itemId;
  };
  item(starters, '101', 'Paneer Tikka', 'VEG', 280, 18);
  item(starters, '102', 'Chicken 65', 'NON_VEG', 300, 15);
  item(starters, '103', 'Hara Bhara Kebab', 'VEG', 240, 15);
  item(starters, '104', 'Tandoori Prawns', 'NON_VEG', 460, 20);
  item(mains, '201', 'Butter Chicken', 'NON_VEG', 380, 20, { packing: 15 });
  item(mains, '202', 'Dal Makhani', 'VEG', 260, 12);
  item(mains, '203', 'Paneer Butter Masala', 'VEG', 300, 15);
  item(mains, '204', 'Egg Curry', 'EGG', 230, 15);
  item(mains, '205', 'Veg Jain Kolhapuri', 'JAIN', 270, 18);
  item(breads, '301', 'Garlic Naan', 'VEG', 65, 8, { packing: 0 });
  item(breads, '302', 'Tandoori Roti', 'VEGAN', 30, 6, { packing: 0 });
  item(breads, '303', 'Jeera Rice', 'VEGAN', 160, 12);
  item(breads, '304', 'Chicken Biryani', 'NON_VEG', 340, 25, { packing: 20 });
  item(drinks, '401', 'Sweet Lassi', 'VEG', 110, 4);
  item(drinks, '402', 'Fresh Lime Soda', 'VEGAN', 90, 3);
  item(drinks, '403', 'Packaged Water', 'VEGAN', 40, 1, { gst: 1800, inclusive: true, packing: 0 });
  item(desserts, '501', 'Gulab Jamun', 'VEG', 120, 5);
  item(desserts, '502', 'Kulfi', 'VEG', 130, 3);

  const option = (code: string, groupName: string, optionName: string, mandatory: boolean, rupees: number, isDefault = false) => {
    const optionId = id();
    base.modifiers[optionId] = {
      id: optionId, menuItemId: itemIds[code]!, groupName, optionName,
      selectionType: mandatory ? 'SINGLE_MANDATORY' : 'MULTI_OPTIONAL', priceDeltaPaise: rupees * 100, isDefault,
    };
  };
  option('201', 'Portion', 'Half', true, -140);
  option('201', 'Portion', 'Full', true, 0, true);
  option('201', 'Add-ons', 'Extra Butter', false, 30);
  option('201', 'Add-ons', 'Extra Gravy', false, 60);
  option('304', 'Portion', 'Single', true, 0, true);
  option('304', 'Portion', 'Family', true, 320);
  option('304', 'Add-ons', 'Boiled Egg', false, 25);
  option('401', 'Size', 'Regular', true, 0, true);
  option('401', 'Size', 'Large', true, 40);

  const stock = (sku: string, name: string, unitOfMeasure: UnitOfMeasure, currentStock: number, reorderLevel: number, costRupees: number, usage: Record<string, number>) => {
    const inventoryItemId = id();
    base.inventory[inventoryItemId] = { id: inventoryItemId, outletId, sku, name, unitOfMeasure, currentStock, reorderLevel, avgCostPerUnitPaise: costRupees * 100 };
    for (const [code, quantityRequired] of Object.entries(usage)) {
      base.recipe.push({ id: id(), menuItemId: itemIds[code]!, variantId: null, inventoryItemId, quantityRequired, wastagePercent: 0 });
    }
  };
  stock('CHK', 'Chicken', 'KG', 18, 5, 260, { '102': 0.25, '201': 0.3, '304': 0.25 });
  stock('PNR', 'Paneer', 'KG', 9, 2, 340, { '101': 0.2, '203': 0.18 });
  stock('PRW', 'Prawns', 'KG', 0.6, 1, 700, { '104': 0.2 });
  stock('KUL', 'Kulfi', 'PCS', 0, 10, 35, { '502': 1 });
  stock('FLR', 'Wheat Flour', 'KG', 25, 5, 45, { '301': 0.09, '302': 0.06 });

  const customer = (name: string, phone: string, loyaltyPoints: number, totalVisits: number) => {
    const customerId = id();
    base.customers[customerId] = {
      id: customerId, name, phone, email: null, loyaltyPoints, totalVisits, lifetimeSpendPaise: totalVisits * 120_000,
      dietaryPreferences: '', lastVisitAt: new Date(now.getTime() - 6 * 86_400_000).toISOString(),
    };
    return customerId;
  };
  const meera = customer('Meera Iyer', '9876543210', 142, 11);

  // 200 past baskets. Garlic Naan accompanies 78 of every 100 Butter Chicken orders.
  const codes = (...list: string[]) => list.map((c) => itemIds[c]!);
  for (let i = 0; i < 100; i += 1) {
    base.history.push({ customerId: i < 11 ? meera : null, itemIds: codes('201', i < 78 ? '301' : '303', ...(i % 5 === 0 ? ['401'] : [])) });
    base.history.push({ customerId: null, itemIds: codes(i % 2 ? '101' : '202', i % 3 ? '302' : '301', ...(i % 5 < 2 ? ['501'] : ['402'])) });
  }
  for (let party = 2; party <= 8; party += 1) {
    for (let i = 0; i < 6; i += 1) base.turnHistory.push({ partySize: party, minutes: 40 + party * 6 + i * 3 });
  }

  const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000);

  // Replayed on the plain object: commands run far faster than inside an immer draft.
  ((d: PosData) => {
      const defaults = (menuItemId: Id) =>
        Object.values(d.modifiers).filter((m) => m.menuItemId === menuItemId && m.isDefault).map((m) => m.id);

      // A week of settled bills for the dashboard and reports. Stock, baskets and turn times are put
      // back afterwards, so the floor, stock warnings and upsell demo below are unchanged.
      const cashierId = d.currentStaffId;
      const kept = { history: d.history.length, turns: d.turnHistory.length };
      const stockLevels = Object.values(d.inventory).map((i) => [i, i.currentStock] as const);
      let seed = 7;
      const rand = (n: number) => { seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0; return seed % n; };
      const meals: Array<Array<[string, number]>> = [
        [['201', 1], ['301', 2], ['402', 2]], [['101', 1], ['202', 1], ['302', 4]], [['304', 2], ['401', 2]],
        [['102', 1], ['203', 1], ['301', 3], ['403', 2]], [['103', 1], ['205', 1], ['303', 1], ['501', 2]],
        [['204', 1], ['302', 3], ['402', 1]], [['201', 2], ['303', 1], ['301', 2], ['401', 3]],
      ];
      const methods: PaymentMethod[] = ['CASH', 'UPI_QR', 'UPI_QR', 'CREDIT_CARD', 'DEBIT_CARD'];
      const tableNumbers = Object.keys(tableIds);
      for (let daysAgo = 6; daysAgo >= 0; daysAgo -= 1) {
        const day = businessDate(new Date(now.getTime() - daysAgo * 86_400_000).toISOString(), 'Asia/Kolkata');
        const orders = 5 + rand(5);
        for (let n = 0; n < orders; n += 1) {
          const minuteOfDay = n % 2 ? 19 * 60 + rand(200) : 12 * 60 + rand(180);
          const opened = Date.parse(`${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}T${String(Math.floor(minuteOfDay / 60)).padStart(2, '0')}:${String(minuteOfDay % 60).padStart(2, '0')}:00+05:30`);
          if (opened + 90 * 60_000 > now.getTime()) continue; // only bills already finished
          for (const [item, level] of stockLevels) item.currentStock = level;
          const step = (minutes: number): CommandContext => ({ d, now: new Date(opened + minutes * 60_000), newId: id });
          d.currentStaffId = rand(3) ? waiterId : cashierId;
          const takeaway = rand(5) === 0;
          const tableId = takeaway ? null : tableIds[tableNumbers[rand(tableNumbers.length)]!]!;
          const target: OrderTarget = tableId ? { tableId } : { counter: 'TAKEAWAY' };
          const orderId = commands.openOrder(step(0), { target, paxCount: takeaway ? 1 : 2 + rand(4) });
          for (const [code, quantity] of meals[rand(meals.length)]!) {
            commands.addItem(step(0), { target, menuItemId: itemIds[code]!, optionIds: defaults(itemIds[code]!), quantity });
          }
          if (n === 3 && daysAgo % 5 === 2) {
            commands.cancelOrder(step(5), { orderId, reason: 'Guest left before ordering' });
            continue;
          }
          commands.sendKot(step(2), { orderId });
          if (n === 1 && daysAgo % 4 === 1) {
            const line = Object.values(d.lines).find((l) => l.orderId === orderId)!;
            commands.voidLine(step(10), { lineId: line.id, reason: 'Guest changed mind' });
          }
          if (rand(6) === 0) {
            commands.setBillDiscount(step(40), { orderId, discount: { type: 'PERCENT', value: 1000, reason: 'Regular guest' } });
          }
          commands.printBill(step(45), { orderId });
          const method = methods[rand(methods.length)]!;
          commands.recordPayment(step(50), {
            orderId, method, amountPaise: orderTotals(d, orderId).grandTotalPaise,
            tipAmountPaise: method !== 'CASH' && rand(3) === 0 ? 5_000 : 0,
          });
          if (tableId) commands.markClean(step(55), { tableId });
        }
      }
      for (const [item, level] of stockLevels) item.currentStock = level;
      d.history.length = kept.history;
      d.turnHistory.length = kept.turns;
      d.currentStaffId = cashierId;
  })(base);

  return produce(base, (d) => {
    const run = (minutes: number): CommandContext => ({ d, now: at(minutes), newId: id });
    const seatWith = (tableNumber: string, minutesAgo: number, pax: number, order: Array<[string, number]>) => {
      const target = { tableId: tableIds[tableNumber]! };
      const ctx = run(-minutesAgo);
      const orderId = commands.openOrder(ctx, { target, paxCount: pax });
      for (const [code, quantity] of order) {
        const menuItemId = itemIds[code]!;
        const optionIds = Object.values(d.modifiers).filter((m) => m.menuItemId === menuItemId && m.isDefault).map((m) => m.id);
        commands.addItem(ctx, { target, menuItemId, optionIds, quantity });
      }
      return { ctx, orderId };
    };
    const running = seatWith('T2', 42, 3, [['201', 2], ['301', 4], ['402', 3]]);
    commands.sendKot(running.ctx, { orderId: running.orderId });
    const billed = seatWith('T5', 68, 4, [['101', 1], ['202', 1], ['302', 6]]);
    commands.printBill(billed.ctx, { orderId: billed.orderId });
    seatWith('T7', 6, 5, [['103', 2], ['401', 5]]);
    const roofRunning = seatWith('R2', 24, 2, [['304', 1], ['501', 2]]);
    commands.sendKot(roofRunning.ctx, { orderId: roofRunning.orderId });
    d.tables[tableIds.R1!]!.status = 'DIRTY_CLEANING';

    const book = (tableNumber: string | null, minutes: number, guestName: string, partySize: number, specialRequests = '') =>
      commands.createReservation(run(0), {
        type: 'ADVANCE_BOOKING', guestName, guestPhone: '9000000000', partySize, specialRequests,
        reservationTime: at(minutes).toISOString(), assignedTableId: tableNumber ? tableIds[tableNumber]! : null,
      });
    book('T3', 30, 'Rahul Menon', 4, 'Anniversary, window side');
    book('R3', 150, 'Fatima Khan', 6, 'High chair needed');
    book(null, 200, 'Joseph Dsouza', 2);
    for (const [minutes, guestName, partySize] of [[-12, 'Priya', 2], [-4, 'Arjun', 7]] as const) {
      commands.createReservation(run(minutes), { type: 'WALK_IN_WAITLIST', guestName, guestPhone: '9000000001', partySize });
    }
    d.currentStaffId = ownerId;

    // Suppliers and one order on its way, for the purchasing screens.
    const supplier = (name: string, contactName: string, leadTimeDays: number) => purchasingCommands.saveSupplier(run(0), {
      name, contactName, phone: '9000000002', email: '', gstin: '', address: 'Bengaluru', leadTimeDays,
    });
    supplier('Fresh Farms Poultry', 'Ravi', 1);
    supplier('Coastal Seafood Traders', 'Joseph', 1);
    const dairy = supplier('Annapurna Dairy', 'Lakshmi', 2);
    const kulfi = Object.values(d.inventory).find((i) => i.sku === 'KUL')!;
    const poId = purchasingCommands.savePurchaseOrder(run(-180), {
      supplierId: dairy, expectedDate: null, notes: '',
      lines: [{ inventoryItemId: kulfi.id, quantity: 40, unitCostPaise: kulfi.avgCostPerUnitPaise }],
    });
    purchasingCommands.placePurchaseOrder(run(-175), { id: poId });
  });
}
