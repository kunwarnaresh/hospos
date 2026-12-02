// Suppliers, purchase orders, goods receiving and stock corrections. Every change to
// stock other than a sale is written to the stock ledger (`stockMovements`); sales
// take stock through the recipes when the kitchen ticket is sent.
import {
  GSTIN_PATTERN,
  type Id, type InventoryItem, type PurchaseOrder, type PurchaseOrderLine, type StockMovementKind,
} from '@hospos/shared';
import { fail, must, type CommandContext, type PosData } from './domain';

const MAX_PAISE = 99_999_999_99;
const MAX_LINES = 100;

function text(value: string, label: string, max: number, required = true): string {
  const clean = (value ?? '').trim();
  if (required && !clean) fail(`Enter the ${label}.`);
  if (clean.length > max) fail(`The ${label} is too long (${max} characters at most).`);
  return clean;
}

/** A quantity with up to three decimals. */
function quantity(value: number, label: string, allowNegative = false): number {
  const limit = 999_999;
  if (!Number.isFinite(value) || Math.abs(value) > limit || (!allowNegative && value < 0)) fail(`Enter a valid ${label}.`);
  return round3(value);
}

const round3 = (value: number) => Math.round(value * 1000) / 1000;

function cost(value: number): number {
  if (!Number.isInteger(value) || value < 0 || value > MAX_PAISE) fail('Enter a valid cost.');
  return value;
}

/** Weighted average cost after adding `added` units bought at `unitCostPaise`. */
export function averageCost(item: InventoryItem, added: number, unitCostPaise: number): number {
  const before = Math.max(item.currentStock, 0);
  if (before + added <= 0) return item.avgCostPerUnitPaise;
  return Math.round((before * item.avgCostPerUnitPaise + added * unitCostPaise) / (before + added));
}

/** Changes an item's stock and writes the change to the ledger. */
export function recordMovement(ctx: CommandContext, item: InventoryItem, kind: StockMovementKind, change: number, extra: {
  unitCostPaise?: number; reason?: string; supplierId?: Id | null; purchaseOrderId?: Id | null; invoiceRef?: string;
} = {}): void {
  const { d } = ctx;
  const stockAfter = round3(item.currentStock + change);
  if (stockAfter < 0) fail(`Not enough ${item.name} in stock: ${item.currentStock} ${item.unitOfMeasure.toLowerCase()} left.`);
  if (change > 0 && extra.unitCostPaise !== undefined) item.avgCostPerUnitPaise = averageCost(item, change, extra.unitCostPaise);
  item.currentStock = stockAfter;
  const id = ctx.newId();
  d.stockMovements[id] = {
    id, inventoryItemId: item.id, kind, quantityChange: round3(change), stockAfter,
    unitCostPaise: extra.unitCostPaise ?? item.avgCostPerUnitPaise, reason: extra.reason ?? '',
    supplierId: extra.supplierId ?? null, purchaseOrderId: extra.purchaseOrderId ?? null,
    invoiceRef: extra.invoiceRef ?? '', staffId: d.currentStaffId, at: ctx.now.toISOString(),
  };
}

export const OPEN_PO_STATUSES: ReadonlySet<PurchaseOrder['status']> = new Set(['DRAFT', 'ORDERED', 'PARTLY_RECEIVED']);

export const purchaseOrderTotal = (po: PurchaseOrder): number =>
  po.lines.reduce((sum, l) => sum + Math.round(l.quantityOrdered * l.unitCostPaise), 0);

/** Quantity still expected from orders already placed. */
export function onOrder(d: PosData, inventoryItemId: Id): number {
  let total = 0;
  for (const po of Object.values(d.purchaseOrders)) {
    if (po.status !== 'ORDERED' && po.status !== 'PARTLY_RECEIVED') continue;
    for (const l of po.lines) {
      if (l.inventoryItemId === inventoryItemId) total += Math.max(l.quantityOrdered - l.quantityReceived, 0);
    }
  }
  return round3(total);
}

/** The supplier who last delivered this item, and at what cost. */
export function lastPurchase(d: PosData, inventoryItemId: Id): { supplierId: Id | null; unitCostPaise: number } | null {
  let latest: { at: string; supplierId: Id | null; unitCostPaise: number } | null = null;
  for (const m of Object.values(d.stockMovements)) {
    if (m.kind !== 'RECEIVED' || m.inventoryItemId !== inventoryItemId) continue;
    if (!latest || m.at > latest.at) latest = { at: m.at, supplierId: m.supplierId, unitCostPaise: m.unitCostPaise };
  }
  return latest && { supplierId: latest.supplierId, unitCostPaise: latest.unitCostPaise };
}

export interface ReorderSuggestion {
  item: InventoryItem;
  onOrder: number;
  /** Enough to reach twice the reorder level, less what is already on order. */
  suggested: number;
  supplierId: Id | null;
  unitCostPaise: number;
}

/** Items at or below their reorder level that are not already covered by open orders. */
export function reorderSuggestions(d: PosData): ReorderSuggestion[] {
  const result: ReorderSuggestion[] = [];
  for (const item of Object.values(d.inventory)) {
    if (item.reorderLevel <= 0 || item.currentStock > item.reorderLevel) continue;
    const coming = onOrder(d, item.id);
    const suggested = round3(item.reorderLevel * 2 - item.currentStock - coming);
    if (suggested <= 0) continue;
    const last = lastPurchase(d, item.id);
    result.push({
      item, onOrder: coming, suggested, supplierId: last?.supplierId ?? null,
      unitCostPaise: last?.unitCostPaise ?? item.avgCostPerUnitPaise,
    });
  }
  return result.sort((a, b) => a.item.name.localeCompare(b.item.name));
}

export const stockValuePaise = (d: PosData): number =>
  Object.values(d.inventory).reduce((sum, i) => sum + Math.round(Math.max(i.currentStock, 0) * i.avgCostPerUnitPaise), 0);

function nextPoNumber(d: PosData): string {
  const used = Object.values(d.purchaseOrders)
    .map((po) => Number(/^PO-(\d+)$/.exec(po.poNumber)?.[1] ?? 0));
  return `PO-${String(Math.max(0, ...used) + 1).padStart(4, '0')}`;
}

function activeSupplier(d: PosData, id: Id) {
  const supplier = must(d.suppliers[id], 'Supplier');
  if (!supplier.isActive) fail(`${supplier.name} is not in use. Turn the supplier back on first.`);
  return supplier;
}

function checkLines<T extends { inventoryItemId: Id }>(d: PosData, lines: readonly T[]): void {
  if (!Array.isArray(lines) || lines.length === 0) fail('Add at least one stock item.');
  if (lines.length > MAX_LINES) fail(`An order can have ${MAX_LINES} items at most.`);
  const seen = new Set<Id>();
  for (const line of lines) {
    const item = must(d.inventory[line.inventoryItemId], 'Stock item');
    if (seen.has(item.id)) fail(`${item.name} is listed twice.`);
    seen.add(item.id);
  }
}

type NewLine = { inventoryItemId: Id; quantity: number; unitCostPaise: number };

export const purchasingCommands = {
  // ── Suppliers ─────────────────────────────────────────────────────────

  saveSupplier(ctx: CommandContext, args: {
    id?: Id; name: string; contactName: string; phone: string; email: string; gstin: string; address: string;
    leadTimeDays: number;
  }): Id {
    const { d } = ctx;
    const id = args.id ?? ctx.newId();
    const before = args.id ? must(d.suppliers[args.id], 'Supplier') : undefined;
    const name = text(args.name, 'supplier name', 160);
    if (Object.values(d.suppliers).some((s) => s.id !== id && s.name.trim().toLowerCase() === name.toLowerCase())) {
      fail(`There is already a supplier called ${name}.`);
    }
    const phone = text(args.phone, 'phone number', 20, false);
    if (phone && !/^\+?[0-9 -]{5,20}$/.test(phone)) fail('Enter a valid phone number.');
    const email = text(args.email, 'email', 254, false);
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail('Enter a valid email address.');
    const gstin = text(args.gstin, 'GSTIN', 15, false).toUpperCase();
    if (gstin && !GSTIN_PATTERN.test(gstin)) fail('The GSTIN is not in the right format.');
    if (!Number.isInteger(args.leadTimeDays) || args.leadTimeDays < 0 || args.leadTimeDays > 365) {
      fail('Delivery time must be a whole number of days from 0 to 365.');
    }
    d.suppliers[id] = {
      id, name, contactName: text(args.contactName, 'contact name', 160, false), phone, email, gstin,
      address: text(args.address, 'address', 300, false), leadTimeDays: args.leadTimeDays,
      isActive: before?.isActive ?? true,
    };
    return id;
  },

  setSupplierActive({ d }: CommandContext, args: { id: Id; isActive: boolean }): void {
    const supplier = must(d.suppliers[args.id], 'Supplier');
    if (!args.isActive && Object.values(d.purchaseOrders).some((po) => po.supplierId === supplier.id && OPEN_PO_STATUSES.has(po.status))) {
      fail(`${supplier.name} has open purchase orders. Receive or cancel them first.`);
    }
    supplier.isActive = args.isActive;
  },

  // ── Purchase orders ───────────────────────────────────────────────────

  /** Creates a draft, or replaces the contents of one that has not been placed yet. */
  savePurchaseOrder(ctx: CommandContext, args: {
    id?: Id; supplierId: Id; expectedDate: string | null; notes: string; lines: NewLine[];
  }): Id {
    const { d } = ctx;
    const before = args.id ? must(d.purchaseOrders[args.id], 'Purchase order') : undefined;
    if (before && before.status !== 'DRAFT') fail(`${before.poNumber} has been placed and can no longer be changed.`);
    activeSupplier(d, args.supplierId);
    checkLines(d, args.lines);
    const expectedDate = args.expectedDate || null;
    if (expectedDate && !/^\d{4}-\d{2}-\d{2}$/.test(expectedDate)) fail('Enter the delivery date as YYYY-MM-DD.');
    const lines: PurchaseOrderLine[] = args.lines.map((l) => {
      const ordered = quantity(l.quantity, 'quantity');
      if (ordered <= 0) fail(`Enter a quantity for ${d.inventory[l.inventoryItemId]!.name}.`);
      return { id: ctx.newId(), inventoryItemId: l.inventoryItemId, quantityOrdered: ordered, quantityReceived: 0, unitCostPaise: cost(l.unitCostPaise) };
    });
    const id = before?.id ?? ctx.newId();
    d.purchaseOrders[id] = {
      id, poNumber: before?.poNumber ?? nextPoNumber(d), supplierId: args.supplierId, status: 'DRAFT', lines,
      expectedDate, notes: text(args.notes, 'notes', 500, false),
      createdAt: before?.createdAt ?? ctx.now.toISOString(), createdBy: before?.createdBy ?? d.currentStaffId,
      orderedAt: null, closedAt: null, closeReason: null,
    };
    return id;
  },

  /** Marks the order as sent to the supplier. Its contents are then fixed. */
  placePurchaseOrder(ctx: CommandContext, args: { id: Id }): void {
    const po = must(ctx.d.purchaseOrders[args.id], 'Purchase order');
    if (po.status !== 'DRAFT') fail(`${po.poNumber} has already been placed.`);
    activeSupplier(ctx.d, po.supplierId);
    po.status = 'ORDERED';
    po.orderedAt = ctx.now.toISOString();
  },

  /** Books what was delivered. Lines left out, or with quantity 0, were not delivered this time. */
  receivePurchaseOrder(ctx: CommandContext, args: {
    id: Id; invoiceRef: string; lines: Array<{ lineId: Id; quantity: number; unitCostPaise: number }>;
  }): void {
    const { d } = ctx;
    const po = must(d.purchaseOrders[args.id], 'Purchase order');
    if (!OPEN_PO_STATUSES.has(po.status)) fail(`${po.poNumber} is closed.`);
    const invoiceRef = text(args.invoiceRef, 'bill number', 64, false);
    if (!Array.isArray(args.lines) || args.lines.length > MAX_LINES) fail('Enter what was delivered.');
    let any = false;
    const seen = new Set<Id>();
    for (const received of args.lines) {
      const line = po.lines.find((l) => l.id === received.lineId) ?? fail('That item is not on this order.');
      if (seen.has(line.id)) fail('An item is listed twice.');
      seen.add(line.id);
      const qty = quantity(received.quantity, 'quantity received');
      if (qty === 0) continue;
      const item = must(d.inventory[line.inventoryItemId], 'Stock item');
      const unitCostPaise = cost(received.unitCostPaise);
      recordMovement(ctx, item, 'RECEIVED', qty, {
        unitCostPaise, supplierId: po.supplierId, purchaseOrderId: po.id, invoiceRef, reason: po.poNumber,
      });
      line.quantityReceived = round3(line.quantityReceived + qty);
      any = true;
    }
    if (!any) fail('Enter the quantity delivered for at least one item.');
    po.orderedAt ??= ctx.now.toISOString();
    const complete = po.lines.every((l) => l.quantityReceived >= l.quantityOrdered - 1e-9);
    po.status = complete ? 'RECEIVED' : 'PARTLY_RECEIVED';
    if (complete) po.closedAt = ctx.now.toISOString();
  },

  /** Cancels an order with nothing received, or closes one whose remaining items will not come. */
  closePurchaseOrder(ctx: CommandContext, args: { id: Id; reason: string }): void {
    const po = must(ctx.d.purchaseOrders[args.id], 'Purchase order');
    if (!OPEN_PO_STATUSES.has(po.status)) fail(`${po.poNumber} is already closed.`);
    po.closeReason = text(args.reason, 'reason', 300);
    po.status = po.status === 'PARTLY_RECEIVED' ? 'CLOSED' : 'CANCELLED';
    po.closedAt = ctx.now.toISOString();
  },

  // ── Stock without an order ────────────────────────────────────────────

  /** Goods bought without a purchase order, for example at the market. */
  receiveStock(ctx: CommandContext, args: { supplierId: Id | null; invoiceRef: string; lines: NewLine[] }): void {
    const { d } = ctx;
    if (args.supplierId) activeSupplier(d, args.supplierId);
    checkLines(d, args.lines);
    const invoiceRef = text(args.invoiceRef, 'bill number', 64, false);
    for (const line of args.lines) {
      const item = d.inventory[line.inventoryItemId]!;
      const qty = quantity(line.quantity, 'quantity');
      if (qty <= 0) fail(`Enter the quantity of ${item.name} received.`);
      recordMovement(ctx, item, 'RECEIVED', qty, {
        unitCostPaise: cost(line.unitCostPaise), supplierId: args.supplierId, invoiceRef,
      });
    }
  },

  /** Wastage takes stock away; an adjustment corrects it either way. Both need a reason. */
  adjustStock(ctx: CommandContext, args: {
    inventoryItemId: Id; kind: 'WASTAGE' | 'ADJUSTMENT'; quantityChange: number; reason: string;
  }): void {
    const item = must(ctx.d.inventory[args.inventoryItemId], 'Stock item');
    if (args.kind !== 'WASTAGE' && args.kind !== 'ADJUSTMENT') fail('Choose wastage or adjustment.');
    const change = quantity(args.quantityChange, 'quantity', true);
    if (change === 0) fail('Enter a quantity other than zero.');
    if (args.kind === 'WASTAGE' && change > 0) fail('Wastage takes stock away. Enter the quantity wasted.');
    recordMovement(ctx, item, args.kind, change, { reason: text(args.reason, 'reason', 300) });
  },

  /** A stock take: sets each counted item to what was found and records the difference. */
  countStock(ctx: CommandContext, args: { counts: Array<{ inventoryItemId: Id; counted: number }>; note: string }): void {
    const { d } = ctx;
    if (!Array.isArray(args.counts) || args.counts.length === 0) fail('Enter at least one count.');
    if (args.counts.length > 1000) fail('Too many counts at once.');
    const note = text(args.note, 'note', 300, false);
    const seen = new Set<Id>();
    for (const entry of args.counts) {
      const item = must(d.inventory[entry.inventoryItemId], 'Stock item');
      if (seen.has(item.id)) fail(`${item.name} is counted twice.`);
      seen.add(item.id);
      const counted = quantity(entry.counted, `count for ${item.name}`);
      const change = round3(counted - item.currentStock);
      if (change !== 0) recordMovement(ctx, item, 'COUNT', change, { reason: note || 'Stock count' });
    }
  },
};
