// POS commands. Each one validates, then mutates an Immer draft; throwing a
// DomainError discards every change. The server (Phase 2) must re-validate all of
// these rules: nothing here is a security boundary.
import {
  bestFitTable, businessDate, expectedTurnMinutes, financialYear, invoiceNumber,
  offlineOrderRef, recipeConsumption, validateCustomSplit,
  type BasketHistory, type BillDiscount, type CounterSource, type Customer, type Discount, type FloorZone, type Id,
  type InventoryItem, type KdsStation, type KitchenOrderTicket, type KotType, type MenuCategory,
  type MenuItem, type ModifierOption, type Order, type OrderLine, type OrderSource, type Outlet,
  type Paise, type Payment, type PaymentMethod, type RecipeLine, type Reservation,
  type ReservationStatus, type ReservationType, type RestaurantTable, type StaffMember,
  type RolePermissions, type TableStatus, type TurnSample,
  type PurchaseOrder, type StockMovement, type Supplier,
} from '@hospos/shared';
import { activeLines, linesOf, liveTables, orderTotals, paidPaise, paymentsOf, tableLabel } from './selectors';

export interface Coupon {
  code: string;
  discount: Discount;
  minSubtotalPaise: Paise;
}

export interface PosData {
  deviceCode: string;
  outlet: Outlet;
  staff: Record<Id, StaffMember>;
  currentStaffId: Id;
  rolePermissions: RolePermissions;
  settings: { requireSignIn: boolean };
  zones: Record<Id, FloorZone>;
  tables: Record<Id, RestaurantTable>;
  categories: Record<Id, MenuCategory>;
  items: Record<Id, MenuItem>;
  modifiers: Record<Id, ModifierOption>;
  inventory: Record<Id, InventoryItem>;
  recipe: RecipeLine[];
  suppliers: Record<Id, Supplier>;
  purchaseOrders: Record<Id, PurchaseOrder>;
  stockMovements: Record<Id, StockMovement>;
  orders: Record<Id, Order>;
  lines: Record<Id, OrderLine>;
  kots: Record<Id, KitchenOrderTicket>;
  payments: Record<Id, Payment>;
  splitPlans: Record<Id, Paise[]>;
  reservations: Record<Id, Reservation>;
  customers: Record<Id, Customer>;
  coupons: Coupon[];
  history: BasketHistory[];
  turnHistory: TurnSample[];
  sequences: Record<string, number>;
  counterOrderId: Id | null;
}

/** Size of a zone's floor plan. Table coordinates are stored in these units. */
export const FLOOR_WIDTH = 1000;
export const FLOOR_HEIGHT = 460;

/** Pulls a table back so that no part of it hangs off the floor plan. */
function keepOnFloor(table: RestaurantTable): void {
  const clamp = (value: number, limit: number) => Math.min(Math.max(0, Math.round(value)), Math.max(0, limit));
  table.posX = clamp(table.posX, FLOOR_WIDTH - table.widthPx);
  table.posY = clamp(table.posY, FLOOR_HEIGHT - table.heightPx);
}

/** A booking further ahead than this is not due: it cannot be seated or marked no-show. */
export const EARLY_SEATING_HOURS = 12;

export const isDue = (reservationTime: string, now: Date): boolean =>
  new Date(reservationTime).getTime() - now.getTime() <= EARLY_SEATING_HOURS * 3_600_000;

export interface CommandContext {
  d: PosData;
  now: Date;
  newId: () => Id;
}

export class DomainError extends Error {}

export function fail(message: string): never {
  throw new DomainError(message);
}

export function must<T>(value: T | undefined | null, what: string): T {
  return value ?? fail(`${what} was not found.`);
}

export type OrderTarget = { tableId: Id } | { counter: CounterSource };

export const CLOSED: ReadonlySet<Order['status']> = new Set(['PAID', 'CANCELLED', 'VOIDED']);

/** A price with a zone's surcharge. The terminal shows prices with this too, so they match the bill. */
export const zonePrice = (pricePaise: Paise, multiplier: number): Paise =>
  Math.max(0, Math.round((pricePaise * Math.round(multiplier * 100)) / 100));

function nextSequence(d: PosData, key: string): number {
  const value = (d.sequences[key] ?? 0) + 1;
  d.sequences[key] = value;
  return value;
}

function openOrderOf(d: PosData, orderId: Id): Order {
  const order = must(d.orders[orderId], 'Order');
  if (CLOSED.has(order.status)) fail('This order is already closed.');
  return order;
}

function editableOrder(d: PosData, orderId: Id): Order {
  const order = openOrderOf(d, orderId);
  if (order.status === 'BILLED') fail('The bill is printed. Reopen it to make changes.');
  return order;
}

/** A table plus every table merged into it. */
export function groupOf(d: PosData, parentId: Id): RestaurantTable[] {
  return [
    must(d.tables[parentId], 'Table'),
    ...Object.values(d.tables).filter((t) => t.mergedParentTableId === parentId),
  ];
}

function setTableState(table: RestaurantTable, status: TableStatus): void {
  table.status = status;
  table.version += 1;
}

function releaseTables(d: PosData, parentId: Id, status: 'AVAILABLE' | 'DIRTY_CLEANING'): void {
  for (const table of groupOf(d, parentId)) {
    setTableState(table, status);
    table.activeOrderId = null;
    table.mergedParentTableId = null;
    table.seatedAt = null;
    table.assignedWaiterId = null;
  }
}

/** Bookings whose guests are currently sitting at any of these tables. */
function seatingsAt(d: PosData, tables: readonly RestaurantTable[]) {
  const ids = new Set(tables.map((t) => t.id));
  return Object.values(d.reservations)
    .filter((r) => r.status === 'SEATED' && r.assignedTableId !== null && ids.has(r.assignedTableId));
}

/** Ends the seatings of a group so its tables can be booked again. */
function closeSeatings(d: PosData, parentId: Id, status: 'COMPLETED' | 'CANCELLED'): void {
  for (const r of seatingsAt(d, groupOf(d, parentId))) r.status = status;
}

/** Derives table status from its order and mirrors it onto merged tables. */
function refreshTables(d: PosData, order: Order): void {
  if (!order.tableId || CLOSED.has(order.status)) return;
  const sent = activeLines(d, order.id).some((l) => l.itemStatus !== 'PENDING_KOT');
  const status: TableStatus = order.status === 'BILLED' ? 'BILL_PRINTED' : sent ? 'KOT_RUNNING' : 'OCCUPIED';
  for (const table of groupOf(d, order.tableId)) {
    if (table.status !== status) setTableState(table, status);
  }
}

function createOrder(ctx: CommandContext, source: OrderSource, tableId: Id | null, pax: number): Order {
  const { d, now } = ctx;
  const date = businessDate(now.toISOString(), d.outlet.timezone);
  const order: Order = {
    id: ctx.newId(),
    outletId: d.outlet.id,
    orderNumber: null,
    offlineRef: offlineOrderRef(d.deviceCode, date, nextSequence(d, `order:${date}`)),
    invoiceNumber: null,
    orderSource: source,
    tableId,
    customerId: null,
    waiterId: d.currentStaffId,
    paxCount: pax,
    status: 'OPEN',
    billDiscount: null,
    serviceChargeBps: d.outlet.serviceChargeBps,
    cancelReason: null,
    createdAt: now.toISOString(),
    billedAt: null,
    paidAt: null,
    taxScheme: d.outlet.taxScheme,
  };
  d.orders[order.id] = order;
  return order;
}

function ensureOrderFor(ctx: CommandContext, target: OrderTarget, pax = 1): Order {
  const { d } = ctx;
  if ('counter' in target) {
    const current = d.counterOrderId ? d.orders[d.counterOrderId] : undefined;
    if (current && !CLOSED.has(current.status)) return current;
    const order = createOrder(ctx, target.counter, null, pax);
    d.counterOrderId = order.id;
    return order;
  }
  const table = must(d.tables[target.tableId], 'Table');
  if (table.isArchived) fail(`Table ${table.tableNumber} has been removed.`);
  if (table.mergedParentTableId) fail('This table is merged. Open the main table of the group.');
  if (table.activeOrderId) return openOrderOf(d, table.activeOrderId);
  if (table.status === 'DIRTY_CLEANING') fail(`Table ${table.tableNumber} needs cleaning first.`);
  if (table.status !== 'AVAILABLE' && table.status !== 'RESERVED') {
    fail(`Table ${table.tableNumber} is not free.`);
  }
  const order = createOrder(ctx, 'DINE_IN', table.id, pax);
  occupy(ctx, table, order);
  return order;
}

/** Seats an order at a table and everything merged into it. */
function occupy({ d, now }: CommandContext, table: RestaurantTable, order: Order): void {
  for (const member of groupOf(d, table.id)) {
    setTableState(member, 'OCCUPIED');
    member.seatedAt = now.toISOString();
    member.assignedWaiterId = d.currentStaffId;
  }
  table.activeOrderId = order.id;
}

/** Re-applies menu prices with the surcharge of the zone the order now sits in. */
function repriceLines(d: PosData, orderId: Id, multiplier: number): void {
  for (const line of linesOf(d, orderId)) {
    const item = d.items[line.menuItemId];
    if (!item) continue;
    const list = item.basePricePaise + line.selectedModifiers.reduce((a, m) => a + m.priceDeltaPaise, 0);
    line.unitPricePaise = zonePrice(list, multiplier);
  }
}

/** Fails when the unsent lines of every open order would need more than is in stock. */
function assertStock(d: PosData, extra: ReadonlyMap<Id, number> = new Map()): void {
  const needed = new Map(extra);
  for (const line of Object.values(d.lines)) {
    if (line.itemStatus !== 'PENDING_KOT') continue;
    const order = d.orders[line.orderId];
    if (!order || CLOSED.has(order.status)) continue;
    const usage = recipeConsumption(d.recipe, line.menuItemId, line.selectedModifiers.map((m) => m.optionId), line.quantity);
    for (const [id, amount] of usage) needed.set(id, (needed.get(id) ?? 0) + amount);
  }
  for (const [id, amount] of needed) {
    const stock = d.inventory[id];
    if (stock && amount > stock.currentStock + 1e-9) fail(`Not enough ${stock.name} in stock.`);
  }
}

function moveStock(d: PosData, line: OrderLine, direction: 1 | -1): void {
  const usage = recipeConsumption(d.recipe, line.menuItemId, line.selectedModifiers.map((m) => m.optionId), line.quantity);
  for (const [id, amount] of usage) {
    const stock = d.inventory[id];
    if (!stock) continue;
    const next = Math.round((stock.currentStock + direction * amount) * 1000) / 1000;
    if (next < 0) fail(`Not enough ${stock.name} in stock.`);
    stock.currentStock = next;
  }
}

function issueKot(ctx: CommandContext, order: Order, station: KdsStation, type: KotType, lines: OrderLine[]): Id {
  const { d, now } = ctx;
  const date = businessDate(now.toISOString(), d.outlet.timezone);
  const kot: KitchenOrderTicket = {
    id: ctx.newId(),
    outletId: d.outlet.id,
    orderId: order.id,
    kotNumber: `${d.deviceCode}-K${String(nextSequence(d, `kot:${date}`)).padStart(4, '0')}`,
    kdsStation: station,
    kotType: type,
    status: 'QUEUED',
    printedAt: now.toISOString(),
    bumpedReadyAt: null,
    lines: lines.map((l) => ({
      lineId: l.id,
      name: l.itemNameSnapshot,
      quantity: l.quantity,
      modifiers: l.selectedModifiers.map((m) => m.optionName),
      notes: [...l.specialCookingNotes],
    })),
  };
  d.kots[kot.id] = kot;
  return kot.id;
}

function stationOf(d: PosData, menuItemId: Id): KdsStation {
  const item = d.items[menuItemId];
  return (item && d.categories[item.categoryId]?.kdsStation) || 'MAIN_KITCHEN';
}

/** Sends every unsent line, one ticket per kitchen station. */
function sendPending(ctx: CommandContext, order: Order): Id[] {
  const { d } = ctx;
  const pending = linesOf(d, order.id).filter((l) => l.itemStatus === 'PENDING_KOT');
  if (pending.length === 0) return [];
  const type: KotType = Object.values(d.kots).some((k) => k.orderId === order.id) ? 'ADDON' : 'NEW';
  const byStation = new Map<KdsStation, OrderLine[]>();
  for (const line of pending) {
    const station = stationOf(d, line.menuItemId);
    byStation.set(station, [...(byStation.get(station) ?? []), line]);
  }
  const ids = [...byStation].map(([station, lines]) => {
    const kotId = issueKot(ctx, order, station, type, lines);
    for (const line of lines) {
      moveStock(d, line, -1);
      line.kotId = kotId;
      line.itemStatus = 'SENT_TO_KITCHEN';
    }
    return kotId;
  });
  order.status = 'KOT_SENT';
  refreshTables(d, order);
  return ids;
}

function finaliseSale(ctx: CommandContext, order: Order, totalPaise: Paise): void {
  const { d, now } = ctx;
  order.status = 'PAID';
  order.paidAt = now.toISOString();
  d.history.push({ customerId: order.customerId, itemIds: activeLines(d, order.id).map((l) => l.menuItemId) });
  const customer = order.customerId ? d.customers[order.customerId] : undefined;
  if (customer) {
    customer.totalVisits += 1;
    customer.lifetimeSpendPaise += totalPaise;
    customer.loyaltyPoints += Math.floor(totalPaise / 10_000); // 1 point per 100 spent
    customer.lastVisitAt = now.toISOString();
  }
  if (order.tableId) {
    const table = must(d.tables[order.tableId], 'Table');
    if (table.seatedAt) {
      const minutes = Math.round((now.getTime() - new Date(table.seatedAt).getTime()) / 60_000);
      if (minutes > 0) d.turnHistory.push({ partySize: order.paxCount, minutes });
    }
    closeSeatings(d, table.id, 'COMPLETED');
    releaseTables(d, table.id, 'DIRTY_CLEANING');
  }
  if (d.counterOrderId === order.id) d.counterOrderId = null;
}

/**
 * Discounts are checked when applied, but items can be removed afterwards. This
 * stops a stale flat discount or coupon from quietly giving the bill away.
 */
function assertBillDiscount(d: PosData, order: Order): void {
  const discount = order.billDiscount;
  if (!discount) return;
  const coupon = d.coupons.find((c) => discount.reason === `Coupon ${c.code}`);
  const subtotal = orderTotals(d, order.id).subtotalPaise;
  if (coupon && subtotal < coupon.minSubtotalPaise) {
    fail(`${coupon.code} needs a subtotal of at least ${coupon.minSubtotalPaise / 100}. Remove the discount or add items.`);
  }
  if (discount.type !== 'FLAT') return;
  const chargeable = activeLines(d, order.id).reduce((total, line) => {
    const face = line.unitPricePaise * line.quantity;
    const off = !line.discount ? 0
      : line.discount.type === 'PERCENT' ? Math.round((face * line.discount.value) / 10_000) : line.discount.value;
    return total + Math.max(0, face - off);
  }, 0);
  if (discount.value > chargeable) fail('The discount is larger than the bill.');
}

/** Quantities can fall after a flat item discount is given, which would make the item free. */
function assertLineDiscounts(d: PosData, orderId: Id): void {
  const stale = activeLines(d, orderId)
    .find((l) => l.discount?.type === 'FLAT' && l.discount.value > l.unitPricePaise * l.quantity);
  if (stale) fail(`The discount on ${stale.itemNameSnapshot} is larger than the line total. Change it first.`);
}

export function cleanPhone(phone: string): string {
  const value = phone.replace(/[\s-]/g, '');
  if (!/^\+?[0-9]{7,15}$/.test(value)) fail('Enter a valid phone number.');
  return value;
}

/** Comparable form of a number: an Indian +91 or leading 0 is the same line. */
export function phoneKey(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

function assertNoBookingClash(
  d: PosData, tableId: Id, startsAt: string, minutes: number, ignoreId: Id | null,
): void {
  const from = new Date(startsAt).getTime();
  const to = from + minutes * 60_000;
  const clash = Object.values(d.reservations).find((r) => {
    if (r.id === ignoreId || r.assignedTableId !== tableId) return false;
    if (r.status !== 'CONFIRMED' && r.status !== 'SEATED') return false;
    const other = new Date(r.reservationTime).getTime();
    return other < to && other + r.durationMinutes * 60_000 > from;
  });
  if (clash) fail(`The table is already booked for ${clash.guestName} at that time.`);
}

/** Adds an item, merging with an identical unsent line. `orderFor` runs once the item is known to be sellable. */
function addLine(
  ctx: CommandContext, orderFor: () => Order, args: { menuItemId: Id; optionIds?: Id[]; quantity?: number },
): { orderId: Id; lineId: Id } {
  const { d, now } = ctx;
  const quantity = args.quantity ?? 1;
  if (!Number.isInteger(quantity) || quantity < 1) fail('Quantity must be a positive whole number.');
  const item = must(d.items[args.menuItemId], 'Menu item');
  if (item.isArchived) fail(`${item.name} is no longer on the menu.`);
  if (!item.isAvailable || (item.outOfStockUntil && new Date(item.outOfStockUntil) > now)) {
    fail(`${item.name} is out of stock.`);
  }

  const options = [...new Set(args.optionIds ?? [])].map((id) => {
    const option = must(d.modifiers[id], 'Option');
    if (option.menuItemId !== item.id) fail('That option does not belong to this item.');
    return option;
  });
  const itemOptions = Object.values(d.modifiers).filter((m) => m.menuItemId === item.id);
  for (const group of new Set(itemOptions.filter((m) => m.selectionType === 'SINGLE_MANDATORY').map((m) => m.groupName))) {
    if (options.filter((o) => o.groupName === group).length !== 1) fail(`Choose one option for "${group}".`);
  }

  const order = orderFor();
  editableOrder(d, order.id);
  const optionIds = options.map((o) => o.id);
  assertStock(d, recipeConsumption(d.recipe, item.id, optionIds, quantity));

  const table = order.tableId ? d.tables[order.tableId] : undefined;
  const multiplier = table ? (d.zones[table.zoneId]?.priceMultiplier ?? 1) : 1;
  const listPrice = item.basePricePaise + options.reduce((a, o) => a + o.priceDeltaPaise, 0);
  const unitPrice = zonePrice(listPrice, multiplier);

  const signature = [...optionIds].sort().join();
  const same = linesOf(d, order.id).find((l) =>
    l.itemStatus === 'PENDING_KOT' && l.menuItemId === item.id && l.unitPricePaise === unitPrice &&
    !l.discount && l.specialCookingNotes.length === 0 &&
    l.selectedModifiers.map((m) => m.optionId).sort().join() === signature);
  if (same) {
    same.quantity += quantity;
    return { orderId: order.id, lineId: same.id };
  }
  const line: OrderLine = {
    id: ctx.newId(),
    orderId: order.id,
    menuItemId: item.id,
    itemNameSnapshot: item.name,
    quantity,
    unitPricePaise: unitPrice,
    packagingPerUnitPaise: item.packagingChargePaise,
    gstRateBps: item.gstRateBps,
    isTaxInclusive: item.isTaxInclusive,
    hsnCode: item.hsnCode,
    ...(item.isStateVat && { isStateVat: true }),
    selectedModifiers: options.map((o) => ({
      optionId: o.id, groupName: o.groupName, optionName: o.optionName, priceDeltaPaise: o.priceDeltaPaise,
    })),
    specialCookingNotes: [],
    discount: null,
    kotId: null,
    itemStatus: 'PENDING_KOT',
  };
  d.lines[line.id] = line;
  return { orderId: order.id, lineId: line.id };
}

/** A delivery-app order: items are matched to the menu by name, and the kitchen gets it at once. */
export function receiveOnlineOrder(ctx: CommandContext, args: {
  source: Extract<OrderSource, 'SWIGGY' | 'ZOMATO'>; channelOrderRef: string; items: Array<{ name: string; quantity: number }>;
}): Id {
  const { d } = ctx;
  if (args.items.length === 0) fail('The order has no items.');
  const byName = new Map(Object.values(d.items).filter((i) => !i.isArchived).map((i) => [i.name.trim().toLowerCase(), i]));
  const order = createOrder(ctx, args.source, null, 1);
  order.waiterId = null;
  order.channelOrderRef = args.channelOrderRef;
  for (const wanted of args.items) {
    const item = byName.get(wanted.name.trim().toLowerCase()) ?? fail(`"${wanted.name}" is not on the menu.`);
    addLine(ctx, () => order, { menuItemId: item.id, quantity: wanted.quantity });
  }
  sendPending(ctx, order);
  return order.id;
}

export const commands = {
  openOrder(ctx: CommandContext, args: { target: OrderTarget; paxCount?: number }): Id {
    return ensureOrderFor(ctx, args.target, args.paxCount).id;
  },

  addItem(ctx: CommandContext, args: { target: OrderTarget; menuItemId: Id; optionIds?: Id[]; quantity?: number }) {
    return addLine(ctx, () => ensureOrderFor(ctx, args.target), args);
  },

  /** Brings an open order with no table, such as one from a delivery app, onto this terminal's counter. */
  openCounterOrder({ d }: CommandContext, args: { orderId: Id }): void {
    const order = openOrderOf(d, args.orderId);
    if (order.tableId) fail('This order is at a table. Open it from the floor plan.');
    const counter = d.counterOrderId ? d.orders[d.counterOrderId] : undefined;
    if (counter && counter.id !== order.id && !CLOSED.has(counter.status) && linesOf(d, counter.id).length > 0) {
      fail('Finish the current counter order first.');
    }
    d.counterOrderId = order.id;
  },
  /** Adjusts an unsent line. Reaching zero removes it. */
  changeQuantity({ d }: CommandContext, args: { lineId: Id; delta: number }): void {
    const line = must(d.lines[args.lineId], 'Line');
    editableOrder(d, line.orderId);
    if (line.itemStatus !== 'PENDING_KOT') fail('Already sent to the kitchen. Void the line instead.');
    const next = line.quantity + args.delta;
    if (next <= 0) {
      delete d.lines[line.id];
      return;
    }
    line.quantity = next;
    if (args.delta > 0) assertStock(d);
  },

  /** Cancels a line the kitchen already has and issues a cancellation ticket. */
  voidLine(ctx: CommandContext, args: { lineId: Id; reason: string }): Id {
    const { d } = ctx;
    const line = must(d.lines[args.lineId], 'Line');
    const order = editableOrder(d, line.orderId);
    if (line.itemStatus === 'PENDING_KOT' || line.itemStatus === 'CANCELLED') fail('This line cannot be voided.');
    const reason = args.reason.trim() || fail('Give a reason for the void.');
    // Ingredients return to stock only if cooking had not started.
    if (line.itemStatus === 'SENT_TO_KITCHEN') moveStock(d, line, 1);
    const kotId = issueKot(ctx, order, stationOf(d, line.menuItemId), 'CANCELLATION',
      [{ ...line, specialCookingNotes: [`VOID: ${reason}`] }]);
    line.itemStatus = 'CANCELLED';
    refreshTables(d, order);
    return kotId;
  },

  setLineDiscount({ d }: CommandContext, args: { lineId: Id; discount: Discount | null }): void {
    const line = must(d.lines[args.lineId], 'Line');
    editableOrder(d, line.orderId);
    const value = args.discount?.value ?? 0;
    if (args.discount && (!Number.isInteger(value) || value <= 0)) fail('Enter a discount above zero.');
    if (args.discount?.type === 'PERCENT' && value > 10_000) fail('A discount cannot exceed 100%.');
    if (args.discount?.type === 'FLAT' && value > line.unitPricePaise * line.quantity) {
      fail('The discount is larger than the line total.');
    }
    line.discount = args.discount;
  },

  toggleNote({ d }: CommandContext, args: { lineId: Id; note: string }): void {
    const line = must(d.lines[args.lineId], 'Line');
    editableOrder(d, line.orderId);
    if (line.itemStatus !== 'PENDING_KOT') fail('Notes cannot change after the ticket is sent.');
    const note = args.note.trim().slice(0, 80);
    if (!note) return;
    const notes = line.specialCookingNotes.includes(note)
      ? line.specialCookingNotes.filter((n) => n !== note)
      : [...line.specialCookingNotes, note];
    if (notes.join(', ').length > 255) fail('Cooking notes are too long.');
    line.specialCookingNotes = notes;
  },

  setBillDiscount({ d }: CommandContext, args: { orderId: Id; discount: BillDiscount | null }): void {
    const order = editableOrder(d, args.orderId);
    if (args.discount) {
      const { type, value, reason } = args.discount;
      if (!Number.isInteger(value) || value <= 0) fail('Enter a discount above zero.');
      if (type === 'PERCENT' && value > 10_000) fail('A discount cannot exceed 100%.');
      if (!reason.trim()) fail('Give a reason for the discount.');
    }
    order.billDiscount = args.discount;
    assertBillDiscount(d, order);
  },

  applyCoupon({ d }: CommandContext, args: { orderId: Id; code: string }): void {
    const order = editableOrder(d, args.orderId);
    const code = args.code.trim().toUpperCase();
    const coupon = d.coupons.find((c) => c.code === code) ?? fail(`Coupon ${code || '(blank)'} is not valid.`);
    if (orderTotals(d, order.id).subtotalPaise < coupon.minSubtotalPaise) {
      fail(`${code} needs a subtotal of at least ${coupon.minSubtotalPaise / 100}.`);
    }
    order.billDiscount = { ...coupon.discount, reason: `Coupon ${code}` };
    assertBillDiscount(d, order);
  },

  setPax({ d }: CommandContext, args: { orderId: Id; paxCount: number }): void {
    const order = editableOrder(d, args.orderId);
    if (!Number.isInteger(args.paxCount) || args.paxCount < 1 || args.paxCount > 500) fail('Guest count must be 1-500.');
    order.paxCount = args.paxCount;
  },

  setCustomer({ d }: CommandContext, args: { orderId: Id; customerId: Id | null }): void {
    const order = editableOrder(d, args.orderId);
    if (args.customerId) must(d.customers[args.customerId], 'Customer');
    order.customerId = args.customerId;
  },

  createCustomer(ctx: CommandContext, args: { name: string; phone: string }): Id {
    const { d } = ctx;
    const phone = cleanPhone(args.phone);
    const existing = Object.values(d.customers).find((c) => phoneKey(c.phone) === phoneKey(phone));
    if (existing) return existing.id;
    const id = ctx.newId();
    d.customers[id] = {
      id, name: args.name.trim() || fail('Enter the customer name.'), phone, email: null, loyaltyPoints: 0,
      totalVisits: 0, lifetimeSpendPaise: 0, dietaryPreferences: '', lastVisitAt: null,
    };
    return id;
  },

  /** Switches between dine-in, takeaway and delivery before anything reaches the kitchen. */
  setOrderType({ d }: CommandContext, args: { orderId: Id; source: CounterSource }): void {
    const order = editableOrder(d, args.orderId);
    if (order.tableId) {
      if (Object.values(d.kots).some((k) => k.orderId === order.id)) {
        fail('The kitchen already has this dine-in order, so its type cannot change.');
      }
      const counter = d.counterOrderId ? d.orders[d.counterOrderId] : undefined;
      if (counter && counter.id !== order.id && !CLOSED.has(counter.status)) {
        fail('Finish the current counter order first.');
      }
      const zoneId = d.tables[order.tableId]?.zoneId;
      const surcharged = !!zoneId && (d.zones[zoneId]?.priceMultiplier ?? 1) !== 1;
      closeSeatings(d, order.tableId, 'CANCELLED');
      releaseTables(d, order.tableId, 'AVAILABLE');
      order.tableId = null;
      d.counterOrderId = order.id;
      // Zone surcharges apply to seated guests only.
      if (surcharged) repriceLines(d, order.id, 1);
    }
    order.orderSource = args.source;
  },

  /** Moves a counter order the kitchen has not seen to a free table. */
  assignTable(ctx: CommandContext, args: { orderId: Id; tableId: Id }): void {
    const { d } = ctx;
    const order = editableOrder(d, args.orderId);
    if (order.tableId) fail('This order already has a table.');
    if (Object.values(d.kots).some((k) => k.orderId === order.id)) {
      fail('The kitchen already has this order, so its type cannot change.');
    }
    const table = must(d.tables[args.tableId], 'Table');
    if (table.isArchived || table.mergedParentTableId || table.activeOrderId || table.status !== 'AVAILABLE') {
      fail(`Table ${table.tableNumber} is not free.`);
    }
    order.tableId = table.id;
    order.orderSource = 'DINE_IN';
    occupy(ctx, table, order);
    if (d.counterOrderId === order.id) d.counterOrderId = null;
    // The surcharge goes on the price already agreed, even if the menu changed since.
    const multiplier = d.zones[table.zoneId]?.priceMultiplier ?? 1;
    for (const line of linesOf(d, order.id)) line.unitPricePaise = zonePrice(line.unitPricePaise, multiplier);
  },

  sendKot(ctx: CommandContext, args: { orderId: Id }): Id[] {
    const order = editableOrder(ctx.d, args.orderId);
    const ids = sendPending(ctx, order);
    if (ids.length === 0) fail('There are no new items to send.');
    return ids;
  },

  /** Sends any unsent items, assigns the invoice number and locks the bill. */
  printBill(ctx: CommandContext, args: { orderId: Id }): { kotIds: Id[] } {
    const { d, now } = ctx;
    const order = openOrderOf(d, args.orderId);
    if (order.status === 'BILLED') return { kotIds: [] };
    if (activeLines(d, order.id).length === 0) fail('Add items before printing a bill.');
    assertLineDiscounts(d, order.id);
    assertBillDiscount(d, order);
    const kotIds = sendPending(ctx, order);
    if (!order.invoiceNumber) {
      const fy = financialYear(now.toISOString(), d.outlet.timezone);
      order.invoiceNumber = invoiceNumber(d.deviceCode, fy, nextSequence(d, `invoice:${fy}`));
    }
    // Invoice details are fixed when issued, so a later edit to the customer does not change them.
    const customer = order.customerId ? d.customers[order.customerId] : undefined;
    order.buyer = customer?.gstin ? { name: customer.name, gstin: customer.gstin, address: customer.address ?? '' } : null;
    order.status = 'BILLED';
    order.billedAt = now.toISOString();
    refreshTables(d, order);
    if (orderTotals(d, order.id).grandTotalPaise === 0) finaliseSale(ctx, order, 0);
    return { kotIds };
  },

  reopenBill({ d }: CommandContext, args: { orderId: Id }): void {
    const order = openOrderOf(d, args.orderId);
    if (order.status !== 'BILLED') fail('The bill is not printed.');
    if (paidPaise(d, order.id) > 0) fail('Payments are recorded, so the bill cannot be reopened.');
    order.status = 'KOT_SENT';
    order.billedAt = null;
    delete d.splitPlans[order.id];
    refreshTables(d, order);
  },

  setSplitPlan({ d }: CommandContext, args: { orderId: Id; amounts: Paise[] | null }): void {
    const order = openOrderOf(d, args.orderId);
    if (order.status !== 'BILLED') fail('Print the bill before splitting it.');
    if (paidPaise(d, order.id) > 0) fail('The split cannot change after a payment.');
    if (!args.amounts) {
      delete d.splitPlans[order.id];
      return;
    }
    const problem = validateCustomSplit(orderTotals(d, order.id).grandTotalPaise, args.amounts);
    if (problem) fail(problem);
    d.splitPlans[order.id] = [...args.amounts];
  },

  recordPayment(ctx: CommandContext, args: {
    orderId: Id; method: PaymentMethod; amountPaise: Paise; splitBillIndex?: number;
    transactionRef?: string; tipAmountPaise?: Paise;
  }): { settled: boolean } {
    const { d, now } = ctx;
    const order = openOrderOf(d, args.orderId);
    if (order.status !== 'BILLED') fail('Print the bill before taking payment.');
    const total = orderTotals(d, order.id).grandTotalPaise;
    const due = total - paidPaise(d, order.id);
    const tip = args.tipAmountPaise ?? 0;
    if (!Number.isInteger(args.amountPaise) || args.amountPaise <= 0) fail('Enter an amount above zero.');
    if (!Number.isInteger(tip) || tip < 0) fail('The tip cannot be negative.');
    if (args.amountPaise > due) fail('The amount is more than is due.');
    const splitBillIndex = args.splitBillIndex ?? 1;
    const plan = d.splitPlans[order.id];
    if (plan) {
      const share = plan[splitBillIndex - 1] ?? fail('That split does not exist.');
      const paidOnSplit = paymentsOf(d, order.id)
        .filter((p) => p.splitBillIndex === splitBillIndex)
        .reduce((a, p) => a + p.amountPaise, 0);
      if (args.amountPaise > share - paidOnSplit) fail('The amount is more than this split owes.');
    }
    const id = ctx.newId();
    d.payments[id] = {
      id, orderId: order.id, splitBillIndex, paymentMethod: args.method, amountPaise: args.amountPaise,
      transactionRef: args.transactionRef?.trim() || null, tipAmountPaise: tip, paidAt: now.toISOString(),
    };
    const settled = args.amountPaise === due;
    if (settled) finaliseSale(ctx, order, total);
    return { settled };
  },

  /** Undoes a payment recorded in error, while the bill is still open. */
  reversePayment({ d, now }: CommandContext, args: { paymentId: Id; reason: string }): void {
    const payment = must(d.payments[args.paymentId], 'Payment');
    openOrderOf(d, payment.orderId);
    if (payment.reversedAt) fail('This payment is already reversed.');
    payment.reversalReason = args.reason.trim() || fail('Give a reason for reversing the payment.');
    payment.reversedAt = now.toISOString();
  },

  cancelOrder({ d }: CommandContext, args: { orderId: Id; reason: string }): void {
    const order = openOrderOf(d, args.orderId);
    const reason = args.reason.trim() || fail('Give a reason for cancelling.');
    if (paidPaise(d, order.id) > 0) fail('Reverse the payments before cancelling.');
    const lines = linesOf(d, order.id);
    if (lines.some((l) => l.itemStatus !== 'PENDING_KOT' && l.itemStatus !== 'CANCELLED')) {
      fail('Void the items already sent to the kitchen first.');
    }
    for (const line of lines) line.itemStatus = 'CANCELLED';
    order.status = 'CANCELLED';
    order.cancelReason = reason;
    delete d.splitPlans[order.id];
    const wasServed = Object.values(d.kots).some((k) => k.orderId === order.id);
    if (order.tableId) {
      closeSeatings(d, order.tableId, 'CANCELLED');
      releaseTables(d, order.tableId, wasServed ? 'DIRTY_CLEANING' : 'AVAILABLE');
    }
    if (d.counterOrderId === order.id) d.counterOrderId = null;
  },

  markClean({ d }: CommandContext, args: { tableId: Id }): void {
    const table = must(d.tables[args.tableId], 'Table');
    if (table.status !== 'DIRTY_CLEANING') fail('This table is not waiting for cleaning.');
    setTableState(table, 'AVAILABLE');
  },

  /** Joins `sourceId` (and anything already merged into it) onto `targetId`. */
  mergeTables({ d }: CommandContext, args: { sourceId: Id; targetId: Id }): void {
    if (args.sourceId === args.targetId) fail('Choose two different tables.');
    const source = must(d.tables[args.sourceId], 'Table');
    const target = must(d.tables[args.targetId], 'Table');
    if (source.isArchived || target.isArchived) fail('That table has been removed.');
    if (source.mergedParentTableId || target.mergedParentTableId) fail('One of these tables is already merged.');
    for (const table of [source, target]) {
      if (table.status === 'DIRTY_CLEANING') fail(`Table ${table.tableNumber} needs cleaning first.`);
      if (table.status === 'BILL_PRINTED') fail(`Table ${table.tableNumber} has a printed bill. Settle or reopen it.`);
    }
    const from = source.activeOrderId ? openOrderOf(d, source.activeOrderId) : null;
    let into = target.activeOrderId ? openOrderOf(d, target.activeOrderId) : null;
    const members = groupOf(d, source.id);
    const seatedAt = [source.seatedAt, target.seatedAt].filter((v): v is string => v !== null).sort()[0] ?? null;

    if (from && into) {
      if (from.billDiscount) fail(`Remove the bill discount on table ${source.tableNumber} before merging.`);
      for (const line of linesOf(d, from.id)) line.orderId = into.id;
      for (const kot of Object.values(d.kots)) if (kot.orderId === from.id) kot.orderId = into.id;
      into.paxCount += from.paxCount;
      into.customerId ??= from.customerId;
      if (activeLines(d, into.id).some((l) => l.itemStatus !== 'PENDING_KOT')) into.status = 'KOT_SENT';
      from.status = 'CANCELLED';
      from.cancelReason = `Merged into table ${target.tableNumber}`;
    } else if (from) {
      from.tableId = target.id;
      target.activeOrderId = from.id;
      into = from;
    }

    for (const member of members) {
      member.mergedParentTableId = target.id;
      member.activeOrderId = null;
    }
    target.seatedAt = seatedAt;
    target.assignedWaiterId ??= source.assignedWaiterId;
    for (const member of groupOf(d, target.id)) {
      member.seatedAt = seatedAt;
      setTableState(member, into ? member.status : 'AVAILABLE');
    }
    if (into) refreshTables(d, into);
  },

  /** Detaches every merged table; the order stays on the main table. */
  unmergeTables({ d }: CommandContext, args: { parentId: Id }): void {
    const [parent, ...children] = groupOf(d, args.parentId);
    if (children.length === 0) fail('Nothing is merged into this table.');
    if (parent!.status === 'BILL_PRINTED') fail('Settle or reopen the bill before unmerging.');
    // The order stays on the main table, so its seated guests do too.
    for (const r of seatingsAt(d, children)) r.assignedTableId = parent!.id;
    for (const child of children) {
      child.mergedParentTableId = null;
      child.seatedAt = null;
      child.assignedWaiterId = null;
      setTableState(child, 'AVAILABLE');
    }
  },

  transferOrder({ d }: CommandContext, args: { fromId: Id; toId: Id }): void {
    const from = must(d.tables[args.fromId], 'Table');
    const to = must(d.tables[args.toId], 'Table');
    const orderId = from.activeOrderId ?? fail('There is no order to transfer.');
    const order = openOrderOf(d, orderId);
    if (to.id === from.id) fail('Choose a different table.');
    if (to.isArchived || (to.status !== 'AVAILABLE' && to.status !== 'RESERVED') || to.mergedParentTableId || groupOf(d, to.id).length > 1) {
      fail(`Table ${to.tableNumber} is not free.`);
    }
    const { seatedAt, assignedWaiterId, status } = from;
    for (const r of seatingsAt(d, groupOf(d, from.id))) r.assignedTableId = to.id;
    releaseTables(d, from.id, 'DIRTY_CLEANING');
    order.tableId = to.id;
    to.activeOrderId = order.id;
    to.seatedAt = seatedAt;
    to.assignedWaiterId = assignedWaiterId;
    setTableState(to, status);
  },

  moveTable({ d }: CommandContext, args: { tableId: Id; posX: number; posY: number }): void {
    const table = must(d.tables[args.tableId], 'Table');
    table.posX = args.posX;
    table.posY = args.posY;
    keepOnFloor(table);
    table.version += 1;
  },

  reshapeTable({ d }: CommandContext, args: {
    tableId: Id; rotateBy?: number; widthPx?: number; heightPx?: number;
  }): void {
    const table = must(d.tables[args.tableId], 'Table');
    const clamp = (n: number) => Math.min(240, Math.max(80, Math.round(n)));
    if (args.rotateBy) table.rotationDeg = (((table.rotationDeg + args.rotateBy) % 360) + 360) % 360;
    if (args.widthPx !== undefined) table.widthPx = clamp(args.widthPx);
    if (args.heightPx !== undefined) table.heightPx = clamp(args.heightPx);
    keepOnFloor(table);
    table.version += 1;
  },

  createReservation(ctx: CommandContext, args: {
    type: ReservationType; guestName: string; guestPhone: string; partySize: number;
    reservationTime?: string; assignedTableId?: Id | null; specialRequests?: string;
  }): Id {
    const { d, now } = ctx;
    const guestName = args.guestName.trim() || fail('Enter the guest name.');
    const guestPhone = cleanPhone(args.guestPhone);
    if (!Number.isInteger(args.partySize) || args.partySize < 1 || args.partySize > 500) fail('Party size must be 1-500.');
    const advance = args.type === 'ADVANCE_BOOKING';
    const time = advance ? args.reservationTime || fail('Choose the booking time.') : now.toISOString();
    if (advance && new Date(time).getTime() < now.getTime() - 15 * 60_000) fail('The booking time is in the past.');
    const tableId = advance ? (args.assignedTableId ?? null) : null;
    if (tableId) {
      const table = must(d.tables[tableId], 'Table');
      if (table.isArchived) fail(`Table ${table.tableNumber} has been removed.`);
      if (table.seatingCapacity < args.partySize) fail(`Table ${table.tableNumber} seats only ${table.seatingCapacity}.`);
      assertNoBookingClash(d, tableId, time, 90, null);
    }
    const id = ctx.newId();
    d.reservations[id] = {
      id, outletId: d.outlet.id,
      customerId: Object.values(d.customers).find((c) => phoneKey(c.phone) === phoneKey(guestPhone))?.id ?? null,
      guestName, guestPhone, partySize: args.partySize, reservationType: args.type, reservationTime: time,
      durationMinutes: 90, assignedTableId: tableId, status: tableId ? 'CONFIRMED' : 'PENDING',
      specialRequests: args.specialRequests?.trim() ?? '', whatsappReminderSent: false,
    };
    return id;
  },

  setReservationStatus({ d, now }: CommandContext, args: { reservationId: Id; status: Extract<ReservationStatus, 'CONFIRMED' | 'NO_SHOW' | 'CANCELLED'> }): void {
    const r = must(d.reservations[args.reservationId], 'Reservation');
    if (r.status !== 'PENDING' && r.status !== 'CONFIRMED') fail('This reservation can no longer change.');
    if (args.status === 'NO_SHOW' && !isDue(r.reservationTime, now)) fail('That booking is not due yet.');
    if (args.status === 'CONFIRMED' && r.assignedTableId) {
      assertNoBookingClash(d, r.assignedTableId, r.reservationTime, r.durationMinutes, r.id);
    }
    r.status = args.status;
  },

  /** Seats a booking or walk-in. Without `tableId`, the best fitting free table is used. */
  seatReservation(ctx: CommandContext, args: { reservationId: Id; tableId?: Id }): { tableId: Id; orderId: Id } {
    const { d, now } = ctx;
    const r = must(d.reservations[args.reservationId], 'Reservation');
    if (r.status !== 'PENDING' && r.status !== 'CONFIRMED') fail('This guest cannot be seated again.');
    if (!isDue(r.reservationTime, now)) fail('That booking is not due yet.');
    const reservations = Object.values(d.reservations);
    const turnMinutes = expectedTurnMinutes(d.turnHistory, r.partySize);
    const free = (id: Id | null) => {
      const t = id ? d.tables[id] : undefined;
      return t && !t.isArchived && t.status === 'AVAILABLE' && !t.mergedParentTableId ? t.id : null;
    };
    const tableId = args.tableId ?? free(r.assignedTableId) ??
      bestFitTable(liveTables(d), reservations, r.partySize, now, { turnMinutes, reservationId: r.id })?.id ??
      fail(`No free table seats ${r.partySize} right now.`);
    const table = must(d.tables[tableId], 'Table');
    if (table.isArchived || table.status !== 'AVAILABLE' || table.mergedParentTableId) fail(`Table ${tableLabel(d, table.id)} is not free.`);
    const order = ensureOrderFor(ctx, { tableId }, r.partySize);
    order.customerId = r.customerId;
    r.assignedTableId = tableId;
    r.status = 'SEATED';
    return { tableId, orderId: order.id };
  },
};
