-- Section B (floor plan, reservations) plus customers, which reservations reference.

CREATE TABLE customers (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           uuid NOT NULL REFERENCES tenants (id),
  name                varchar(160) NOT NULL,
  phone               varchar(20)  NOT NULL CHECK (phone ~ '^\+?[0-9]{7,15}$'),
  email               citext,
  loyalty_points      integer       NOT NULL DEFAULT 0 CHECK (loyalty_points >= 0),
  total_visits        integer       NOT NULL DEFAULT 0 CHECK (total_visits >= 0),
  lifetime_spend      numeric(12,2) NOT NULL DEFAULT 0 CHECK (lifetime_spend >= 0),
  dietary_preferences varchar(255),
  last_visit_at       timestamptz,
  created_at          timestamptz  NOT NULL DEFAULT now(),
  updated_at          timestamptz  NOT NULL DEFAULT now(),
  deleted_at          timestamptz,
  CONSTRAINT customers_tenant_id_key UNIQUE (tenant_id, id)
);
CREATE UNIQUE INDEX customers_phone_uq ON customers (tenant_id, phone) WHERE deleted_at IS NULL;

CREATE TABLE floor_zones (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES tenants (id),
  outlet_id        uuid NOT NULL,
  zone_name        varchar(80)  NOT NULL,
  sort_order       integer      NOT NULL DEFAULT 0,
  price_multiplier numeric(4,2) NOT NULL DEFAULT 1.00 CHECK (price_multiplier > 0),
  created_at       timestamptz  NOT NULL DEFAULT now(),
  updated_at       timestamptz  NOT NULL DEFAULT now(),
  deleted_at       timestamptz,
  CONSTRAINT floor_zones_scope_key UNIQUE (tenant_id, outlet_id, id),
  CONSTRAINT floor_zones_outlet_fk FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlets (tenant_id, id)
);
CREATE UNIQUE INDEX floor_zones_name_uq ON floor_zones (tenant_id, outlet_id, lower(zone_name)) WHERE deleted_at IS NULL;

CREATE TABLE restaurant_tables (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id              uuid NOT NULL REFERENCES tenants (id),
  outlet_id              uuid NOT NULL,
  zone_id                uuid NOT NULL,
  table_number           varchar(12) NOT NULL,
  seating_capacity       integer     NOT NULL CHECK (seating_capacity BETWEEN 1 AND 100),
  shape                  table_shape NOT NULL DEFAULT 'SQUARE',
  pos_x                  integer     NOT NULL DEFAULT 0 CHECK (pos_x >= 0),
  pos_y                  integer     NOT NULL DEFAULT 0 CHECK (pos_y >= 0),
  width_px               integer     NOT NULL DEFAULT 110 CHECK (width_px BETWEEN 40 AND 600),
  height_px              integer     NOT NULL DEFAULT 110 CHECK (height_px BETWEEN 40 AND 600),
  rotation_deg           integer     NOT NULL DEFAULT 0 CHECK (rotation_deg >= 0 AND rotation_deg < 360),
  status                 table_status NOT NULL DEFAULT 'AVAILABLE',
  merged_parent_table_id uuid,
  active_order_id        uuid,        -- FK added in 0005, after orders exists
  seated_at              timestamptz,
  assigned_waiter_id     uuid,
  version                integer     NOT NULL DEFAULT 1,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  deleted_at             timestamptz,
  CONSTRAINT tables_scope_key UNIQUE (tenant_id, outlet_id, id),
  CONSTRAINT tables_zone_fk FOREIGN KEY (tenant_id, outlet_id, zone_id)
    REFERENCES floor_zones (tenant_id, outlet_id, id),
  CONSTRAINT tables_parent_fk FOREIGN KEY (tenant_id, outlet_id, merged_parent_table_id)
    REFERENCES restaurant_tables (tenant_id, outlet_id, id),
  CONSTRAINT tables_waiter_fk FOREIGN KEY (tenant_id, assigned_waiter_id)
    REFERENCES users_and_staff (tenant_id, id),
  CONSTRAINT tables_not_own_parent CHECK (merged_parent_table_id IS DISTINCT FROM id),
  CONSTRAINT tables_idle_has_no_order
    CHECK (status NOT IN ('AVAILABLE', 'RESERVED', 'DIRTY_CLEANING') OR active_order_id IS NULL)
);
CREATE UNIQUE INDEX tables_number_uq ON restaurant_tables (tenant_id, outlet_id, table_number) WHERE deleted_at IS NULL;
CREATE INDEX tables_zone_idx ON restaurant_tables (tenant_id, outlet_id, zone_id);
CREATE INDEX tables_parent_idx ON restaurant_tables (merged_parent_table_id) WHERE merged_parent_table_id IS NOT NULL;

-- Merged groups are exactly one level deep: no chains and no cycles.
CREATE FUNCTION app.check_table_merge() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  parent_parent uuid;
BEGIN
  IF NEW.merged_parent_table_id IS NULL THEN
    RETURN NEW;
  END IF;
  -- Lock the parent so two concurrent merges cannot build a chain.
  SELECT merged_parent_table_id INTO parent_parent
    FROM restaurant_tables WHERE id = NEW.merged_parent_table_id FOR UPDATE;
  IF parent_parent IS NOT NULL THEN
    RAISE EXCEPTION 'table % is already merged into another table', NEW.merged_parent_table_id
      USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM restaurant_tables WHERE merged_parent_table_id = NEW.id) THEN
    RAISE EXCEPTION 'table % has merged tables and cannot be merged itself', NEW.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tables_merge_guard
  BEFORE INSERT OR UPDATE OF merged_parent_table_id ON restaurant_tables
  FOR EACH ROW EXECUTE FUNCTION app.check_table_merge();

-- Declared IMMUTABLE legitimately: adding whole minutes does not depend on the
-- session timezone (only day and month intervals do).
CREATE FUNCTION app.reservation_window(starts_at timestamptz, minutes integer) RETURNS tstzrange
LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  RETURN tstzrange(starts_at, starts_at + make_interval(mins => minutes), '[)');
END $$;

CREATE TABLE reservations_and_waitlist (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id              uuid NOT NULL REFERENCES tenants (id),
  outlet_id              uuid NOT NULL,
  customer_id            uuid,
  guest_name             varchar(160) NOT NULL,
  guest_phone            varchar(20)  NOT NULL,
  party_size             integer      NOT NULL CHECK (party_size BETWEEN 1 AND 500),
  reservation_type       reservation_type NOT NULL,
  reservation_time       timestamptz  NOT NULL,
  duration_minutes       integer      NOT NULL DEFAULT 90 CHECK (duration_minutes BETWEEN 15 AND 720),
  assigned_table_id      uuid,
  status                 reservation_status NOT NULL DEFAULT 'PENDING',
  special_requests       text,
  whatsapp_reminder_sent boolean      NOT NULL DEFAULT false,
  created_at             timestamptz  NOT NULL DEFAULT now(),
  updated_at             timestamptz  NOT NULL DEFAULT now(),
  deleted_at             timestamptz,
  CONSTRAINT reservations_outlet_fk FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlets (tenant_id, id),
  CONSTRAINT reservations_customer_fk FOREIGN KEY (tenant_id, customer_id) REFERENCES customers (tenant_id, id),
  CONSTRAINT reservations_table_fk FOREIGN KEY (tenant_id, outlet_id, assigned_table_id)
    REFERENCES restaurant_tables (tenant_id, outlet_id, id),
  -- Confirmed bookings on one table cannot overlap. Seated parties are guarded by
  -- orders_one_open_per_table_uq instead, since real seating times drift.
  CONSTRAINT reservations_no_double_booking EXCLUDE USING gist (
    tenant_id WITH =,
    assigned_table_id WITH =,
    app.reservation_window(reservation_time, duration_minutes) WITH &&
  ) WHERE (assigned_table_id IS NOT NULL AND status = 'CONFIRMED' AND deleted_at IS NULL)
);
CREATE INDEX reservations_day_idx ON reservations_and_waitlist (tenant_id, outlet_id, reservation_time)
  WHERE deleted_at IS NULL;
CREATE INDEX reservations_customer_idx ON reservations_and_waitlist (tenant_id, customer_id);
