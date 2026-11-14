-- ============================================================================
-- 05_crm.sql: AgentCRM Schema, Tables, and RLS Security Policies
-- Platform: Supabase PostgreSQL
-- ============================================================================

-- 1. TABLE: opportunities
-- Sales and advisory opportunities surfaced by AgentCRM from client interactions,
-- life events, portfolio maturities, and tax planning reviews.
create table if not exists public.opportunities (
    id uuid primary key default gen_random_uuid(),
    advisor_id uuid not null references public.advisors(id) on delete cascade,
    client_id uuid not null references public.client_profiles(client_id) on delete cascade,
    opportunity_type text not null,
    reason text not null,
    suggested_message text not null,
    status text not null default 'new' check (status in ('new', 'dismissed', 'done')),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

comment on table public.opportunities is 'Advisor sales and engagement opportunities identified by AgentCRM.';
comment on column public.opportunities.opportunity_type is 'Category of opportunity (e.g., tax_saving, fd_maturity, rebalancing, sip_topup).';
comment on column public.opportunities.reason is 'Diagnostic explanation grounded in client portfolio holdings or interaction history.';
comment on column public.opportunities.suggested_message is 'Non-binding draft outreach message for advisor review; never promises guaranteed returns.';
comment on column public.opportunities.status is 'Workflow state of the opportunity: new, dismissed, or done.';

-- 2. INDEXES
create index if not exists idx_opportunities_advisor_id on public.opportunities(advisor_id);
create index if not exists idx_opportunities_client_id on public.opportunities(client_id);
create index if not exists idx_opportunities_status on public.opportunities(status);
create index if not exists idx_opportunities_created_at on public.opportunities(created_at desc);

-- 3. UPDATED_AT TRIGGER
drop trigger if exists trg_opportunities_updated_at on public.opportunities;
create trigger trg_opportunities_updated_at
    before update on public.opportunities
    for each row execute function public.set_updated_at();

-- 4. ROW LEVEL SECURITY (RLS)
alter table public.opportunities enable row level security;

-- Advisors can view their own opportunities or those belonging to reporting advisors
drop policy if exists "Advisors can view their own opportunities" on public.opportunities;
create policy "Advisors can view their own opportunities"
    on public.opportunities
    for select
    to authenticated
    using (
        advisor_id = auth.uid()
        or advisor_id in (select public.get_accessible_advisor_ids())
    );

-- Advisors can update status or details of their own opportunities
drop policy if exists "Advisors can update their own opportunities" on public.opportunities;
create policy "Advisors can update their own opportunities"
    on public.opportunities
    for update
    to authenticated
    using (advisor_id = auth.uid())
    with check (advisor_id = auth.uid());

-- Advisors can create opportunities scoped to their advisor id
drop policy if exists "Advisors can insert their own opportunities" on public.opportunities;
create policy "Advisors can insert their own opportunities"
    on public.opportunities
    for insert
    to authenticated
    with check (advisor_id = auth.uid());

-- Advisors can delete opportunities scoped to their advisor id
drop policy if exists "Advisors can delete their own opportunities" on public.opportunities;
create policy "Advisors can delete their own opportunities"
    on public.opportunities
    for delete
    to authenticated
    using (advisor_id = auth.uid());

-- 5. PERMISSIONS & ROLE GRANTS
-- Trusted backend service role has unrestricted access
grant usage on schema public to service_role;
grant all privileges on public.opportunities to service_role;

-- Authenticated advisors have scoped DML permissions enforced by RLS
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.opportunities to authenticated;

-- Strictly revoke all permissions from anonymous access
revoke all on public.opportunities from anon;
