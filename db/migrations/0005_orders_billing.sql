-- Section D: orders, kitchen order tickets, order lines and payments.

CREATE TABLE orders (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),  -- client-generated for offline idempotency
  tenant_id         uuid NOT NULL REFERENCES tenants (id),
  outlet_id         uuid NOT NULL,
  order_number      varchar(32)  NOT NULL,
  offline_ref       varchar(40),
  business_date     date         NOT NULL,
  invoice_number    varchar(16)  CHECK (invoice_number ~ '^[A-Za-z0-9/-]{1,16}$'),
  order_source      order_source NOT NULL,
  external_order_id varchar(128),
  table_id          uuid,
  customer_id       uuid,
  waiter_id         uuid,
  pax_count         integer      NOT NULL DEFAULT 1 CHECK (pax_count BETWEEN 1 AND 500),
  status            order_status NOT NULL DEFAULT 'OPEN',
  subtotal          numeric(10,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  discount_amount   numeric(10,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  discount_reason   varchar(255),
  packaging_total   numeric(10,2) NOT NULL DEFAULT 0 CHECK (packaging_total >= 0),
  service_charge    numeric(10,2) NOT NULL DEFAULT 0 CHECK (service_charge >= 0),
  cgst_amount       numeric(10,2) NOT NULL DEFAULT 0 CHECK (cgst_amount >= 0),
  sgst_amount       numeric(10,2) NOT NULL DEFAULT 0 CHECK (sgst_amount >= 0),
  igst_amount       numeric(10,2) NOT NULL DEFAULT 0 CHECK (igst_amount >= 0),
  vat_amount        numeric(10,2) NOT NULL DEFAULT 0 CHECK (vat_amount >= 0),
  round_off         numeric(5,2)  NOT NULL DEFAULT 0 CHECK (round_off BETWEEN -1 AND 1),
  grand_total       numeric(10,2) NOT NULL DEFAULT 0 CHECK (grand_total >= 0),
  cancel_reason     text,
  version           integer      NOT NULL DEFAULT 1,
  created_at        timestamptz  NOT NULL DEFAULT now(),
  updated_at        timestamptz  NOT NULL DEFAULT now(),
  deleted_at        timestamptz,
  CONSTRAINT orders_scope_key UNIQUE (tenant_id, outlet_id, id),
  CONSTRAINT orders_outlet_fk FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlets (tenant_id, id),
  CONSTRAINT orders_table_fk FOREIGN KEY (tenant_id, outlet_id, table_id)
    REFERENCES restaurant_tables (tenant_id, outlet_id, id),
  CONSTRAINT orders_customer_fk FOREIGN KEY (tenant_id, customer_id) REFERENCES customers (tenant_id, id),
  CONSTRAINT orders_waiter_fk FOREIGN KEY (tenant_id, waiter_id) REFERENCES users_and_staff (tenant_id, id),
  CONSTRAINT orders_dine_in_needs_table CHECK (order_source <> 'DINE_IN' OR table_id IS NOT NULL),
  CONSTRAINT orders_cancel_needs_reason
    CHECK (status NOT IN ('CANCELLED', 'VOIDED') OR btrim(coalesce(cancel_reason, '')) <> ''),
  CONSTRAINT orders_gst_kind CHECK (cgst_amount = sgst_amount AND (igst_amount = 0 OR cgst_amount = 0)),
  CONSTRAINT orders_totals_balance CHECK (
    grand_total = subtotal - discount_amount + packaging_total + service_charge
                + cgst_amount + sgst_amount + igst_amount + vat_amount + round_off
  )
);
CREATE UNIQUE INDEX orders_number_uq ON orders (tenant_id, outlet_id, order_number);
CREATE UNIQUE INDEX orders_offline_ref_uq ON orders (tenant_id, outlet_id, offline_ref) WHERE offline_ref IS NOT NULL;
CREATE UNIQUE INDEX orders_invoice_uq ON orders (tenant_id, outlet_id, invoice_number) WHERE invoice_number IS NOT NULL;
-- Webhook replays cannot create a second order.
CREATE UNIQUE INDEX orders_external_uq ON orders (tenant_id, outlet_id, order_source, external_order_id)
  WHERE external_order_id IS NOT NULL;
-- One live order per table: this is what prevents double seating.
CREATE UNIQUE INDEX orders_one_open_per_table_uq ON orders (tenant_id, table_id)
  WHERE table_id IS NOT NULL AND status NOT IN ('PAID', 'CANCELLED', 'VOIDED') AND deleted_at IS NULL;
CREATE INDEX orders_day_idx ON orders (tenant_id, outlet_id, business_date, status);
CREATE INDEX orders_customer_idx ON orders (tenant_id, customer_id, created_at DESC);

ALTER TABLE restaurant_tables
  ADD CONSTRAINT tables_active_order_fk FOREIGN KEY (tenant_id, outlet_id, active_order_id)
    REFERENCES orders (tenant_id, outlet_id, id) DEFERRABLE INITIALLY IMMEDIATE;

CREATE TABLE kitchen_order_tickets (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants (id),
  outlet_id       uuid NOT NULL,
  order_id        uuid NOT NULL,
  business_date   date        NOT NULL,
  kot_number      varchar(32) NOT NULL,
  kds_station     kds_station NOT NULL,
  kot_type        kot_type    NOT NULL DEFAULT 'NEW',
  status          kot_status  NOT NULL DEFAULT 'QUEUED',
  printed_at      timestamptz,
  bumped_ready_at timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz,
  CONSTRAINT kot_order_scope_key UNIQUE (tenant_id, outlet_id, order_id, id),
  CONSTRAINT kot_order_fk FOREIGN KEY (tenant_id, outlet_id, order_id)
    REFERENCES orders (tenant_id, outlet_id, id)
);
CREATE UNIQUE INDEX kot_number_uq ON kitchen_order_tickets (tenant_id, outlet_id, business_date, kot_number);
CREATE INDEX kot_station_queue_idx ON kitchen_order_tickets (tenant_id, outlet_id, kds_station, status, created_at)
  WHERE status <> 'DISPATCHED' AND deleted_at IS NULL;
CREATE INDEX kot_order_idx ON kitchen_order_tickets (order_id);

CREATE TABLE order_items (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id               uuid NOT NULL REFERENCES tenants (id),
  outlet_id               uuid NOT NULL,
  order_id                uuid NOT NULL,
  menu_item_id            uuid NOT NULL,
  item_name_snapshot      varchar(160)  NOT NULL,
  quantity                integer       NOT NULL CHECK (quantity > 0),
  unit_price              numeric(10,2) NOT NULL CHECK (unit_price >= 0),
  -- Tax and charge snapshots keep historical bills reproducible after menu edits.
  hsn_code                varchar(8),
  gst_rate_percent        numeric(5,2)  NOT NULL CHECK (gst_rate_percent BETWEEN 0 AND 100),
  is_tax_inclusive        boolean       NOT NULL,
  packaging_charge        numeric(10,2) NOT NULL DEFAULT 0 CHECK (packaging_charge >= 0),
  discount_amount         numeric(10,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  selected_modifiers_json jsonb         NOT NULL DEFAULT '[]'
                          CHECK (jsonb_typeof(selected_modifiers_json) = 'array'),
  special_cooking_notes   varchar(255),
  kot_id                  uuid,
  item_status             order_item_status NOT NULL DEFAULT 'PENDING_KOT',
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  deleted_at              timestamptz,
  CONSTRAINT order_items_order_fk FOREIGN KEY (tenant_id, outlet_id, order_id)
    REFERENCES orders (tenant_id, outlet_id, id),
  CONSTRAINT order_items_menu_fk FOREIGN KEY (tenant_id, outlet_id, menu_item_id)
    REFERENCES menu_items (tenant_id, outlet_id, id),
  -- The ticket must belong to the same order as the line. Deferrable so that
  -- merging orders can move lines and tickets in one transaction.
  CONSTRAINT order_items_kot_fk FOREIGN KEY (tenant_id, outlet_id, order_id, kot_id)
    REFERENCES kitchen_order_tickets (tenant_id, outlet_id, order_id, id) DEFERRABLE INITIALLY IMMEDIATE,
  CONSTRAINT order_items_discount_cap CHECK (discount_amount <= unit_price * quantity),
  CONSTRAINT order_items_kot_state CHECK (
    (item_status = 'PENDING_KOT' AND kot_id IS NULL)
    OR (item_status = 'CANCELLED')
    OR (item_status NOT IN ('PENDING_KOT', 'CANCELLED') AND kot_id IS NOT NULL)
  )
);
CREATE INDEX order_items_order_idx ON order_items (tenant_id, outlet_id, order_id) WHERE deleted_at IS NULL;
-- Supports co-occurrence analysis and sales velocity.
CREATE INDEX order_items_menu_idx ON order_items (tenant_id, outlet_id, menu_item_id, created_at);
CREATE INDEX order_items_kot_idx ON order_items (kot_id);

CREATE TABLE payments_and_splits (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),  -- client-generated for idempotency
  tenant_id        uuid NOT NULL REFERENCES tenants (id),
  outlet_id        uuid NOT NULL,
  order_id         uuid NOT NULL,
  split_bill_index integer        NOT NULL DEFAULT 1 CHECK (split_bill_index >= 1),
  payment_method   payment_method NOT NULL,
  amount           numeric(10,2)  NOT NULL CHECK (amount > 0),
  transaction_ref  varchar(128),
  tip_amount       numeric(10,2)  NOT NULL DEFAULT 0.00 CHECK (tip_amount >= 0),
  paid_at          timestamptz    NOT NULL DEFAULT now(),
  created_at       timestamptz    NOT NULL DEFAULT now(),
  updated_at       timestamptz    NOT NULL DEFAULT now(),
  deleted_at       timestamptz,
  CONSTRAINT payments_order_fk FOREIGN KEY (tenant_id, outlet_id, order_id)
    REFERENCES orders (tenant_id, outlet_id, id)
);
CREATE INDEX payments_order_idx ON payments_and_splits (tenant_id, outlet_id, order_id) WHERE deleted_at IS NULL;
CREATE INDEX payments_day_idx ON payments_and_splits (tenant_id, outlet_id, paid_at);

-- Financial invariants. Both triggers lock the order row, so concurrent tenders
-- on one bill are serialised.
CREATE FUNCTION app.check_payment_total() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  bill orders%ROWTYPE;
  paid numeric(12,2);
BEGIN
  SELECT * INTO bill FROM orders WHERE id = NEW.order_id FOR UPDATE;
  IF bill.status IN ('CANCELLED', 'VOIDED') THEN
    RAISE EXCEPTION 'order % is %', bill.id, bill.status USING ERRCODE = 'check_violation';
  END IF;
  SELECT coalesce(sum(amount), 0) INTO paid
    FROM payments_and_splits WHERE order_id = NEW.order_id AND deleted_at IS NULL;
  IF paid > bill.grand_total THEN
    RAISE EXCEPTION 'payments % exceed bill total % for order %', paid, bill.grand_total, bill.id
      USING ERRCODE = 'check_violation';
  END IF;
  IF bill.status = 'PAID' AND paid <> bill.grand_total THEN
    RAISE EXCEPTION 'order % is settled; its payments cannot change', bill.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER payments_total_guard AFTER INSERT OR UPDATE ON payments_and_splits
  FOR EACH ROW EXECUTE FUNCTION app.check_payment_total();

CREATE FUNCTION app.check_order_settlement() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  paid numeric(12,2);
BEGIN
  SELECT coalesce(sum(amount), 0) INTO paid
    FROM payments_and_splits WHERE order_id = NEW.id AND deleted_at IS NULL;
  IF NEW.status = 'PAID' AND paid <> NEW.grand_total THEN
    RAISE EXCEPTION 'order % cannot be PAID: tendered % of %', NEW.id, paid, NEW.grand_total
      USING ERRCODE = 'check_violation';
  END IF;
  IF paid > NEW.grand_total THEN
    RAISE EXCEPTION 'bill total % is below the % already tendered', NEW.grand_total, paid
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status IN ('CANCELLED', 'VOIDED') AND paid > 0 THEN
    RAISE EXCEPTION 'order % has payments; reverse them before cancelling', NEW.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER orders_settlement_guard BEFORE INSERT OR UPDATE OF status, grand_total ON orders
  FOR EACH ROW EXECUTE FUNCTION app.check_order_settlement();

-- Gap-free counters. The upsert takes a row lock held to commit, so numbers are
-- unique under concurrency and a rolled-back transaction releases its number.
CREATE TABLE document_counters (
  tenant_id    uuid        NOT NULL REFERENCES tenants (id),
  outlet_id    uuid        NOT NULL,
  counter_kind varchar(40) NOT NULL,
  period       varchar(8)  NOT NULL,
  last_value   integer     NOT NULL CHECK (last_value > 0),
  PRIMARY KEY (tenant_id, outlet_id, counter_kind, period),
  CONSTRAINT counters_outlet_fk FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlets (tenant_id, id)
);

CREATE FUNCTION app.next_counter(p_outlet uuid, p_kind text, p_period text) RETURNS integer
LANGUAGE sql AS $$
  INSERT INTO public.document_counters AS c (tenant_id, outlet_id, counter_kind, period, last_value)
  VALUES (app.current_tenant_id(), p_outlet, p_kind, p_period, 1)
  ON CONFLICT (tenant_id, outlet_id, counter_kind, period)
  DO UPDATE SET last_value = c.last_value + 1
  RETURNING c.last_value
$$;

-- e.g. ORD-20261127-0042. Pass the business date in the outlet's timezone.
CREATE FUNCTION app.next_order_number(p_outlet uuid, p_date date) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  n integer := app.next_counter(p_outlet, 'ORDER', to_char(p_date, 'YYYYMMDD'));
BEGIN
  RETURN format('ORD-%s-%s', to_char(p_date, 'YYYYMMDD'), lpad(n::text, greatest(4, length(n::text)), '0'));
END $$;

CREATE FUNCTION app.next_kot_number(p_outlet uuid, p_date date) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  n integer := app.next_counter(p_outlet, 'KOT', to_char(p_date, 'YYYYMMDD'));
BEGIN
  RETURN format('KOT-%s', lpad(n::text, greatest(4, length(n::text)), '0'));
END $$;

-- Server-assigned invoice series, e.g. A/2627/000001 (max 16 characters).
CREATE FUNCTION app.next_invoice_number(p_outlet uuid, p_series text, p_date date) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  start_year integer := extract(year FROM p_date)::int - CASE WHEN extract(month FROM p_date) < 4 THEN 1 ELSE 0 END;
  fy text := lpad((start_year % 100)::text, 2, '0') || lpad(((start_year + 1) % 100)::text, 2, '0');
  result text;
BEGIN
  IF p_series !~ '^[A-Za-z0-9-]{1,4}$' THEN
    RAISE EXCEPTION 'invoice series must be 1-4 letters, digits or hyphens' USING ERRCODE = 'check_violation';
  END IF;
  result := format('%s/%s/%s', p_series, fy,
    lpad(app.next_counter(p_outlet, 'INVOICE:' || p_series, fy)::text, 6, '0'));
  RETURN result;
END $$;
