-- neon/ci/00_mock_neon_auth.sql
-- Replaces supabase/ci/00_mock_supabase.sql
-- Neon has no auth schema. Identity is via GUC app.current_profile_id

-- Role used by all RLS policies in 6rls.sql
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_backend') THEN
    CREATE ROLE app_backend LOGIN;
  END IF;
END $$;

-- Grant so pg_prove can connect as app_backend if needed
GRANT ALL ON ALL TABLES IN SCHEMA public TO app_backend;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO app_backend;

-- Helper for tests: set who "I am" for this transaction
-- Usage in pgTAP: SELECT set_current_profile('00000000-...-uuid');
CREATE OR REPLACE FUNCTION public.set_current_profile(p_profile_id uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER AS $$
  SELECT set_config('app.current_profile_id', p_profile_id::text, true);
$$;

-- Helper: clear identity (anonymous)
CREATE OR REPLACE FUNCTION public.clear_current_profile()
RETURNS void LANGUAGE sql SECURITY DEFINER AS $$
  SELECT set_config('app.current_profile_id', '', true);
$$;

-- Make sure get_current_profile_id() exists even if 3functions.sql
-- hasn't run yet (it will be replaced by the real one)
CREATE OR REPLACE FUNCTION public.get_current_profile_id()
RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.current_profile_id', true), '')::uuid;
$$;
