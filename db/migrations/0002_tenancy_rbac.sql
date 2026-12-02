-- Section A: tenants, outlets, users_and_staff.
--
-- Isolation convention used by every migration:
--   * every row carries tenant_id (protected by RLS in 0007);
--   * parents expose UNIQUE (tenant_id, id) or (tenant_id, outlet_id, id);
--   * children reference those composite keys. PostgreSQL foreign-key checks
--     bypass RLS, so a single-column FK would let one tenant point at another's row.

CREATE TABLE tenants (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_name       varchar(160) NOT NULL CHECK (btrim(business_name) <> ''),
  legal_entity_name   varchar(200) NOT NULL,
  subdomain           varchar(63)  NOT NULL
                      CHECK (subdomain ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$'),
  subscription_plan   subscription_plan   NOT NULL DEFAULT 'STARTER',
  subscription_status subscription_status NOT NULL DEFAULT 'TRIAL',
  billing_email       varchar(254) NOT NULL CHECK (billing_email ~ '^[^@\s]+@[^@\s]+$'),
  default_currency    varchar(3)   NOT NULL DEFAULT 'INR' CHECK (default_currency ~ '^[A-Z]{3}$'),
  timezone            varchar(64)  NOT NULL DEFAULT 'Asia/Kolkata',
  created_at          timestamptz  NOT NULL DEFAULT now(),
  updated_at          timestamptz  NOT NULL DEFAULT now(),
  deleted_at          timestamptz,
  -- Subdomains are never recycled, even after soft deletion.
  CONSTRAINT tenants_subdomain_key UNIQUE (subdomain)
);

CREATE TABLE outlets (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                  uuid NOT NULL REFERENCES tenants (id),
  outlet_name                varchar(160) NOT NULL,
  outlet_code                varchar(20)  NOT NULL,
  address_line1              text         NOT NULL,
  city                       varchar(80)  NOT NULL,
  state                      varchar(80)  NOT NULL,
  pincode                    varchar(12)  NOT NULL,
  gstin                      varchar(15)
                             CHECK (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  fssai_number               varchar(14)  CHECK (fssai_number ~ '^[0-9]{14}$'),
  phone                      varchar(20)  NOT NULL,
  is_accepting_online_orders boolean      NOT NULL DEFAULT false,
  opening_time               time         NOT NULL DEFAULT '11:00',
  closing_time               time         NOT NULL DEFAULT '23:00',
  tax_scheme                 tax_scheme   NOT NULL DEFAULT 'REGULAR_GST',
  service_charge_percent     numeric(5,2) NOT NULL DEFAULT 0
                             CHECK (service_charge_percent BETWEEN 0 AND 100),
  upi_vpa                    varchar(120),
  created_at                 timestamptz  NOT NULL DEFAULT now(),
  updated_at                 timestamptz  NOT NULL DEFAULT now(),
  deleted_at                 timestamptz,
  CONSTRAINT outlets_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT outlets_gst_requires_gstin
    CHECK (tax_scheme NOT IN ('REGULAR_GST', 'COMPOSITION_GST') OR gstin IS NOT NULL)
);
CREATE UNIQUE INDEX outlets_code_uq ON outlets (tenant_id, outlet_code) WHERE deleted_at IS NULL;

CREATE TABLE users_and_staff (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants (id),
  outlet_id     uuid,
  full_name     varchar(160) NOT NULL,
  email         citext       NOT NULL CHECK (char_length(email) <= 254),
  phone         varchar(20),
  password_hash text         NOT NULL,
  -- A slow-hash digest of the 4-6 digit PIN. Digests do not fit in VARCHAR(6).
  pos_pin_hash  text         CHECK (pos_pin_hash IS NULL OR char_length(pos_pin_hash) >= 32),
  role          staff_role   NOT NULL,
  is_active     boolean      NOT NULL DEFAULT true,
  created_at    timestamptz  NOT NULL DEFAULT now(),
  updated_at    timestamptz  NOT NULL DEFAULT now(),
  deleted_at    timestamptz,
  CONSTRAINT users_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT users_outlet_fk FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlets (tenant_id, id),
  CONSTRAINT users_outlet_required CHECK (role = 'OWNER' OR outlet_id IS NOT NULL)
);
-- Unique per tenant, not globally: a global constraint would reveal to one tenant
-- whether an address is registered with another. Login is scoped by subdomain.
CREATE UNIQUE INDEX users_email_uq ON users_and_staff (tenant_id, email) WHERE deleted_at IS NULL;
CREATE INDEX users_outlet_idx ON users_and_staff (tenant_id, outlet_id);
