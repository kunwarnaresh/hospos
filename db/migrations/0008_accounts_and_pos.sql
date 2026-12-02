-- What the API needs on top of the schema: sign-in sessions and the POS records
-- that terminals keep in step.
--
-- POS data is stored as one JSON record per order, line, dish and so on, in the
-- shape the shared domain rules use. The relational tables from 0002-0006 hold the
-- accounts; moving POS data into them is a later step.

ALTER TABLE tenants ADD COLUMN trial_ends_at timestamptz NOT NULL DEFAULT now() + interval '14 days';

CREATE TABLE pos_workspaces (
  tenant_id  uuid   NOT NULL,
  outlet_id  uuid   NOT NULL,
  -- Rises with every accepted change, so terminals know when to fetch again.
  version    bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, outlet_id),
  CONSTRAINT workspaces_outlet_fk FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlets (tenant_id, id)
);

CREATE TABLE pos_records (
  tenant_id  uuid        NOT NULL,
  outlet_id  uuid        NOT NULL,
  collection varchar(40) NOT NULL,
  record_id  varchar(64) NOT NULL,
  data       jsonb       NOT NULL,
  -- Keeps records in the order they were first created.
  position   bigint      GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  PRIMARY KEY (tenant_id, outlet_id, collection, record_id),
  CONSTRAINT records_workspace_fk FOREIGN KEY (tenant_id, outlet_id) REFERENCES pos_workspaces (tenant_id, outlet_id)
);

-- A terminal. Each owns its invoice series so it can bill while offline.
CREATE TABLE pos_devices (
  tenant_id        uuid       NOT NULL,
  outlet_id        uuid       NOT NULL,
  device_code      varchar(4) NOT NULL CHECK (device_code ~ '^[A-Z0-9]{1,4}$'),
  device_key       uuid       NOT NULL,
  sequences        jsonb      NOT NULL DEFAULT '{}',
  counter_order_id uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, outlet_id, device_code),
  CONSTRAINT devices_workspace_fk FOREIGN KEY (tenant_id, outlet_id) REFERENCES pos_workspaces (tenant_id, outlet_id)
);
CREATE UNIQUE INDEX devices_key_uq ON pos_devices (tenant_id, outlet_id, device_key);

CREATE TABLE auth_sessions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants (id),
  outlet_id       uuid NOT NULL,
  user_id         uuid NOT NULL,
  -- Only a digest is kept, so a copy of this table cannot be used to sign in.
  token_hash      text NOT NULL CHECK (char_length(token_hash) = 64),
  device_code     varchar(4) NOT NULL,
  -- The staff member using the terminal; null while it is locked.
  acting_staff_id uuid,
  expires_at      timestamptz NOT NULL,
  revoked_at      timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sessions_user_fk FOREIGN KEY (tenant_id, user_id) REFERENCES users_and_staff (tenant_id, id),
  CONSTRAINT sessions_device_fk FOREIGN KEY (tenant_id, outlet_id, device_code)
    REFERENCES pos_devices (tenant_id, outlet_id, device_code)
);
CREATE UNIQUE INDEX sessions_token_uq ON auth_sessions (tenant_id, token_hash);

-- Every change a terminal sent: stops it applying twice and records who did what.
CREATE TABLE pos_operations (
  tenant_id   uuid        NOT NULL,
  outlet_id   uuid        NOT NULL,
  op_id       uuid        NOT NULL,
  device_code varchar(4)  NOT NULL,
  staff_id    uuid,
  command     varchar(60) NOT NULL,
  args        jsonb       NOT NULL,
  accepted    boolean     NOT NULL,
  error       text,
  made_at     timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, outlet_id, op_id),
  CONSTRAINT operations_workspace_fk FOREIGN KEY (tenant_id, outlet_id) REFERENCES pos_workspaces (tenant_id, outlet_id)
);

DO $$
DECLARE
  name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['pos_workspaces', 'pos_records', 'pos_devices', 'auth_sessions', 'pos_operations']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', name);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', name);
    EXECUTE format('CREATE POLICY tenant_isolation ON public.%I
                      USING (tenant_id = app.current_tenant_id())
                      WITH CHECK (tenant_id = app.current_tenant_id())', name);
    IF name <> 'pos_operations' THEN
      EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON public.%I
                        FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at()', name || '_touch', name);
    END IF;
  END LOOP;
END $$;

-- No DELETE anywhere, and the operation log cannot even be edited.
GRANT SELECT, INSERT, UPDATE ON pos_workspaces, pos_records, pos_devices, auth_sessions TO hospos_app;
GRANT SELECT, INSERT ON pos_operations TO hospos_app;
