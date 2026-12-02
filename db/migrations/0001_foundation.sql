-- Foundation: extensions, application role, helper functions and enum types.
-- Requires PostgreSQL 15+ (NULLS NOT DISTINCT).

CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- The API connects as a login role that is a member of hospos_app. The role is
-- never a superuser and never has BYPASSRLS, so row-level security always applies.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hospos_app') THEN
    CREATE ROLE hospos_app NOLOGIN NOSUPERUSER NOBYPASSRLS;
  END IF;
END $$;

CREATE SCHEMA IF NOT EXISTS app;
GRANT USAGE ON SCHEMA app TO hospos_app;
GRANT USAGE ON SCHEMA public TO hospos_app;

-- Tenant context. The API runs `SELECT set_config('app.tenant_id', $1, true)` at
-- the start of every transaction. Unset or empty means "no tenant": zero rows.
CREATE FUNCTION app.current_tenant_id() RETURNS uuid
LANGUAGE sql STABLE
AS $$ SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid $$;

CREATE FUNCTION app.touch_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

-- Optimistic locking: writers must include `AND version = $expected` in UPDATEs.
-- The database owns the counter so a client cannot skip or rewind it.
CREATE FUNCTION app.bump_version() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.version := OLD.version + 1;
  RETURN NEW;
END $$;

CREATE TYPE subscription_plan   AS ENUM ('STARTER', 'PRO', 'ENTERPRISE');
CREATE TYPE subscription_status AS ENUM ('TRIAL', 'ACTIVE', 'PAST_DUE', 'CANCELLED');
CREATE TYPE staff_role          AS ENUM ('OWNER', 'OUTLET_MANAGER', 'CASHIER', 'CAPTAIN_WAITER', 'CHEF_KDS', 'INVENTORY_MANAGER');
CREATE TYPE tax_scheme          AS ENUM ('REGULAR_GST', 'COMPOSITION_GST', 'VAT', 'NONE');
CREATE TYPE table_shape         AS ENUM ('SQUARE', 'ROUND', 'RECTANGLE');
CREATE TYPE table_status        AS ENUM ('AVAILABLE', 'OCCUPIED', 'KOT_RUNNING', 'BILL_PRINTED', 'RESERVED', 'DIRTY_CLEANING');
CREATE TYPE reservation_type    AS ENUM ('ADVANCE_BOOKING', 'WALK_IN_WAITLIST');
CREATE TYPE reservation_status  AS ENUM ('PENDING', 'CONFIRMED', 'SEATED', 'COMPLETED', 'NO_SHOW', 'CANCELLED');
CREATE TYPE kds_station         AS ENUM ('MAIN_KITCHEN', 'TANDOOR', 'BAR', 'DESSERT', 'COLD_COUNTER');
CREATE TYPE dietary_type        AS ENUM ('VEG', 'NON_VEG', 'EGG', 'VEGAN', 'JAIN');
CREATE TYPE selection_type      AS ENUM ('SINGLE_MANDATORY', 'MULTI_OPTIONAL');
CREATE TYPE unit_of_measure     AS ENUM ('KG', 'GRAM', 'LITER', 'ML', 'PCS');
CREATE TYPE order_source        AS ENUM ('DINE_IN', 'TAKEAWAY', 'DIRECT_DELIVERY', 'ZOMATO', 'SWIGGY', 'ONDC', 'MAGICPIN', 'BLINKIT_QUICK_SUPPLY');
CREATE TYPE order_status        AS ENUM ('OPEN', 'KOT_SENT', 'PREPARING', 'READY', 'SERVED', 'BILLED', 'PAID', 'CANCELLED', 'VOIDED');
CREATE TYPE order_item_status   AS ENUM ('PENDING_KOT', 'SENT_TO_KITCHEN', 'PREPARING', 'READY', 'SERVED', 'CANCELLED');
CREATE TYPE kot_type            AS ENUM ('NEW', 'ADDON', 'MODIFICATION', 'CANCELLATION');
CREATE TYPE kot_status          AS ENUM ('QUEUED', 'COOKING', 'READY_FOR_PICKUP', 'DISPATCHED');
CREATE TYPE payment_method      AS ENUM ('CASH', 'UPI_QR', 'CREDIT_CARD', 'DEBIT_CARD', 'WALLET', 'AGGREGATOR_PREPAID', 'CREDIT_ACCOUNT');
CREATE TYPE channel_provider    AS ENUM ('ZOMATO', 'SWIGGY', 'ONDC_SELLER', 'BLINKIT_B2B', 'ZEPTO_B2B', 'SWIGGY_INSTAMART_B2B', 'HYPERPURE', 'CUSTOM_WEBHOOK');
CREATE TYPE channel_category    AS ENUM ('FOOD_DELIVERY_OUTBOUND', 'QUICK_COMMERCE_SUPPLY_INBOUND');
CREATE TYPE procurement_trigger AS ENUM ('MANUAL', 'AI_LOW_STOCK_ALERT');
CREATE TYPE procurement_status  AS ENUM ('DRAFT', 'PLACED', 'OUT_FOR_DELIVERY', 'RECEIVED_AND_STOCKED', 'CANCELLED');
CREATE TYPE ai_module           AS ENUM ('DEMAND_FORECAST', 'DYNAMIC_MENU_UPSELL', 'QUICK_COMMERCE_RESTOCK', 'TABLE_TURN_OPTIMIZER');
