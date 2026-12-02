// The shape of every command's arguments. Anything from the network is checked
// against these before it reaches the domain rules: ids must be real UUIDs (so a
// value such as "__proto__" can never be used as a record key), text is bounded,
// numbers are finite and unknown fields are refused.
import {
  COUNTER_SOURCES, DIETARY_TYPES, KDS_STATIONS, PAYMENT_METHODS, PERMISSIONS, RESERVATION_TYPES, SELECTION_TYPES, STAFF_ROLES,
  TABLE_SHAPES, TAX_SCHEMES, UNITS_OF_MEASURE,
} from '@hospos/shared';
import type { Commands } from '@hospos/domain';
import { z } from 'zod';

const id = z.guid();
const text = z.string().max(500);
const short = z.string().max(160);
const int = z.number().int().min(-1e12).max(1e12);
const decimal = z.number().min(-1e12).max(1e12);
const when = z.iso.datetime({ offset: true });
const permission = z.enum(PERMISSIONS.map((p) => p.id) as [string, ...string[]]);

const target = z.union([
  z.strictObject({ tableId: id }),
  z.strictObject({ counter: z.enum(COUNTER_SOURCES) }),
]);
const discount = z.strictObject({ type: z.enum(['PERCENT', 'FLAT']), value: int });
const billDiscount = discount.extend({ reason: text });
const byId = z.strictObject({ id });
const byOrder = z.strictObject({ orderId: id });
const newStockLines = z.array(z.strictObject({ inventoryItemId: id, quantity: decimal, unitCostPaise: int })).max(100);

export const SCHEMAS = {
  openOrder: z.strictObject({ target, paxCount: int.optional() }),
  addItem: z.strictObject({ target, menuItemId: id, optionIds: z.array(id).max(50).optional(), quantity: int.max(1000).optional() }),
  changeQuantity: z.strictObject({ lineId: id, delta: int.min(-1000).max(1000) }),
  voidLine: z.strictObject({ lineId: id, reason: text }),
  setLineDiscount: z.strictObject({ lineId: id, discount: discount.nullable() }),
  toggleNote: z.strictObject({ lineId: id, note: text }),
  setBillDiscount: z.strictObject({ orderId: id, discount: billDiscount.nullable() }),
  applyCoupon: z.strictObject({ orderId: id, code: short }),
  setPax: z.strictObject({ orderId: id, paxCount: int }),
  setCustomer: z.strictObject({ orderId: id, customerId: id.nullable() }),
  createCustomer: z.strictObject({ name: short, phone: short }),
  setOrderType: z.strictObject({ orderId: id, source: z.enum(COUNTER_SOURCES) }),
  openCounterOrder: byOrder,
  assignTable: z.strictObject({ orderId: id, tableId: id }),
  sendKot: byOrder,
  printBill: byOrder,
  reopenBill: byOrder,
  setSplitPlan: z.strictObject({ orderId: id, amounts: z.array(int).max(100).nullable() }),
  recordPayment: z.strictObject({
    orderId: id, method: z.enum(PAYMENT_METHODS), amountPaise: int, splitBillIndex: int.min(1).max(1000).optional(),
    transactionRef: z.string().max(128).optional(), tipAmountPaise: int.optional(),
  }),
  reversePayment: z.strictObject({ paymentId: id, reason: text }),
  cancelOrder: z.strictObject({ orderId: id, reason: text }),
  markClean: z.strictObject({ tableId: id }),
  mergeTables: z.strictObject({ sourceId: id, targetId: id }),
  unmergeTables: z.strictObject({ parentId: id }),
  transferOrder: z.strictObject({ fromId: id, toId: id }),
  moveTable: z.strictObject({ tableId: id, posX: decimal, posY: decimal }),
  reshapeTable: z.strictObject({ tableId: id, rotateBy: int.optional(), widthPx: decimal.optional(), heightPx: decimal.optional() }),
  createReservation: z.strictObject({
    type: z.enum(RESERVATION_TYPES), guestName: short, guestPhone: short, partySize: int,
    reservationTime: when.optional(), assignedTableId: id.nullable().optional(), specialRequests: text.optional(),
  }),
  setReservationStatus: z.strictObject({ reservationId: id, status: z.enum(['CONFIRMED', 'NO_SHOW', 'CANCELLED']) }),
  seatReservation: z.strictObject({ reservationId: id, tableId: id.optional() }),

  updateOutlet: z.strictObject({
    outletName: short, outletCode: short, addressLine1: text, city: short, state: short, pincode: short,
    gstin: short, fssaiNumber: short, phone: short, taxScheme: z.enum(TAX_SCHEMES), upiVpa: short,
    serviceChargeBps: int, isDemo: z.boolean(), deviceCode: short,
  }),
  setRequireSignIn: z.strictObject({ required: z.boolean() }),
  saveCategory: z.strictObject({ id: id.optional(), name: short, kdsStation: z.enum(KDS_STATIONS), sortOrder: int }),
  removeCategory: byId,
  saveItem: z.strictObject({
    id: id.optional(), categoryId: id, itemCode: short, name: short, description: text,
    dietaryType: z.enum(DIETARY_TYPES), basePricePaise: int, packagingChargePaise: int, hsnCode: short,
    gstRateBps: int, isTaxInclusive: z.boolean(), prepTimeMinutes: int, isAvailable: z.boolean(),
    isStateVat: z.boolean().optional(),
  }),
  setItemAvailability: z.strictObject({ id, isAvailable: z.boolean() }),
  removeItem: byId,
  saveModifier: z.strictObject({
    id: id.optional(), menuItemId: id, groupName: short, optionName: short,
    selectionType: z.enum(SELECTION_TYPES), priceDeltaPaise: int, isDefault: z.boolean(),
  }),
  removeModifier: byId,
  saveZone: z.strictObject({ id: id.optional(), zoneName: short, sortOrder: int, priceMultiplier: decimal }),
  removeZone: byId,
  saveTable: z.strictObject({
    id: id.optional(), tableNumber: short, seatingCapacity: int, shape: z.enum(TABLE_SHAPES), zoneId: id,
  }),
  removeTable: byId,
  saveInventory: z.strictObject({
    id: id.optional(), sku: short, name: short, unitOfMeasure: z.enum(UNITS_OF_MEASURE),
    currentStock: decimal, reorderLevel: decimal, avgCostPerUnitPaise: int,
  }),
  removeInventory: byId,
  saveRecipeLine: z.strictObject({ menuItemId: id, inventoryItemId: id, quantityRequired: decimal, wastagePercent: decimal }),
  removeRecipeLine: byId,
  saveSupplier: z.strictObject({
    id: id.optional(), name: short, contactName: short, phone: short, email: z.string().max(254), gstin: short,
    address: text, leadTimeDays: int,
  }),
  setSupplierActive: z.strictObject({ id, isActive: z.boolean() }),
  savePurchaseOrder: z.strictObject({
    id: id.optional(), supplierId: id, expectedDate: z.string().max(10).nullable(), notes: text, lines: newStockLines,
  }),
  placePurchaseOrder: byId,
  receivePurchaseOrder: z.strictObject({
    id, invoiceRef: short, lines: z.array(z.strictObject({ lineId: id, quantity: decimal, unitCostPaise: int })).max(100),
  }),
  closePurchaseOrder: z.strictObject({ id, reason: text }),
  receiveStock: z.strictObject({ supplierId: id.nullable(), invoiceRef: short, lines: newStockLines }),
  adjustStock: z.strictObject({
    inventoryItemId: id, kind: z.enum(['WASTAGE', 'ADJUSTMENT']), quantityChange: decimal, reason: text,
  }),
  countStock: z.strictObject({
    counts: z.array(z.strictObject({ inventoryItemId: id, counted: decimal })).max(1000), note: text,
  }),
  saveCoupon: z.strictObject({ originalCode: short.optional(), code: short, discount, minSubtotalPaise: int }),
  removeCoupon: z.strictObject({ code: short }),
  saveCustomer: z.strictObject({
    id: id.optional(), name: short, phone: short, email: z.string().max(254), dietaryPreferences: text,
    gstin: short.optional(), address: text.optional(),
  }),
  removeCustomer: byId,
  saveStaff: z.strictObject({
    id: id.optional(), fullName: short, role: z.enum(STAFF_ROLES),
    pinHash: z.string().regex(/^[0-9a-f]{64}$/).optional(), pinSalt: z.string().min(1).max(64).optional(),
  }),
  setStaffActive: z.strictObject({ id, isActive: z.boolean() }),
  saveRolePermissions: z.strictObject({ role: z.enum(STAFF_ROLES), permissions: z.array(permission).max(100) }),
} satisfies Record<keyof Commands, z.ZodType>;
