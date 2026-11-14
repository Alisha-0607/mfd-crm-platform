-- ============================================================================
-- 02_security.sql: Row-Level Security (RLS) & Access Grants
-- Platform: Supabase PostgreSQL
-- ============================================================================

-- 1. ENABLE ROW LEVEL SECURITY ON EVERY TABLE
alter table public.advisors enable row level security;
alter table public.client_profiles enable row level security;
alter table public.mutual_fund_holdings enable row level security;
alter table public.transactions enable row level security;
alter table public.commission_records enable row level security;
alter table public.review_queue enable row level security;
alter table public.crm_interaction_vectors enable row level security;
alter table public.api_keys enable row level security;

-- 2. SECURITY DEFINER HELPER FUNCTIONS
-- To avoid infinite recursion in RLS policies on the advisors table, we define
-- a helper function running with SECURITY DEFINER and a fixed search_path.
-- It resolves the current user's advisor ID, plus downstream advisors if they are a branch head.
create or replace function public.get_accessible_advisor_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
    -- The authenticated user themselves
    select a.id
    from public.advisors a
    where a.id = auth.uid()

    union

    -- Branch head hierarchy: child advisors who report to the current authenticated user
    select child.id
    from public.advisors child
    inner join public.advisors parent on child.parent_advisor_id = parent.id
    where parent.id = auth.uid()
      and parent.role in ('branch_head', 'admin')

    union

    -- System administrators have organization-wide visibility
    select all_adv.id
    from public.advisors all_adv
    where exists (
        select 1
        from public.advisors me
        where me.id = auth.uid()
          and me.role = 'admin'
    );
$$;

comment on function public.get_accessible_advisor_ids is 'Returns the auth.uid advisor ID plus reporting advisors for branch heads and admins.';

-- 3. POLICIES: advisors
drop policy if exists "Advisors can view self and branch reporting advisors" on public.advisors;
create policy "Advisors can view self and branch reporting advisors"
    on public.advisors
    for select
    to authenticated
    using (id in (select public.get_accessible_advisor_ids()));

drop policy if exists "Advisors can insert their own profile" on public.advisors;
create policy "Advisors can insert their own profile"
    on public.advisors
    for insert
    to authenticated
    with check (id = auth.uid());

drop policy if exists "Advisors can update their own profile" on public.advisors;
create policy "Advisors can update their own profile"
    on public.advisors
    for update
    to authenticated
    using (id = auth.uid())
    with check (id = auth.uid());

-- 4. POLICIES: client_profiles
drop policy if exists "Advisors can view their own and branch clients" on public.client_profiles;
create policy "Advisors can view their own and branch clients"
    on public.client_profiles
    for select
    to authenticated
    using (advisor_id in (select public.get_accessible_advisor_ids()));

drop policy if exists "Advisors can insert clients for themselves" on public.client_profiles;
create policy "Advisors can insert clients for themselves"
    on public.client_profiles
    for insert
    to authenticated
    with check (advisor_id = auth.uid());

drop policy if exists "Advisors can update their own and branch clients" on public.client_profiles;
create policy "Advisors can update their own and branch clients"
    on public.client_profiles
    for update
    to authenticated
    using (advisor_id in (select public.get_accessible_advisor_ids()))
    with check (advisor_id in (select public.get_accessible_advisor_ids()));

drop policy if exists "Advisors can delete their own clients" on public.client_profiles;
create policy "Advisors can delete their own clients"
    on public.client_profiles
    for delete
    to authenticated
    using (advisor_id = auth.uid());

-- 5. POLICIES: mutual_fund_holdings
drop policy if exists "Advisors can view holdings for accessible clients" on public.mutual_fund_holdings;
create policy "Advisors can view holdings for accessible clients"
    on public.mutual_fund_holdings
    for select
    to authenticated
    using (
        exists (
            select 1 from public.client_profiles cp
            where cp.client_id = mutual_fund_holdings.client_id
              and cp.advisor_id in (select public.get_accessible_advisor_ids())
        )
    );

drop policy if exists "Advisors can insert holdings for their clients" on public.mutual_fund_holdings;
create policy "Advisors can insert holdings for their clients"
    on public.mutual_fund_holdings
    for insert
    to authenticated
    with check (
        exists (
            select 1 from public.client_profiles cp
            where cp.client_id = mutual_fund_holdings.client_id
              and cp.advisor_id = auth.uid()
        )
    );

drop policy if exists "Advisors can update holdings for their clients" on public.mutual_fund_holdings;
create policy "Advisors can update holdings for their clients"
    on public.mutual_fund_holdings
    for update
    to authenticated
    using (
        exists (
            select 1 from public.client_profiles cp
            where cp.client_id = mutual_fund_holdings.client_id
              and cp.advisor_id = auth.uid()
        )
    )
    with check (
        exists (
            select 1 from public.client_profiles cp
            where cp.client_id = mutual_fund_holdings.client_id
              and cp.advisor_id = auth.uid()
        )
    );

drop policy if exists "Advisors can delete holdings for their clients" on public.mutual_fund_holdings;
create policy "Advisors can delete holdings for their clients"
    on public.mutual_fund_holdings
    for delete
    to authenticated
    using (
        exists (
            select 1 from public.client_profiles cp
            where cp.client_id = mutual_fund_holdings.client_id
              and cp.advisor_id = auth.uid()
        )
    );

-- 6. POLICIES: transactions
drop policy if exists "Advisors can view transactions for accessible clients" on public.transactions;
create policy "Advisors can view transactions for accessible clients"
    on public.transactions
    for select
    to authenticated
    using (
        exists (
            select 1 from public.client_profiles cp
            where cp.client_id = transactions.client_id
              and cp.advisor_id in (select public.get_accessible_advisor_ids())
        )
    );

drop policy if exists "Advisors can insert transactions for their clients" on public.transactions;
create policy "Advisors can insert transactions for their clients"
    on public.transactions
    for insert
    to authenticated
    with check (
        exists (
            select 1 from public.client_profiles cp
            where cp.client_id = transactions.client_id
              and cp.advisor_id = auth.uid()
        )
    );

drop policy if exists "Advisors can update transactions for their clients" on public.transactions;
create policy "Advisors can update transactions for their clients"
    on public.transactions
    for update
    to authenticated
    using (
        exists (
            select 1 from public.client_profiles cp
            where cp.client_id = transactions.client_id
              and cp.advisor_id = auth.uid()
        )
    )
    with check (
        exists (
            select 1 from public.client_profiles cp
            where cp.client_id = transactions.client_id
              and cp.advisor_id = auth.uid()
        )
    );

drop policy if exists "Advisors can delete transactions for their clients" on public.transactions;
create policy "Advisors can delete transactions for their clients"
    on public.transactions
    for delete
    to authenticated
    using (
        exists (
            select 1 from public.client_profiles cp
            where cp.client_id = transactions.client_id
              and cp.advisor_id = auth.uid()
        )
    );

-- 7. POLICIES: commission_records
drop policy if exists "Advisors can view their own and branch commissions" on public.commission_records;
create policy "Advisors can view their own and branch commissions"
    on public.commission_records
    for select
    to authenticated
    using (advisor_id in (select public.get_accessible_advisor_ids()));

drop policy if exists "Advisors can insert their own commission records" on public.commission_records;
create policy "Advisors can insert their own commission records"
    on public.commission_records
    for insert
    to authenticated
    with check (advisor_id = auth.uid());

drop policy if exists "Advisors can update their own commission records" on public.commission_records;
create policy "Advisors can update their own commission records"
    on public.commission_records
    for update
    to authenticated
    using (advisor_id = auth.uid())
    with check (advisor_id = auth.uid());

drop policy if exists "Advisors can delete their own commission records" on public.commission_records;
create policy "Advisors can delete their own commission records"
    on public.commission_records
    for delete
    to authenticated
    using (advisor_id = auth.uid());

-- 8. POLICIES: crm_interaction_vectors
drop policy if exists "Advisors can view interactions for accessible clients" on public.crm_interaction_vectors;
create policy "Advisors can view interactions for accessible clients"
    on public.crm_interaction_vectors
    for select
    to authenticated
    using (
        exists (
            select 1 from public.client_profiles cp
            where cp.client_id = crm_interaction_vectors.client_id
              and cp.advisor_id in (select public.get_accessible_advisor_ids())
        )
    );

drop policy if exists "Advisors can insert interactions for their clients" on public.crm_interaction_vectors;
create policy "Advisors can insert interactions for their clients"
    on public.crm_interaction_vectors
    for insert
    to authenticated
    with check (
        exists (
            select 1 from public.client_profiles cp
            where cp.client_id = crm_interaction_vectors.client_id
              and cp.advisor_id = auth.uid()
        )
    );

drop policy if exists "Advisors can update interactions for their clients" on public.crm_interaction_vectors;
create policy "Advisors can update interactions for their clients"
    on public.crm_interaction_vectors
    for update
    to authenticated
    using (
        exists (
            select 1 from public.client_profiles cp
            where cp.client_id = crm_interaction_vectors.client_id
              and cp.advisor_id = auth.uid()
        )
    )
    with check (
        exists (
            select 1 from public.client_profiles cp
            where cp.client_id = crm_interaction_vectors.client_id
              and cp.advisor_id = auth.uid()
        )
    );

drop policy if exists "Advisors can delete interactions for their clients" on public.crm_interaction_vectors;
create policy "Advisors can delete interactions for their clients"
    on public.crm_interaction_vectors
    for delete
    to authenticated
    using (
        exists (
            select 1 from public.client_profiles cp
            where cp.client_id = crm_interaction_vectors.client_id
              and cp.advisor_id = auth.uid()
        )
    );

-- 9. BACKEND-ONLY TABLES: review_queue & api_keys
-- Row Level Security is explicitly ENABLED for review_queue and api_keys above,
-- but NO policies are created for 'authenticated' or 'anon'.
-- Therefore, regular user sessions cannot read or write these tables via PostgREST / Supabase JS SDK.
-- Only the trusted backend service running with 'service_role' (which bypasses RLS) has access.

-- 10. ROLES & GRANTS CONFIGURATION
-- Explicit grants for service_role and authenticated roles.
-- Strictly NO access for anon role.

-- Grant full control to backend service_role (service_role bypasses RLS)
grant usage on schema public to service_role;
grant all privileges on all tables in schema public to service_role;
grant all privileges on all routines in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;

-- Grant authenticated users access to public schema and tables (scoped by RLS)
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on all routines in schema public to authenticated;

-- Revoke all permissions from anon role to prevent unauthenticated data access
revoke all on all tables in schema public from anon;
revoke all on all routines in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke usage on schema public from anon;

-- Configure future default privileges
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on routines to service_role;
alter default privileges in schema public grant all on sequences to service_role;

alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant execute on routines to authenticated;

alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on routines from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke usage on schema public from anon;
