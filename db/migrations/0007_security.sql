-- Row-level security, grants and shared triggers for every table above.

DO $$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT c.relname AS name
      FROM pg_class c
     WHERE c.relnamespace = 'public'::regnamespace
       AND c.relkind = 'r'
       AND c.relname <> 'schema_migrations'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.name);

    -- `tenants` is left unforced so the SECURITY DEFINER resolver below (owned
    -- by the table owner) can map a subdomain to an id before login.
    IF t.name = 'tenants' THEN
      EXECUTE 'CREATE POLICY tenant_isolation ON public.tenants
                 USING (id = app.current_tenant_id())
                 WITH CHECK (id = app.current_tenant_id())';
    ELSE
      EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t.name);
      EXECUTE format('CREATE POLICY tenant_isolation ON public.%I
                        USING (tenant_id = app.current_tenant_id())
                        WITH CHECK (tenant_id = app.current_tenant_id())', t.name);
    END IF;

    -- No DELETE grant: the application can only soft-delete.
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON public.%I TO hospos_app', t.name);

    IF EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = t.name AND column_name = 'updated_at') THEN
      EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON public.%I
                        FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at()', t.name || '_touch', t.name);
    END IF;

    IF EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = t.name AND column_name = 'version') THEN
      EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON public.%I
                        FOR EACH ROW EXECUTE FUNCTION app.bump_version()', t.name || '_version', t.name);
    END IF;
  END LOOP;
END $$;

-- The only cross-tenant lookup permitted before authentication.
CREATE FUNCTION app.resolve_tenant(p_subdomain text)
RETURNS TABLE (tenant_id uuid, status public.subscription_status)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
  SELECT id, subscription_status FROM public.tenants
   WHERE subdomain = lower(p_subdomain) AND deleted_at IS NULL
$$;

REVOKE ALL ON FUNCTION app.resolve_tenant(text) FROM PUBLIC;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app TO hospos_app;
