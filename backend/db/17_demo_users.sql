-- ============================================================================
-- 17_demo_users.sql: Seed and Link Demo Accounts via Supabase Auth
-- Platform: Supabase PostgreSQL
-- ============================================================================
-- Description:
-- Looks up auth.users by email and links four demo accounts into the CRM schema:
--   1. demo.branchhead@example.com (existing advisor, role stays branch_head)
--   2. demo.firmadmin@example.com  (advisors row, role firm_admin, same firm as branch head)
--   3. demo.client@example.com     (sets client_profiles.auth_user_id for Aarav Demo Sharma)
--   4. demo.platform@example.com   (advisors row, role platform_admin, own platform firm)
--
-- Pattern:
--   INSERT INTO ... SELECT id FROM auth.users WHERE email = ..., ON CONFLICT DO UPDATE
--
-- Security:
--   NO PASSWORDS ARE USED OR STORED IN THIS FILE.
--   Passphrases/credentials reside strictly within Supabase auth.users.
-- ============================================================================


-- ----------------------------------------------------------------------------
-- 0. SCHEMA PREREQUISITES (Tables, Columns & Constraints)
-- ----------------------------------------------------------------------------

-- Ensure firms table exists
CREATE TABLE IF NOT EXISTS public.firms (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    plan TEXT DEFAULT 'Starter',
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Ensure advisors.firm_id column exists
ALTER TABLE public.advisors
    ADD COLUMN IF NOT EXISTS firm_id UUID REFERENCES public.firms(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_advisors_firm_id ON public.advisors(firm_id);

-- Ensure advisors.role check constraint supports all platform and staff roles
ALTER TABLE public.advisors DROP CONSTRAINT IF EXISTS advisors_role_check;
ALTER TABLE public.advisors ADD CONSTRAINT advisors_role_check CHECK (
    role IN ('solo', 'rm', 'branch_head', 'admin', 'firm_admin', 'platform_admin', 'ops', 'compliance')
);

-- Ensure client_profiles has auth_user_id foreign key column
ALTER TABLE public.client_profiles
    ADD COLUMN IF NOT EXISTS auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_client_profiles_auth_user_id ON public.client_profiles(auth_user_id);


-- ----------------------------------------------------------------------------
-- 1. FIRMS SEED
-- ----------------------------------------------------------------------------
-- f1: Shared firm for Branch Head and Firm Admin (Apex Wealth Advisory)
-- f2: Dedicated platform management firm for Platform Admin (MFD Platform HQ)
INSERT INTO public.firms (id, name, plan, is_active)
VALUES
    ('f1000000-0000-0000-0000-000000000001'::uuid, 'Apex Wealth Advisory', 'Enterprise', true),
    ('f2000000-0000-0000-0000-000000000002'::uuid, 'MFD Platform HQ', 'Enterprise', true)
ON CONFLICT (id) DO UPDATE
SET name = EXCLUDED.name,
    plan = EXCLUDED.plan,
    is_active = EXCLUDED.is_active,
    updated_at = now();


-- ----------------------------------------------------------------------------
-- 2. DEMO BRANCH HEAD (demo.branchhead@example.com)
-- Existing advisor, role stays branch_head, associated with Apex Wealth Advisory.
-- ----------------------------------------------------------------------------
DELETE FROM public.advisors
WHERE email = 'demo.branchhead@example.com'
  AND id NOT IN (SELECT id FROM auth.users WHERE email = 'demo.branchhead@example.com');

INSERT INTO public.advisors (
    id,
    full_name,
    email,
    role,
    parent_advisor_id,
    firm_id
)
SELECT
    u.id,
    COALESCE(u.raw_user_meta_data->>'full_name', 'Demo Branch Head'),
    'demo.branchhead@example.com',
    'branch_head',
    NULL,
    'f1000000-0000-0000-0000-000000000001'::uuid
FROM auth.users u
WHERE u.email = 'demo.branchhead@example.com'
ON CONFLICT (id) DO UPDATE
SET full_name = EXCLUDED.full_name,
    email = EXCLUDED.email,
    role = 'branch_head',
    firm_id = COALESCE(public.advisors.firm_id, EXCLUDED.firm_id),
    updated_at = now();


-- ----------------------------------------------------------------------------
-- 3. DEMO FIRM ADMIN (demo.firmadmin@example.com)
-- Advisors row, role firm_admin, same firm as the branch head.
-- ----------------------------------------------------------------------------
DELETE FROM public.advisors
WHERE email = 'demo.firmadmin@example.com'
  AND id NOT IN (SELECT id FROM auth.users WHERE email = 'demo.firmadmin@example.com');

INSERT INTO public.advisors (
    id,
    full_name,
    email,
    role,
    parent_advisor_id,
    firm_id
)
SELECT
    u.id,
    COALESCE(u.raw_user_meta_data->>'full_name', 'Demo Firm Admin'),
    'demo.firmadmin@example.com',
    'firm_admin',
    NULL,
    COALESCE(
        (SELECT firm_id FROM public.advisors WHERE email = 'demo.branchhead@example.com' AND firm_id IS NOT NULL LIMIT 1),
        'f1000000-0000-0000-0000-000000000001'::uuid
    )
FROM auth.users u
WHERE u.email = 'demo.firmadmin@example.com'
ON CONFLICT (id) DO UPDATE
SET full_name = EXCLUDED.full_name,
    email = EXCLUDED.email,
    role = 'firm_admin',
    firm_id = EXCLUDED.firm_id,
    updated_at = now();


-- ----------------------------------------------------------------------------
-- 4. DEMO CLIENT (demo.client@example.com)
-- Sets client_profiles.auth_user_id for the client 'Aarav Demo Sharma'.
-- ----------------------------------------------------------------------------
-- Step 4a: Link auth_user_id on existing seeded Aarav Demo Sharma profile
UPDATE public.client_profiles
SET auth_user_id = u.id,
    email = 'demo.client@example.com',
    updated_at = now()
FROM auth.users u
WHERE u.email = 'demo.client@example.com'
  AND (
    public.client_profiles.full_name = 'Aarav Demo Sharma'
    OR public.client_profiles.client_id = 'c1000000-0000-0000-0000-000000000001'::uuid
  );

-- Step 4b: Insert Aarav Demo Sharma if not present, linking to auth.users id
INSERT INTO public.client_profiles (
    client_id,
    advisor_id,
    auth_user_id,
    pan_hash,
    full_name,
    email,
    mobile_number,
    risk_profile,
    kyc_status
)
SELECT
    'c1000000-0000-0000-0000-000000000001'::uuid,
    COALESCE(
        (SELECT id FROM public.advisors WHERE email = 'demo.branchhead@example.com' LIMIT 1),
        (SELECT id FROM auth.users WHERE email = 'demo.branchhead@example.com' LIMIT 1),
        '31a9167e-7cb1-4293-b7a8-8cc638b25c66'::uuid
    ),
    u.id,
    encode(sha256('DEMO-PAN-001'::bytea), 'hex'),
    'Aarav Demo Sharma',
    'demo.client@example.com',
    '90000 00001',
    'Aggressive',
    'Verified'
FROM auth.users u
WHERE u.email = 'demo.client@example.com'
ON CONFLICT (client_id) DO UPDATE
SET auth_user_id = EXCLUDED.auth_user_id,
    email = EXCLUDED.email,
    full_name = 'Aarav Demo Sharma',
    updated_at = now();


-- ----------------------------------------------------------------------------
-- 5. DEMO PLATFORM ADMIN (demo.platform@example.com)
-- Advisors row, role platform_admin, own platform firm (MFD Platform HQ).
-- ----------------------------------------------------------------------------
DELETE FROM public.advisors
WHERE email = 'demo.platform@example.com'
  AND id NOT IN (SELECT id FROM auth.users WHERE email = 'demo.platform@example.com');

INSERT INTO public.advisors (
    id,
    full_name,
    email,
    role,
    parent_advisor_id,
    firm_id
)
SELECT
    u.id,
    COALESCE(u.raw_user_meta_data->>'full_name', 'Demo Platform Administrator'),
    'demo.platform@example.com',
    'platform_admin',
    NULL,
    'f2000000-0000-0000-0000-000000000002'::uuid
FROM auth.users u
WHERE u.email = 'demo.platform@example.com'
ON CONFLICT (id) DO UPDATE
SET full_name = EXCLUDED.full_name,
    email = EXCLUDED.email,
    role = 'platform_admin',
    firm_id = EXCLUDED.firm_id,
    updated_at = now();
