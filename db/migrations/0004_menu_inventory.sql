-- Section C: menu, modifiers, inventory and recipe bill of materials.

CREATE TABLE menu_categories (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL REFERENCES tenants (id),
  outlet_id          uuid NOT NULL,
  parent_category_id uuid,
  name               varchar(100) NOT NULL,
  kds_station        kds_station  NOT NULL DEFAULT 'MAIN_KITCHEN',
  sort_order         integer      NOT NULL DEFAULT 0,
  is_active          boolean      NOT NULL DEFAULT true,
  created_at         timestamptz  NOT NULL DEFAULT now(),
  updated_at         timestamptz  NOT NULL DEFAULT now(),
  deleted_at         timestamptz,
  CONSTRAINT categories_scope_key UNIQUE (tenant_id, outlet_id, id),
  CONSTRAINT categories_outlet_fk FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlets (tenant_id, id),
  CONSTRAINT categories_parent_fk FOREIGN KEY (tenant_id, outlet_id, parent_category_id)
    REFERENCES menu_categories (tenant_id, outlet_id, id),
  CONSTRAINT categories_not_own_parent CHECK (parent_category_id IS DISTINCT FROM id)
);
CREATE INDEX categories_outlet_idx ON menu_categories (tenant_id, outlet_id, sort_order);

CREATE TABLE menu_items (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL REFERENCES tenants (id),
  outlet_id          uuid NOT NULL,
  category_id        uuid NOT NULL,
  item_code          varchar(64)   NOT NULL,
  name               varchar(160)  NOT NULL,
  description        text,
  dietary_type       dietary_type  NOT NULL,
  base_price         numeric(10,2) NOT NULL CHECK (base_price >= 0),
  packaging_charge   numeric(10,2) NOT NULL DEFAULT 0.00 CHECK (packaging_charge >= 0),
  hsn_code           varchar(8)    CHECK (hsn_code ~ '^[0-9]{4,8}$'),
  gst_rate_percent   numeric(5,2)  NOT NULL DEFAULT 5.00 CHECK (gst_rate_percent BETWEEN 0 AND 100),
  is_tax_inclusive   boolean       NOT NULL DEFAULT false,
  prep_time_minutes  integer       NOT NULL DEFAULT 15 CHECK (prep_time_minutes >= 0),
  is_available       boolean       NOT NULL DEFAULT true,
  out_of_stock_until timestamptz,
  image_url          text,
  created_at         timestamptz   NOT NULL DEFAULT now(),
  updated_at         timestamptz   NOT NULL DEFAULT now(),
  deleted_at         timestamptz,
  CONSTRAINT items_scope_key UNIQUE (tenant_id, outlet_id, id),
  CONSTRAINT items_category_fk FOREIGN KEY (tenant_id, outlet_id, category_id)
    REFERENCES menu_categories (tenant_id, outlet_id, id)
);
CREATE UNIQUE INDEX items_code_uq ON menu_items (tenant_id, outlet_id, item_code) WHERE deleted_at IS NULL;
CREATE INDEX items_category_idx ON menu_items (tenant_id, outlet_id, category_id) WHERE deleted_at IS NULL;

CREATE TABLE item_variants_and_addons (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenants (id),
  outlet_id      uuid NOT NULL,
  menu_item_id   uuid NOT NULL,
  group_name     varchar(80)    NOT NULL,
  option_name    varchar(80)    NOT NULL,
  selection_type selection_type NOT NULL,
  price_delta    numeric(10,2)  NOT NULL DEFAULT 0.00,
  is_default     boolean        NOT NULL DEFAULT false,
  created_at     timestamptz    NOT NULL DEFAULT now(),
  updated_at     timestamptz    NOT NULL DEFAULT now(),
  deleted_at     timestamptz,
  CONSTRAINT variants_scope_key UNIQUE (tenant_id, outlet_id, menu_item_id, id),
  CONSTRAINT variants_item_fk FOREIGN KEY (tenant_id, outlet_id, menu_item_id)
    REFERENCES menu_items (tenant_id, outlet_id, id)
);
CREATE UNIQUE INDEX variants_option_uq ON item_variants_and_addons (tenant_id, menu_item_id, group_name, option_name)
  WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX variants_one_default_uq ON item_variants_and_addons (tenant_id, menu_item_id, group_name)
  WHERE is_default AND selection_type = 'SINGLE_MANDATORY' AND deleted_at IS NULL;

CREATE TABLE inventory_items (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL REFERENCES tenants (id),
  outlet_id         uuid NOT NULL,
  sku               varchar(64)     NOT NULL,
  name              varchar(160)    NOT NULL,
  unit_of_measure   unit_of_measure NOT NULL,
  current_stock     numeric(12,3)   NOT NULL DEFAULT 0 CHECK (current_stock >= 0),
  reorder_level     numeric(12,3)   NOT NULL DEFAULT 0 CHECK (reorder_level >= 0),
  avg_cost_per_unit numeric(10,2)   NOT NULL DEFAULT 0 CHECK (avg_cost_per_unit >= 0),
  version           integer         NOT NULL DEFAULT 1,
  created_at        timestamptz     NOT NULL DEFAULT now(),
  updated_at        timestamptz     NOT NULL DEFAULT now(),
  deleted_at        timestamptz,
  CONSTRAINT inventory_scope_key UNIQUE (tenant_id, outlet_id, id),
  CONSTRAINT inventory_outlet_fk FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlets (tenant_id, id)
);
CREATE UNIQUE INDEX inventory_sku_uq ON inventory_items (tenant_id, outlet_id, sku) WHERE deleted_at IS NULL;
CREATE INDEX inventory_low_stock_idx ON inventory_items (tenant_id, outlet_id)
  WHERE current_stock <= reorder_level AND deleted_at IS NULL;

CREATE TABLE recipe_bom (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL REFERENCES tenants (id),
  outlet_id         uuid NOT NULL,
  menu_item_id      uuid NOT NULL,
  variant_id        uuid,
  inventory_item_id uuid NOT NULL,
  quantity_required numeric(10,3) NOT NULL CHECK (quantity_required > 0),
  wastage_percent   numeric(5,2)  NOT NULL DEFAULT 0 CHECK (wastage_percent BETWEEN 0 AND 100),
  created_at        timestamptz   NOT NULL DEFAULT now(),
  updated_at        timestamptz   NOT NULL DEFAULT now(),
  deleted_at        timestamptz,
  CONSTRAINT bom_item_fk FOREIGN KEY (tenant_id, outlet_id, menu_item_id)
    REFERENCES menu_items (tenant_id, outlet_id, id),
  -- A variant-specific line must use a variant of the same menu item.
  CONSTRAINT bom_variant_fk FOREIGN KEY (tenant_id, outlet_id, menu_item_id, variant_id)
    REFERENCES item_variants_and_addons (tenant_id, outlet_id, menu_item_id, id),
  CONSTRAINT bom_inventory_fk FOREIGN KEY (tenant_id, outlet_id, inventory_item_id)
    REFERENCES inventory_items (tenant_id, outlet_id, id)
);
CREATE UNIQUE INDEX bom_line_uq ON recipe_bom (tenant_id, menu_item_id, variant_id, inventory_item_id)
  NULLS NOT DISTINCT WHERE deleted_at IS NULL;
CREATE INDEX bom_inventory_idx ON recipe_bom (tenant_id, outlet_id, inventory_item_id);
