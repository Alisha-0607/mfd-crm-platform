-- ============================================================================
-- 04_auditor.sql: Auditor Agent Tables, Rules, and RLS Policies
-- Platform: Supabase PostgreSQL
-- ============================================================================

-- 1. TABLE: commission_rules
-- Stores distributor commission rates by AMC code.
-- advisor_id is nullable: null indicates a brokerage-wide default rule.
create table if not exists public.commission_rules (
    id uuid primary key default gen_random_uuid(),
    advisor_id uuid references public.advisors(id) on delete cascade,
    amc_code text not null,
    upfront_pct numeric(5,2) not null default 0.00,
    trail_pct_annual numeric(5,2) not null default 0.00,
    clawback_window_days int not null default 365,
    is_active boolean not null default true,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

comment on table public.commission_rules is 'Distributor commission rules per AMC; advisor_id is nullable for system defaults.';
comment on column public.commission_rules.upfront_pct is 'Upfront commission percentage on fresh purchase transactions.';
comment on column public.commission_rules.trail_pct_annual is 'Annualized trail commission percentage accrued on holdings.';
comment on column public.commission_rules.clawback_window_days is 'Redemption window in days subject to commission clawback.';

-- Unique constraint ensuring one active rule per advisor and AMC code
create unique index if not exists uq_commission_rules_advisor_amc
    on public.commission_rules (coalesce(advisor_id, '00000000-0000-0000-0000-000000000000'::uuid), amc_code);

-- 2. TABLE: agent_runs
-- Audit history and summary statistics for autonomous agent executions.
create table if not exists public.agent_runs (
    id uuid primary key default gen_random_uuid(),
    advisor_id uuid not null references public.advisors(id) on delete cascade,
    agent_name text not null,
    status text not null check (status in ('running', 'completed', 'failed', 'partial')),
    input_summary jsonb,
    result_summary jsonb,
    started_at timestamptz not null default now(),
    finished_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

comment on table public.agent_runs is 'Autonomous agent execution logs, audit summaries, and diagnostic metadata.';

create index if not exists idx_agent_runs_advisor_id on public.agent_runs(advisor_id);
create index if not exists idx_agent_runs_status on public.agent_runs(status);

-- 3. REVIEW QUEUE EXTENSIONS
-- Support human-in-the-loop review item persistence for auditor transactions
alter table public.review_queue add column if not exists advisor_id uuid references public.advisors(id) on delete cascade;
alter table public.review_queue add column if not exists payload jsonb;
alter table public.review_queue add column if not exists suggested_client_id uuid references public.client_profiles(client_id) on delete set null;
alter table public.review_queue alter column source_id drop not null;

create index if not exists idx_review_queue_advisor_id on public.review_queue(advisor_id);

-- 4. UPDATED_AT TRIGGERS
drop trigger if exists trg_commission_rules_updated_at on public.commission_rules;
create trigger trg_commission_rules_updated_at
    before update on public.commission_rules
    for each row execute function public.set_updated_at();

drop trigger if exists trg_agent_runs_updated_at on public.agent_runs;
create trigger trg_agent_runs_updated_at
    before update on public.agent_runs
    for each row execute function public.set_updated_at();

-- 5. ROW LEVEL SECURITY (RLS)
alter table public.commission_rules enable row level security;
alter table public.agent_runs enable row level security;

-- Policies for commission_rules:
-- Advisors can view their own custom rules plus global default rules (advisor_id is null)
drop policy if exists "Advisors can view their own and default commission rules" on public.commission_rules;
create policy "Advisors can view their own and default commission rules"
    on public.commission_rules
    for select
    to authenticated
    using (advisor_id = auth.uid() or advisor_id is null);

drop policy if exists "Advisors can insert their own commission rules" on public.commission_rules;
create policy "Advisors can insert their own commission rules"
    on public.commission_rules
    for insert
    to authenticated
    with check (advisor_id = auth.uid());

drop policy if exists "Advisors can update their own commission rules" on public.commission_rules;
create policy "Advisors can update their own commission rules"
    on public.commission_rules
    for update
    to authenticated
    using (advisor_id = auth.uid())
    with check (advisor_id = auth.uid());

drop policy if exists "Advisors can delete their own commission rules" on public.commission_rules;
create policy "Advisors can delete their own commission rules"
    on public.commission_rules
    for delete
    to authenticated
    using (advisor_id = auth.uid());

-- Policies for agent_runs:
-- Advisors can view, insert, and update their own runs
drop policy if exists "Advisors can view their own agent runs" on public.agent_runs;
create policy "Advisors can view their own agent runs"
    on public.agent_runs
    for select
    to authenticated
    using (advisor_id = auth.uid());

drop policy if exists "Advisors can insert their own agent runs" on public.agent_runs;
create policy "Advisors can insert their own agent runs"
    on public.agent_runs
    for insert
    to authenticated
    with check (advisor_id = auth.uid());

drop policy if exists "Advisors can update their own agent runs" on public.agent_runs;
create policy "Advisors can update their own agent runs"
    on public.agent_runs
    for update
    to authenticated
    using (advisor_id = auth.uid())
    with check (advisor_id = auth.uid());

-- Policies for review_queue (advisor access):
drop policy if exists "Advisors can view their own review queue" on public.review_queue;
create policy "Advisors can view their own review queue"
    on public.review_queue
    for select
    to authenticated
    using (advisor_id = auth.uid());

drop policy if exists "Advisors can update their own review queue" on public.review_queue;
create policy "Advisors can update their own review queue"
    on public.review_queue
    for update
    to authenticated
    using (advisor_id = auth.uid())
    with check (advisor_id = auth.uid());

-- 6. PERMISSIONS & GRANTS
-- Grant all permissions on both tables to service_role (trusted backend)
grant usage on schema public to service_role;
grant all privileges on public.commission_rules to service_role;
grant all privileges on public.agent_runs to service_role;
grant all privileges on public.review_queue to service_role;

-- Grant scoped table permissions to authenticated role (enforced via RLS)
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.commission_rules to authenticated;
grant select, insert, update, delete on public.agent_runs to authenticated;
grant select, update on public.review_queue to authenticated;

-- Strictly revoke all permissions from anonymous role
revoke all on public.commission_rules from anon;
revoke all on public.agent_runs from anon;

-- 7. SEED DEFAULT COMMISSION RULES FOR AMC CODES USED IN DEMO SEED
insert into public.commission_rules (
    advisor_id, amc_code, upfront_pct, trail_pct_annual, clawback_window_days, is_active
)
values
    (null, 'HDFC_MF', 0.50, 0.75, 365, true),
    (null, 'ICICI_PRU_MF', 0.50, 0.80, 365, true),
    (null, 'SBI_MF', 0.40, 0.70, 365, true),
    (null, 'DSP_MF', 0.60, 0.85, 365, true),
    (null, 'UTI_MF', 0.35, 0.65, 365, true),
    (null, 'MIRAE_ASSET', 0.50, 0.80, 365, true),
    (null, 'KOTAK_MF', 0.45, 0.75, 365, true),
    (null, 'AXIS_MF', 0.55, 0.80, 365, true)
on conflict (coalesce(advisor_id, '00000000-0000-0000-0000-000000000000'::uuid), amc_code) do update
set upfront_pct = excluded.upfront_pct,
    trail_pct_annual = excluded.trail_pct_annual,
    clawback_window_days = excluded.clawback_window_days,
    is_active = excluded.is_active,
    updated_at = now();
