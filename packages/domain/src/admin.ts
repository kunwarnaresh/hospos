// Master data commands: restaurant, menu, floor, stock, staff, roles, coupons and
// customers. Records that old bills point at are archived, never deleted.
import {
  ALL_PERMISSIONS, DIETARY_TYPES, GST_RATES_BPS, GSTIN_PATTERN, KDS_STATIONS, SELECTION_TYPES, STAFF_ROLES,
  TABLE_SHAPES, TAX_SCHEMES, UNITS_OF_MEASURE,
  type Discount, type DietaryType, type Id, type KdsStation, type Outlet, type Permission,
  type SelectionType, type StaffRole, type TableShape, type UnitOfMeasure,
} from '@hospos/shared';
import { currentStaff, isActiveStaff, permissionsOf } from './access';
import {
  cleanPhone, CLOSED, fail, FLOOR_HEIGHT, FLOOR_WIDTH, groupOf, must, phoneKey,
  type CommandContext, type PosData,
} from './domain';
import { OPEN_PO_STATUSES, recordMovement } from './purchasing';
import { liveTables } from './selectors';

const MAX_PAISE = 99_999_999_99;

function text(value: string, label: string, max: number, required = true): string {
  const clean = value.trim();
  if (required && !clean) fail(`Enter the ${label}.`);
  if (clean.length > max) fail(`The ${label} is too long (${max} characters at most).`);
  return clean;
}

function whole(value: number, label: string, min: number, max: number): number {
  if (!Number.isInteger(value) || value < min || value > max) fail(`${label} must be a whole number from ${min} to ${max}.`);
  return value;
}

function paise(value: number, label: string): number {
  if (!Number.isInteger(value) || value < 0 || value > MAX_PAISE) fail(`Enter a valid ${label}.`);
  return value;
}

/** A quantity with up to three decimals. */
function amount(value: number, label: string, max = 999_999_999): number {
  if (!Number.isFinite(value) || value < 0 || value > max) fail(`Enter a valid ${label}.`);
  return Math.round(value * 1000) / 1000;
}

function oneOf<T extends string>(value: T, allowed: readonly T[], label: string): T {
  if (!allowed.includes(value)) fail(`Choose a valid ${label}.`);
  return value;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Creates or updates the record with `id`, returning its id. */
function idFor(ctx: CommandContext, records: Record<Id, unknown>, id: Id | undefined, what: string): Id {
  if (id === undefined) return ctx.newId();
  must(records[id], what);
  return id;
}

/** Nobody may manage someone who can do more than they can. */
function assertWithinOwnPower(d: PosData, permissions: readonly Permission[], action: string): void {
  const mine = permissionsOf(d);
  if (permissions.some((p) => !mine.includes(p))) fail(`You cannot ${action}: it needs more access than your role has.`);
}

const activeOwners = (d: PosData) =>
  Object.values(d.staff).filter((s) => s.role === 'OWNER' && isActiveStaff(s) && s.pinHash);

function assertOwnerRemains(d: PosData): void {
  if (activeOwners(d).length === 0) fail('At least one active owner with a PIN is needed.');
}

// New tables are placed on the first clear spot of the zone's floor plan.
function freeSpot(d: PosData, zoneId: Id, width: number, height: number): { posX: number; posY: number } {
  const others = liveTables(d).filter((t) => t.zoneId === zoneId);
  const clear = (x: number, y: number) => others.every((t) =>
    x + width + 10 <= t.posX || t.posX + t.widthPx + 10 <= x || y + height + 10 <= t.posY || t.posY + t.heightPx + 10 <= y);
  for (let posY = 40; posY + height <= FLOOR_HEIGHT; posY += 30) {
    for (let posX = 40; posX + width <= FLOOR_WIDTH; posX += 30) {
      if (clear(posX, posY)) return { posX, posY };
    }
  }
  return fail('This zone has no room for another table. Make space on the floor plan or add a zone.');
}

function sizeFor(shape: TableShape, seats: number) {
  const widthPx = shape === 'RECTANGLE' ? 200 : seats > 4 ? 140 : 130;
  return { widthPx, heightPx: shape === 'RECTANGLE' ? 130 : widthPx };
}

export type OutletDetails = Pick<Outlet,
  'outletName' | 'outletCode' | 'addressLine1' | 'city' | 'state' | 'pincode' | 'gstin' | 'fssaiNumber' |
  'phone' | 'taxScheme' | 'upiVpa' | 'serviceChargeBps' | 'isDemo'> & { deviceCode: string };

export const adminCommands = {
  updateOutlet({ d }: CommandContext, args: OutletDetails): void {
    const gstin = args.gstin.trim().toUpperCase();
    const fssai = args.fssaiNumber.trim();
    const upi = args.upiVpa.trim();
    const pincode = args.pincode.trim();
    const phone = text(args.phone, 'phone number', 20);
    const deviceCode = args.deviceCode.trim().toUpperCase();
    const taxScheme = oneOf(args.taxScheme, TAX_SCHEMES, 'tax type');
    if (!/^[0-9]{6}$/.test(pincode)) fail('The PIN code must be 6 digits.');
    if (!/^\+?[0-9 -]{5,20}$/.test(phone)) fail('Enter a valid phone number.');
    if (gstin && !GSTIN_PATTERN.test(gstin)) fail('The GSTIN is not in the right format.');
    if (!gstin && (taxScheme === 'REGULAR_GST' || taxScheme === 'COMPOSITION_GST')) fail('A GSTIN is needed for GST billing.');
    if (fssai && !/^[0-9]{14}$/.test(fssai)) fail('The FSSAI number must be 14 digits.');
    if (upi && !/^[\w.-]{2,}@[a-zA-Z][\w.-]+$/.test(upi)) fail('The UPI ID should look like name@bank.');
    // Invoice numbers are limited to 16 characters, which leaves 4 for the series.
    if (!/^[A-Z0-9]{1,4}$/.test(deviceCode)) fail('The invoice series must be 1 to 4 letters or digits.');

    if (taxScheme !== d.outlet.taxScheme) {
      if (Object.values(d.orders).some((o) => !CLOSED.has(o.status))) {
        fail('Settle or cancel all open orders before changing the tax type.');
      }
      // Keep earlier bills on the tax type they were issued with.
      for (const order of Object.values(d.orders)) order.taxScheme ??= d.outlet.taxScheme;
    }
    d.deviceCode = deviceCode;
    Object.assign(d.outlet, {
      outletName: text(args.outletName, 'restaurant name', 160),
      outletCode: text(args.outletCode, 'outlet code', 20),
      addressLine1: text(args.addressLine1, 'address', 200),
      city: text(args.city, 'city', 80),
      state: text(args.state, 'state', 80),
      pincode, phone, gstin, fssaiNumber: fssai, taxScheme, upiVpa: upi,
      serviceChargeBps: whole(args.serviceChargeBps, 'Service charge (in hundredths of a percent)', 0, 10_000),
      isDemo: !!args.isDemo,
    });
  },

  setRequireSignIn({ d }: CommandContext, args: { required: boolean }): void {
    if (args.required && !currentStaff(d)?.pinHash) fail('Set your own PIN first, or you could not sign in again.');
    d.settings.requireSignIn = args.required;
  },

  // ── Menu ──────────────────────────────────────────────────────────────

  saveCategory(ctx: CommandContext, args: { id?: Id; name: string; kdsStation: KdsStation; sortOrder: number }): Id {
    const { d } = ctx;
    const name = text(args.name, 'category name', 100);
    const id = idFor(ctx, d.categories, args.id, 'Category');
    if (Object.values(d.categories).some((c) => c.id !== id && c.isActive && same(c.name, name))) {
      fail(`There is already a category called ${name}.`);
    }
    d.categories[id] = {
      id, outletId: d.outlet.id, parentCategoryId: d.categories[id]?.parentCategoryId ?? null, name,
      kdsStation: oneOf(args.kdsStation, KDS_STATIONS, 'kitchen station'),
      sortOrder: whole(args.sortOrder, 'Position', 0, 9999), isActive: true,
    };
    return id;
  },

  removeCategory({ d }: CommandContext, args: { id: Id }): void {
    const category = must(d.categories[args.id], 'Category');
    if (Object.values(d.items).some((i) => i.categoryId === category.id && !i.isArchived)) {
      fail(`Move or remove the items in ${category.name} first.`);
    }
    category.isActive = false;
  },

  saveItem(ctx: CommandContext, args: {
    id?: Id; categoryId: Id; itemCode: string; name: string; description: string; dietaryType: DietaryType;
    basePricePaise: number; packagingChargePaise: number; hsnCode: string; gstRateBps: number;
    isTaxInclusive: boolean; prepTimeMinutes: number; isAvailable: boolean; isStateVat?: boolean;
  }): Id {
    const { d } = ctx;
    const id = idFor(ctx, d.items, args.id, 'Menu item');
    const gstRateBps = whole(args.gstRateBps, 'Tax rate (in hundredths of a percent)', 0, 10_000);
    // State VAT rates differ from state to state, so only GST rates are checked.
    if (!args.isStateVat && d.outlet.taxScheme !== 'VAT' && !GST_RATES_BPS.includes(gstRateBps)) {
      fail('The GST rate must be 0, 0.25, 3, 5, 18 or 40%. Restaurant food is 5%.');
    }
    const category = must(d.categories[args.categoryId], 'Category');
    if (!category.isActive) fail('Choose a category that is in use.');
    const itemCode = text(args.itemCode, 'item code', 64);
    if (Object.values(d.items).some((i) => i.id !== id && !i.isArchived && same(i.itemCode, itemCode))) {
      fail(`Item code ${itemCode} is already used.`);
    }
    const hsnCode = args.hsnCode.trim();
    if (!/^[0-9]{4,8}$/.test(hsnCode)) fail('The HSN/SAC code must be 4 to 8 digits.');
    const basePricePaise = paise(args.basePricePaise, 'price');
    if (Object.values(d.modifiers).some((m) => m.menuItemId === id && basePricePaise + m.priceDeltaPaise < 0)) {
      fail('The price is lower than one of its option reductions.');
    }
    d.items[id] = {
      id, outletId: d.outlet.id, categoryId: category.id, itemCode,
      name: text(args.name, 'item name', 160),
      description: text(args.description, 'description', 500, false),
      dietaryType: oneOf(args.dietaryType, DIETARY_TYPES, 'food type'),
      basePricePaise,
      packagingChargePaise: paise(args.packagingChargePaise, 'packaging charge'),
      hsnCode,
      gstRateBps,
      isTaxInclusive: !!args.isTaxInclusive,
      isStateVat: !!args.isStateVat,
      prepTimeMinutes: whole(args.prepTimeMinutes, 'Preparation time', 0, 600),
      isAvailable: !!args.isAvailable,
      outOfStockUntil: null,
      imageUrl: d.items[id]?.imageUrl ?? null,
    };
    return id;
  },

  setItemAvailability({ d }: CommandContext, args: { id: Id; isAvailable: boolean }): void {
    const item = must(d.items[args.id], 'Menu item');
    item.isAvailable = args.isAvailable;
    item.outOfStockUntil = null;
  },

  removeItem({ d }: CommandContext, args: { id: Id }): void {
    must(d.items[args.id], 'Menu item').isArchived = true;
  },

  saveModifier(ctx: CommandContext, args: {
    id?: Id; menuItemId: Id; groupName: string; optionName: string; selectionType: SelectionType;
    priceDeltaPaise: number; isDefault: boolean;
  }): Id {
    const { d } = ctx;
    const item = must(d.items[args.menuItemId], 'Menu item');
    const id = idFor(ctx, d.modifiers, args.id, 'Option');
    const groupName = text(args.groupName, 'group name', 80);
    const optionName = text(args.optionName, 'option name', 80);
    const selectionType = oneOf(args.selectionType, SELECTION_TYPES, 'choice type');
    if (!Number.isInteger(args.priceDeltaPaise) || Math.abs(args.priceDeltaPaise) > MAX_PAISE) fail('Enter a valid price change.');
    if (item.basePricePaise + args.priceDeltaPaise < 0) fail('The reduction is larger than the item price.');
    const group = Object.values(d.modifiers)
      .filter((m) => m.id !== id && m.menuItemId === item.id && same(m.groupName, groupName));
    if (group.some((m) => same(m.optionName, optionName))) fail(`${groupName} already has ${optionName}.`);
    if (group.some((m) => m.selectionType !== selectionType)) fail('All options in a group must have the same choice type.');
    const isDefault = !!args.isDefault;
    if (isDefault && selectionType === 'SINGLE_MANDATORY') for (const m of group) m.isDefault = false;
    d.modifiers[id] = {
      id, menuItemId: item.id, groupName: group[0]?.groupName ?? groupName, optionName, selectionType,
      priceDeltaPaise: args.priceDeltaPaise, isDefault,
    };
    return id;
  },

  removeModifier({ d }: CommandContext, args: { id: Id }): void {
    must(d.modifiers[args.id], 'Option');
    delete d.modifiers[args.id];
    d.recipe = d.recipe.filter((r) => r.variantId !== args.id);
  },

  // ── Floor ─────────────────────────────────────────────────────────────

  saveZone(ctx: CommandContext, args: { id?: Id; zoneName: string; sortOrder: number; priceMultiplier: number }): Id {
    const { d } = ctx;
    const id = idFor(ctx, d.zones, args.id, 'Zone');
    const zoneName = text(args.zoneName, 'zone name', 80);
    if (Object.values(d.zones).some((z) => z.id !== id && same(z.zoneName, zoneName))) fail(`There is already a zone called ${zoneName}.`);
    const multiplier = Math.round(args.priceMultiplier * 100) / 100;
    if (!(multiplier >= 0.5 && multiplier <= 5)) fail('The price multiplier must be from 0.50 to 5.00.');
    d.zones[id] = { id, outletId: d.outlet.id, zoneName, sortOrder: whole(args.sortOrder, 'Position', 0, 9999), priceMultiplier: multiplier };
    return id;
  },

  removeZone({ d }: CommandContext, args: { id: Id }): void {
    const zone = must(d.zones[args.id], 'Zone');
    if (liveTables(d).some((t) => t.zoneId === zone.id)) fail(`Move or remove the tables in ${zone.zoneName} first.`);
    if (Object.keys(d.zones).length === 1) fail('At least one zone is needed.');
    delete d.zones[args.id];
  },

  saveTable(ctx: CommandContext, args: {
    id?: Id; tableNumber: string; seatingCapacity: number; shape: TableShape; zoneId: Id;
  }): Id {
    const { d } = ctx;
    const id = idFor(ctx, d.tables, args.id, 'Table');
    const existing = d.tables[id];
    const tableNumber = text(args.tableNumber, 'table number', 10).toUpperCase();
    if (liveTables(d).some((t) => t.id !== id && same(t.tableNumber, tableNumber))) fail(`Table ${tableNumber} already exists.`);
    const seats = whole(args.seatingCapacity, 'Seats', 1, 100);
    const shape = oneOf(args.shape, TABLE_SHAPES, 'shape');
    must(d.zones[args.zoneId], 'Zone');
    if (!existing) {
      const size = sizeFor(shape, seats);
      d.tables[id] = {
        id, outletId: d.outlet.id, zoneId: args.zoneId, tableNumber, seatingCapacity: seats, shape,
        ...freeSpot(d, args.zoneId, size.widthPx, size.heightPx), ...size, rotationDeg: 0,
        status: 'AVAILABLE', mergedParentTableId: null, activeOrderId: null, seatedAt: null,
        assignedWaiterId: null, version: 1,
      };
      return id;
    }
    const moved = existing.zoneId !== args.zoneId;
    const inUse = !!existing.activeOrderId || !!existing.mergedParentTableId || groupOf(d, id).length > 1;
    if (moved && inUse) fail('Finish the order or unmerge the table before moving it to another zone.');
    if (moved) Object.assign(existing, freeSpot(d, args.zoneId, existing.widthPx, existing.heightPx));
    if (shape !== existing.shape) {
      Object.assign(existing, sizeFor(shape, seats));
      existing.posX = Math.min(existing.posX, FLOOR_WIDTH - existing.widthPx);
      existing.posY = Math.min(existing.posY, FLOOR_HEIGHT - existing.heightPx);
    }
    Object.assign(existing, { tableNumber, seatingCapacity: seats, shape, zoneId: args.zoneId, version: existing.version + 1 });
    return id;
  },

  removeTable({ d }: CommandContext, args: { id: Id }): void {
    const table = must(d.tables[args.id], 'Table');
    if (table.activeOrderId || table.status !== 'AVAILABLE') fail(`Table ${table.tableNumber} is in use. Settle and clean it first.`);
    if (table.mergedParentTableId || groupOf(d, table.id).length > 1) fail('Unmerge the table first.');
    const booked = Object.values(d.reservations)
      .find((r) => r.assignedTableId === table.id && (r.status === 'PENDING' || r.status === 'CONFIRMED'));
    if (booked) fail(`${booked.guestName} has a booking on this table. Cancel or move it first.`);
    table.isArchived = true;
  },

  // ── Stock ─────────────────────────────────────────────────────────────

  saveInventory(ctx: CommandContext, args: {
    id?: Id; sku: string; name: string; unitOfMeasure: UnitOfMeasure; currentStock: number;
    reorderLevel: number; avgCostPerUnitPaise: number;
  }): Id {
    const { d } = ctx;
    const id = idFor(ctx, d.inventory, args.id, 'Stock item');
    const sku = text(args.sku, 'stock code', 64).toUpperCase();
    if (Object.values(d.inventory).some((i) => i.id !== id && same(i.sku, sku))) fail(`Stock code ${sku} is already used.`);
    const before = d.inventory[id];
    const currentStock = amount(args.currentStock, 'stock quantity');
    const item = {
      id, outletId: d.outlet.id, sku, name: text(args.name, 'stock name', 160),
      unitOfMeasure: oneOf(args.unitOfMeasure, UNITS_OF_MEASURE, 'unit'),
      currentStock: before?.currentStock ?? 0,
      reorderLevel: amount(args.reorderLevel, 'reorder level'),
      avgCostPerUnitPaise: paise(args.avgCostPerUnitPaise, 'cost'),
    };
    d.inventory[id] = item;
    // A typed quantity is a count, so it goes to the stock ledger like any other change.
    const change = Math.round((currentStock - item.currentStock) * 1000) / 1000;
    if (change !== 0) recordMovement(ctx, d.inventory[id]!, before ? 'COUNT' : 'OPENING', change, { reason: before ? 'Corrected on the stock item' : 'Opening stock' });
    return id;
  },

  removeInventory({ d }: CommandContext, args: { id: Id }): void {
    const stock = must(d.inventory[args.id], 'Stock item');
    const open = Object.values(d.purchaseOrders)
      .find((po) => OPEN_PO_STATUSES.has(po.status) && po.lines.some((l) => l.inventoryItemId === stock.id));
    if (open) fail(`${stock.name} is on ${open.poNumber}. Receive or cancel that order first.`);
    delete d.inventory[args.id];
    d.recipe = d.recipe.filter((r) => r.inventoryItemId !== args.id);
  },

  /** Adds an ingredient to a recipe, or changes its quantity if already there. */
  saveRecipeLine(ctx: CommandContext, args: {
    menuItemId: Id; inventoryItemId: Id; quantityRequired: number; wastagePercent: number;
  }): Id {
    const { d } = ctx;
    must(d.items[args.menuItemId], 'Menu item');
    must(d.inventory[args.inventoryItemId], 'Stock item');
    const quantityRequired = amount(args.quantityRequired, 'quantity', 9999);
    if (quantityRequired <= 0) fail('The quantity must be more than zero.');
    const wastagePercent = amount(args.wastagePercent, 'wastage', 100);
    const found = d.recipe.find((r) =>
      r.menuItemId === args.menuItemId && r.inventoryItemId === args.inventoryItemId && r.variantId === null);
    if (found) {
      Object.assign(found, { quantityRequired, wastagePercent });
      return found.id;
    }
    const id = ctx.newId();
    d.recipe.push({ id, menuItemId: args.menuItemId, variantId: null, inventoryItemId: args.inventoryItemId, quantityRequired, wastagePercent });
    return id;
  },

  removeRecipeLine({ d }: CommandContext, args: { id: Id }): void {
    if (!d.recipe.some((r) => r.id === args.id)) fail('Ingredient was not found.');
    d.recipe = d.recipe.filter((r) => r.id !== args.id);
  },

  // ── Coupons and customers ─────────────────────────────────────────────

  saveCoupon({ d }: CommandContext, args: {
    originalCode?: string; code: string; discount: Discount; minSubtotalPaise: number;
  }): void {
    const code = args.code.trim().toUpperCase();
    if (!/^[A-Z0-9]{3,20}$/.test(code)) fail('A coupon code is 3 to 20 letters or digits.');
    const index = args.originalCode ? d.coupons.findIndex((c) => c.code === args.originalCode) : -1;
    if (args.originalCode && index < 0) fail('Coupon was not found.');
    if (d.coupons.some((c, i) => i !== index && c.code === code)) fail(`Coupon ${code} already exists.`);
    const { type, value } = args.discount;
    if (!Number.isInteger(value) || value <= 0) fail('Enter a discount above zero.');
    if (type === 'PERCENT' && value > 10_000) fail('A discount cannot exceed 100%.');
    const minSubtotalPaise = paise(args.minSubtotalPaise, 'minimum bill');
    if (type === 'FLAT' && value > minSubtotalPaise) fail('Set a minimum bill at least as large as the amount off.');
    const coupon = { code, discount: { type: oneOf(type, ['PERCENT', 'FLAT'], 'discount type'), value }, minSubtotalPaise };
    if (index < 0) d.coupons.push(coupon);
    else d.coupons[index] = coupon;
  },

  removeCoupon({ d }: CommandContext, args: { code: string }): void {
    if (!d.coupons.some((c) => c.code === args.code)) fail('Coupon was not found.');
    d.coupons = d.coupons.filter((c) => c.code !== args.code);
  },

  saveCustomer(ctx: CommandContext, args: {
    id?: Id; name: string; phone: string; email: string; dietaryPreferences: string; gstin?: string; address?: string;
  }): Id {
    const { d } = ctx;
    const id = idFor(ctx, d.customers, args.id, 'Customer');
    const phone = cleanPhone(args.phone);
    const other = Object.values(d.customers).find((c) => c.id !== id && phoneKey(c.phone) === phoneKey(phone));
    if (other) fail(`${other.name} already has this phone number.`);
    const email = text(args.email, 'email', 254, false);
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail('Enter a valid email address.');
    const gstin = (args.gstin ?? '').trim().toUpperCase();
    if (gstin && !GSTIN_PATTERN.test(gstin)) fail('The GSTIN is not in the right format.');
    // A tax invoice to a registered buyer must show their address.
    const address = text(args.address ?? '', 'address', 200, !!gstin);
    const before = d.customers[id];
    d.customers[id] = {
      id, name: text(args.name, 'customer name', 160), phone, email: email || null,
      dietaryPreferences: text(args.dietaryPreferences, 'food preference', 255, false),
      loyaltyPoints: before?.loyaltyPoints ?? 0, totalVisits: before?.totalVisits ?? 0,
      lifetimeSpendPaise: before?.lifetimeSpendPaise ?? 0, lastVisitAt: before?.lastVisitAt ?? null,
      gstin: gstin || null, address,
    };
    return id;
  },

  removeCustomer({ d }: CommandContext, args: { id: Id }): void {
    const customer = must(d.customers[args.id], 'Customer');
    const used = customer.totalVisits > 0 ||
      Object.values(d.orders).some((o) => o.customerId === customer.id) ||
      Object.values(d.reservations).some((r) => r.customerId === customer.id);
    if (used) fail(`${customer.name} appears on orders or bookings and cannot be removed.`);
    delete d.customers[args.id];
  },

  // ── Staff and roles ───────────────────────────────────────────────────

  /** `pinHash` and `pinSalt` are computed by the caller, so a PIN is never queued or stored. */
  saveStaff(ctx: CommandContext, args: {
    id?: Id; fullName: string; role: StaffRole; pinHash?: string; pinSalt?: string;
  }): Id {
    const { d } = ctx;
    const id = idFor(ctx, d.staff, args.id, 'Staff member');
    const before = d.staff[id];
    const role = oneOf(args.role, STAFF_ROLES, 'role');
    const fullName = text(args.fullName, 'staff name', 160);
    if (before) assertWithinOwnPower(d, permissionsOf(d, { ...before, isActive: true }), `change ${before.fullName}`);
    assertWithinOwnPower(d, permissionsOf(d, { id, fullName, role }), 'give this role');
    if (before && id === d.currentStaffId && role !== before.role) fail('You cannot change your own role.');
    const hasPin = !!args.pinHash && !!args.pinSalt;
    if (!before && !hasPin) fail('Set a PIN for the new staff member.');
    d.staff[id] = {
      id, fullName, role, isActive: before?.isActive ?? true,
      pinHash: hasPin ? args.pinHash : before?.pinHash,
      pinSalt: hasPin ? args.pinSalt : before?.pinSalt,
    };
    assertOwnerRemains(d);
    return id;
  },

  setStaffActive({ d }: CommandContext, args: { id: Id; isActive: boolean }): void {
    const staff = must(d.staff[args.id], 'Staff member');
    if (staff.id === d.currentStaffId) fail('You cannot deactivate yourself.');
    assertWithinOwnPower(d, permissionsOf(d, { ...staff, isActive: true }), `change ${staff.fullName}`);
    staff.isActive = args.isActive;
    assertOwnerRemains(d);
  },

  saveRolePermissions({ d }: CommandContext, args: { role: StaffRole; permissions: Permission[] }): void {
    const role = oneOf(args.role, STAFF_ROLES, 'role');
    if (role === 'OWNER') fail('The owner always has every permission.');
    if (role === currentStaff(d)?.role) fail('You cannot change your own role.');
    const next = ALL_PERMISSIONS.filter((p) => args.permissions.includes(p));
    const before = d.rolePermissions[role];
    const changed = ALL_PERMISSIONS.filter((p) => next.includes(p) !== before.includes(p));
    assertWithinOwnPower(d, changed, 'change this permission');
    d.rolePermissions[role] = next;
  },
};
