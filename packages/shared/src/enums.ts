// Single source of truth for enum values on the TypeScript side.
// db/test/schema.test.ts asserts these match the PostgreSQL enum types exactly.

export const SUBSCRIPTION_PLANS = ['STARTER', 'PRO', 'ENTERPRISE'] as const;
export const SUBSCRIPTION_STATUSES = ['TRIAL', 'ACTIVE', 'PAST_DUE', 'CANCELLED'] as const;
export const STAFF_ROLES = [
  'OWNER', 'OUTLET_MANAGER', 'CASHIER', 'CAPTAIN_WAITER', 'CHEF_KDS', 'INVENTORY_MANAGER',
] as const;
export const TAX_SCHEMES = ['REGULAR_GST', 'COMPOSITION_GST', 'VAT', 'NONE'] as const;
export const TABLE_SHAPES = ['SQUARE', 'ROUND', 'RECTANGLE'] as const;
export const TABLE_STATUSES = [
  'AVAILABLE', 'OCCUPIED', 'KOT_RUNNING', 'BILL_PRINTED', 'RESERVED', 'DIRTY_CLEANING',
] as const;
export const RESERVATION_TYPES = ['ADVANCE_BOOKING', 'WALK_IN_WAITLIST'] as const;
export const RESERVATION_STATUSES = [
  'PENDING', 'CONFIRMED', 'SEATED', 'COMPLETED', 'NO_SHOW', 'CANCELLED',
] as const;
export const KDS_STATIONS = ['MAIN_KITCHEN', 'TANDOOR', 'BAR', 'DESSERT', 'COLD_COUNTER'] as const;
export const DIETARY_TYPES = ['VEG', 'NON_VEG', 'EGG', 'VEGAN', 'JAIN'] as const;
export const SELECTION_TYPES = ['SINGLE_MANDATORY', 'MULTI_OPTIONAL'] as const;
export const UNITS_OF_MEASURE = ['KG', 'GRAM', 'LITER', 'ML', 'PCS'] as const;
export const ORDER_SOURCES = [
  'DINE_IN', 'TAKEAWAY', 'DIRECT_DELIVERY', 'ZOMATO', 'SWIGGY', 'ONDC', 'MAGICPIN',
  'BLINKIT_QUICK_SUPPLY',
] as const;
export const ORDER_STATUSES = [
  'OPEN', 'KOT_SENT', 'PREPARING', 'READY', 'SERVED', 'BILLED', 'PAID', 'CANCELLED', 'VOIDED',
] as const;
export const ORDER_ITEM_STATUSES = [
  'PENDING_KOT', 'SENT_TO_KITCHEN', 'PREPARING', 'READY', 'SERVED', 'CANCELLED',
] as const;
export const KOT_TYPES = ['NEW', 'ADDON', 'MODIFICATION', 'CANCELLATION'] as const;
export const KOT_STATUSES = ['QUEUED', 'COOKING', 'READY_FOR_PICKUP', 'DISPATCHED'] as const;
export const PAYMENT_METHODS = [
  'CASH', 'UPI_QR', 'CREDIT_CARD', 'DEBIT_CARD', 'WALLET', 'AGGREGATOR_PREPAID', 'CREDIT_ACCOUNT',
] as const;
export const CHANNEL_PROVIDERS = [
  'ZOMATO', 'SWIGGY', 'ONDC_SELLER', 'BLINKIT_B2B', 'ZEPTO_B2B', 'SWIGGY_INSTAMART_B2B',
  'HYPERPURE', 'CUSTOM_WEBHOOK',
] as const;
export const CHANNEL_CATEGORIES = ['FOOD_DELIVERY_OUTBOUND', 'QUICK_COMMERCE_SUPPLY_INBOUND'] as const;
export const PROCUREMENT_TRIGGERS = ['MANUAL', 'AI_LOW_STOCK_ALERT'] as const;
export const PROCUREMENT_STATUSES = [
  'DRAFT', 'PLACED', 'OUT_FOR_DELIVERY', 'RECEIVED_AND_STOCKED', 'CANCELLED',
] as const;
export const AI_MODULES = [
  'DEMAND_FORECAST', 'DYNAMIC_MENU_UPSELL', 'QUICK_COMMERCE_RESTOCK', 'TABLE_TURN_OPTIMIZER',
] as const;

export type SubscriptionPlan = (typeof SUBSCRIPTION_PLANS)[number];
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];
export type StaffRole = (typeof STAFF_ROLES)[number];
export type TaxScheme = (typeof TAX_SCHEMES)[number];
export type TableShape = (typeof TABLE_SHAPES)[number];
export type TableStatus = (typeof TABLE_STATUSES)[number];
export type ReservationType = (typeof RESERVATION_TYPES)[number];
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];
export type KdsStation = (typeof KDS_STATIONS)[number];
export type DietaryType = (typeof DIETARY_TYPES)[number];
export type SelectionType = (typeof SELECTION_TYPES)[number];
export type UnitOfMeasure = (typeof UNITS_OF_MEASURE)[number];
export type OrderSource = (typeof ORDER_SOURCES)[number];
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export type OrderItemStatus = (typeof ORDER_ITEM_STATUSES)[number];
export type KotType = (typeof KOT_TYPES)[number];
export type KotStatus = (typeof KOT_STATUSES)[number];
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export type ChannelProvider = (typeof CHANNEL_PROVIDERS)[number];
export type ChannelCategory = (typeof CHANNEL_CATEGORIES)[number];
export type ProcurementTrigger = (typeof PROCUREMENT_TRIGGERS)[number];
export type ProcurementStatus = (typeof PROCUREMENT_STATUSES)[number];
export type AiModule = (typeof AI_MODULES)[number];
