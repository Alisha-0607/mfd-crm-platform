-- ============================================================================
-- 07_orchestrator.sql: Orchestrator Agent Supporting Indexes and Grants
-- Platform: Supabase PostgreSQL
-- ============================================================================

-- 1. INDEXES: Fast lookup for agent runs and pending actions
-- Supports efficient advisor-scoped query filtering and sorting
create index if not exists idx_agent_runs_advisor_started_at
    on public.agent_runs (advisor_id, started_at desc);

create index if not exists idx_agent_runs_agent_name
    on public.agent_runs (agent_name);

create index if not exists idx_pending_actions_advisor_id_status
    on public.pending_actions (advisor_id, status);

-- 2. ROW LEVEL SECURITY (RLS) POLICIES
-- Verify RLS on agent_runs and pending_actions for authenticated advisors
alter table public.agent_runs enable row level security;
alter table public.pending_actions enable row level security;

-- 3. PERMISSIONS & ROLE GRANTS
-- Trusted backend service role has full access
grant usage on schema public to service_role;
grant all privileges on public.agent_runs to service_role;
grant all privileges on public.pending_actions to service_role;

-- Authenticated advisors have scoped DML access (enforced via existing RLS)
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.agent_runs to authenticated;
grant select, insert, update, delete on public.pending_actions to authenticated;

-- Strictly revoke anonymous access
revoke all on public.agent_runs from anon;
revoke all on public.pending_actions from anon;
