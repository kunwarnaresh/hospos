import type {
  DietaryType, KdsStation, KotStatus, KotType, OrderItemStatus, OrderSource, OrderStatus,
  PaymentMethod, ReservationStatus, ReservationType, SelectionType, StaffRole, TableShape,
  TableStatus, TaxScheme, UnitOfMeasure,
} from './enums';

// Kept out of enums.ts: the db schema test treats every array there as a database enum.
/** Order types a counter (non-table) order can take; aggregator orders are punched in by hand until a live feed exists. */
export const COUNTER_SOURCES = ['TAKEAWAY', 'DIRECT_DELIVERY', 'SWIGGY', 'ZOMATO'] as const satisfies readonly OrderSource[];
export type CounterSource = (typeof COUNTER_SOURCES)[number];

/** UUID string. */
export type Id = string;
/** Integer paise (or cents). Money is never held as a floating point rupee value. */
export type Paise = number;
/** ISO-8601 timestamp. */
export type IsoDateTime = string;

export interface Outlet {
  id: Id;
  tenantId: Id;
  outletName: string;
  outletCode: string;
  addressLine1: string;
  city: string;
  state: string;
  pincode: string;
  gstin: string;
  fssaiNumber: string;
  phone: string;
  taxScheme: TaxScheme;
  currency: string;
  timezone: string;
  upiVpa: string;
  /** Basis points (500 = 5%). 0 means no service charge is added. */
  serviceChargeBps: number;
  /** Marks seeded sample data so printed documents cannot pass as real invoices. */
  isDemo: boolean;
}

export interface StaffMember {
  id: Id;
  fullName: string;
  role: StaffRole;
  /** Missing means active. Staff are deactivated, never deleted. */
  isActive?: boolean;
  /** Missing until a PIN is set; such staff cannot sign in. */
  pinHash?: string;
  pinSalt?: string;
}

export interface FloorZone {
  id: Id;
  outletId: Id;
  zoneName: string;
  sortOrder: number;
  /** 1.00 = list price. */
  priceMultiplier: number;
}

export interface RestaurantTable {
  id: Id;
  outletId: Id;
  zoneId: Id;
  tableNumber: string;
  seatingCapacity: number;
  shape: TableShape;
  posX: number;
  posY: number;
  widthPx: number;
  heightPx: number;
  rotationDeg: number;
  status: TableStatus;
  mergedParentTableId: Id | null;
  activeOrderId: Id | null;
  seatedAt: IsoDateTime | null;
  assignedWaiterId: Id | null;
  version: number;
  /** Removed from the floor but kept so old bills still name it. */
  isArchived?: boolean;
}

export interface Reservation {
  id: Id;
  outletId: Id;
  customerId: Id | null;
  guestName: string;
  guestPhone: string;
  partySize: number;
  reservationType: ReservationType;
  reservationTime: IsoDateTime;
  durationMinutes: number;
  assignedTableId: Id | null;
  status: ReservationStatus;
  specialRequests: string;
  whatsappReminderSent: boolean;
}

export interface MenuCategory {
  id: Id;
  outletId: Id;
  parentCategoryId: Id | null;
  name: string;
  kdsStation: KdsStation;
  sortOrder: number;
  isActive: boolean;
}

export interface MenuItem {
  id: Id;
  outletId: Id;
  categoryId: Id;
  itemCode: string;
  name: string;
  description: string;
  dietaryType: DietaryType;
  basePricePaise: Paise;
  packagingChargePaise: Paise;
  hsnCode: string;
  /** Basis points: 500 = 5.00% */
  gstRateBps: number;
  isTaxInclusive: boolean;
  prepTimeMinutes: number;
  isAvailable: boolean;
  outOfStockUntil: IsoDateTime | null;
  imageUrl: string | null;
  /** Removed from the menu but kept for old orders and reports. */
  isArchived?: boolean;
  /** Taxed under state VAT instead of GST, as alcohol is. Its gstRateBps then holds the VAT rate. */
  isStateVat?: boolean;
}

export interface ModifierOption {
  id: Id;
  menuItemId: Id;
  groupName: string;
  optionName: string;
  selectionType: SelectionType;
  priceDeltaPaise: Paise;
  isDefault: boolean;
}

export interface InventoryItem {
  id: Id;
  outletId: Id;
  sku: string;
  name: string;
  unitOfMeasure: UnitOfMeasure;
  currentStock: number;
  reorderLevel: number;
  avgCostPerUnitPaise: Paise;
}

export interface Supplier {
  id: Id;
  name: string;
  contactName: string;
  phone: string;
  email: string;
  gstin: string;
  address: string;
  /** Days between ordering and delivery, for planning. */
  leadTimeDays: number;
  isActive: boolean;
}

export const PURCHASE_ORDER_STATUSES = ['DRAFT', 'ORDERED', 'PARTLY_RECEIVED', 'RECEIVED', 'CLOSED', 'CANCELLED'] as const;
export type PurchaseOrderStatus = (typeof PURCHASE_ORDER_STATUSES)[number];

export interface PurchaseOrderLine {
  id: Id;
  inventoryItemId: Id;
  quantityOrdered: number;
  quantityReceived: number;
  /** Agreed cost per stock unit, as paid. */
  unitCostPaise: Paise;
}

export interface PurchaseOrder {
  id: Id;
  /** PO-0001, PO-0002… per outlet. Assigned again by the server when it applies the order. */
  poNumber: string;
  supplierId: Id;
  status: PurchaseOrderStatus;
  lines: PurchaseOrderLine[];
  expectedDate: string | null;
  notes: string;
  createdAt: IsoDateTime;
  createdBy: Id;
  orderedAt: IsoDateTime | null;
  /** When it was fully received, closed short or cancelled. */
  closedAt: IsoDateTime | null;
  closeReason: string | null;
}

/** Why stock changed, other than sales, which come from the recipes. */
export const STOCK_MOVEMENT_KINDS = ['OPENING', 'RECEIVED', 'WASTAGE', 'ADJUSTMENT', 'COUNT'] as const;
export type StockMovementKind = (typeof STOCK_MOVEMENT_KINDS)[number];

export interface StockMovement {
  id: Id;
  inventoryItemId: Id;
  kind: StockMovementKind;
  /** Positive adds stock, negative takes it away. */
  quantityChange: number;
  stockAfter: number;
  /** Cost per unit of this movement; for wastage and counts, the average cost at the time. */
  unitCostPaise: Paise;
  reason: string;
  supplierId: Id | null;
  purchaseOrderId: Id | null;
  /** The supplier's bill or challan number. */
  invoiceRef: string;
  staffId: Id;
  at: IsoDateTime;
}

export interface RecipeLine {
  id: Id;
  menuItemId: Id;
  variantId: Id | null;
  inventoryItemId: Id;
  quantityRequired: number;
  wastagePercent: number;
}

export interface SelectedModifier {
  optionId: Id;
  groupName: string;
  optionName: string;
  priceDeltaPaise: Paise;
}

export interface Discount {
  type: 'PERCENT' | 'FLAT';
  /** PERCENT: basis points. FLAT: paise. */
  value: number;
}

export interface BillDiscount extends Discount {
  reason: string;
}

export interface Order {
  id: Id;
  outletId: Id;
  /** Assigned by the server. Null until the order has synced. */
  orderNumber: string | null;
  /** Device-scoped reference that is safe to generate offline. */
  offlineRef: string;
  invoiceNumber: string | null;
  orderSource: OrderSource;
  tableId: Id | null;
  customerId: Id | null;
  waiterId: Id | null;
  paxCount: number;
  status: OrderStatus;
  billDiscount: BillDiscount | null;
  serviceChargeBps: number;
  cancelReason: string | null;
  createdAt: IsoDateTime;
  billedAt: IsoDateTime | null;
  paidAt: IsoDateTime | null;
  /** The outlet's tax type when the order was taken, so old bills never change. */
  taxScheme?: TaxScheme;
  /** A GST-registered buyer, copied from the customer when the bill is printed. */
  buyer?: InvoiceBuyer | null;
  /** The delivery app's own order id, for orders that came in from Swiggy or Zomato. */
  channelOrderRef?: string;
}

export interface InvoiceBuyer { name: string; gstin: string; address: string }

export interface OrderLine {
  id: Id;
  orderId: Id;
  menuItemId: Id;
  itemNameSnapshot: string;
  quantity: number;
  unitPricePaise: Paise;
  packagingPerUnitPaise: Paise;
  gstRateBps: number;
  isTaxInclusive: boolean;
  hsnCode: string;
  isStateVat?: boolean;
  selectedModifiers: SelectedModifier[];
  specialCookingNotes: string[];
  discount: Discount | null;
  kotId: Id | null;
  itemStatus: OrderItemStatus;
}

export interface KitchenOrderTicket {
  id: Id;
  outletId: Id;
  orderId: Id;
  kotNumber: string;
  kdsStation: KdsStation;
  kotType: KotType;
  status: KotStatus;
  printedAt: IsoDateTime;
  bumpedReadyAt: IsoDateTime | null;
  lines: Array<{ lineId: Id; name: string; quantity: number; modifiers: string[]; notes: string[] }>;
}

export interface Payment {
  id: Id;
  orderId: Id;
  splitBillIndex: number;
  paymentMethod: PaymentMethod;
  amountPaise: Paise;
  transactionRef: string | null;
  tipAmountPaise: Paise;
  paidAt: IsoDateTime;
  /** Set when the payment was entered in error. The record is kept but counts for nothing. */
  reversedAt?: IsoDateTime | null;
  reversalReason?: string | null;
}

export interface Customer {
  id: Id;
  name: string;
  phone: string;
  email: string | null;
  loyaltyPoints: number;
  totalVisits: number;
  lifetimeSpendPaise: Paise;
  dietaryPreferences: string;
  lastVisitAt: IsoDateTime | null;
  /** Set for GST-registered businesses, who get B2B tax invoices. */
  gstin?: string | null;
  address?: string;
}

/** A completed order reduced to what the analytics need. */
export interface BasketHistory {
  customerId: Id | null;
  itemIds: Id[];
}
