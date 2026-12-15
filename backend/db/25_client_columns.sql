-- ============================================================================
-- 25_client_columns.sql: Ensure client_profiles has firm_id, pan_masked, auth_user_id
-- Platform: Supabase PostgreSQL
-- ============================================================================

ALTER TABLE public.client_profiles
    ADD COLUMN IF NOT EXISTS firm_id UUID REFERENCES public.firms(id) ON DELETE SET NULL;

ALTER TABLE public.client_profiles
    ADD COLUMN IF NOT EXISTS pan_masked TEXT;

ALTER TABLE public.client_profiles
    ADD COLUMN IF NOT EXISTS auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_client_profiles_firm_id ON public.client_profiles(firm_id);
CREATE INDEX IF NOT EXISTS idx_client_profiles_auth_user_id ON public.client_profiles(auth_user_id);
