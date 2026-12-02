-- Section E (channel hub, quick-commerce procurement) and the AI log from section F.

CREATE TABLE channel_integrations (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           uuid NOT NULL REFERENCES tenants (id),
  outlet_id           uuid NOT NULL,
  provider_code       channel_provider NOT NULL,
  channel_category    channel_category NOT NULL,
  -- Both secrets hold application-layer ciphertext; the database never sees keys.
  api_key_encrypted   text,
  webhook_secret      text,
  store_mapping_id    varchar(128) NOT NULL,
  auto_accept_orders  boolean NOT NULL DEFAULT false,
  auto_sync_stock_out boolean NOT NULL DEFAULT true,
  is_active           boolean NOT NULL DEFAULT false,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  deleted_at          timestamptz,
  CONSTRAINT channels_outlet_fk FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlets (tenant_id, id),
  CONSTRAINT channels_category_matches CHECK (
    provider_code = 'CUSTOM_WEBHOOK'
    OR (provider_code IN ('ZOMATO', 'SWIGGY', 'ONDC_SELLER')) = (channel_category = 'FOOD_DELIVERY_OUTBOUND')
  ),
  CONSTRAINT channels_active_needs_secret CHECK (NOT is_active OR webhook_secret IS NOT NULL)
);
CREATE UNIQUE INDEX channels_provider_uq ON channel_integrations (tenant_id, outlet_id, provider_code, channel_category)
  WHERE deleted_at IS NULL;
-- Webhook URLs carry the integration id, so this needs to be unique only per tenant.
-- A cluster-wide constraint would let one tenant probe or claim another's store id.
CREATE UNIQUE INDEX channels_store_mapping_uq ON channel_integrations (tenant_id, provider_code, store_mapping_id)
  WHERE is_active AND deleted_at IS NULL;

CREATE TABLE quick_commerce_procurement_orders (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            uuid NOT NULL REFERENCES tenants (id),
  outlet_id            uuid NOT NULL,
  provider_code        varchar(40)         NOT NULL,
  external_po_id       varchar(128),
  triggered_by         procurement_trigger NOT NULL,
  items_json           jsonb               NOT NULL
                       CHECK (jsonb_typeof(items_json) = 'array' AND jsonb_array_length(items_json) > 0),
  total_cost           numeric(10,2)       NOT NULL CHECK (total_cost >= 0),
  delivery_eta_minutes integer             CHECK (delivery_eta_minutes >= 0),
  status               procurement_status  NOT NULL DEFAULT 'DRAFT',
  created_at           timestamptz         NOT NULL DEFAULT now(),
  updated_at           timestamptz         NOT NULL DEFAULT now(),
  deleted_at           timestamptz,
  CONSTRAINT procurement_outlet_fk FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlets (tenant_id, id)
);
CREATE UNIQUE INDEX procurement_external_uq
  ON quick_commerce_procurement_orders (tenant_id, outlet_id, provider_code, external_po_id)
  WHERE external_po_id IS NOT NULL;
CREATE INDEX procurement_status_idx
  ON quick_commerce_procurement_orders (tenant_id, outlet_id, status, created_at DESC);

CREATE TABLE ai_recommendations_log (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES tenants (id),
  outlet_id        uuid NOT NULL,
  module           ai_module    NOT NULL,
  payload_json     jsonb        NOT NULL,
  confidence_score numeric(3,2) NOT NULL CHECK (confidence_score BETWEEN 0 AND 1),
  is_actioned      boolean      NOT NULL DEFAULT false,
  created_at       timestamptz  NOT NULL DEFAULT now(),
  updated_at       timestamptz  NOT NULL DEFAULT now(),
  deleted_at       timestamptz,
  CONSTRAINT ai_log_outlet_fk FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlets (tenant_id, id)
);
CREATE INDEX ai_log_module_idx ON ai_recommendations_log (tenant_id, outlet_id, module, created_at DESC);
