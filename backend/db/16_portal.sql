-- ============================================================================
-- 16_portal.sql: Tables and RLS policies for the Client Self-Service Portal
-- Platform: Supabase PostgreSQL
-- ============================================================================
-- RUN ORDER: after 01_schema.sql (client_profiles, advisors already exist).
-- DO NOT RUN this file automatically; apply manually or via migration tool.
-- ============================================================================


-- ----------------------------------------------------------------------------
-- Table: service_requests
-- Client-initiated service requests (statement, KYC update, query, etc.)
-- ----------------------------------------------------------------------------
create table if not exists public.service_requests (
    id              uuid primary key default gen_random_uuid(),
    client_id       uuid not null references public.client_profiles(client_id) on delete cascade,
    advisor_id      uuid references public.advisors(id) on delete set null,
    request_type    text not null check (char_length(request_type) between 1 and 100),
    description     text not null check (char_length(description) between 1 and 2000),
    priority        text not null default 'medium'
                        check (priority in ('low', 'medium', 'high')),
    status          text not null default 'open'
                        check (status in ('open', 'in_progress', 'resolved', 'closed')),
    resolved_at     timestamptz,
    created_at      timestamptz not null default now(),
    updated_at      timestamptz not null default now()
);

comment on table public.service_requests is
    'Client-raised service requests routed to the managing advisor.';

create index if not exists idx_service_requests_client_id
    on public.service_requests(client_id);

create index if not exists idx_service_requests_advisor_id
    on public.service_requests(advisor_id);

create index if not exists idx_service_requests_status
    on public.service_requests(status);

drop trigger if exists trg_service_requests_updated_at on public.service_requests;
create trigger trg_service_requests_updated_at
    before update on public.service_requests
    for each row execute function public.set_updated_at();


-- ----------------------------------------------------------------------------
-- Table: documents
-- Documents uploaded by advisors or the system and made visible to clients.
-- ----------------------------------------------------------------------------
create table if not exists public.documents (
    id              uuid primary key default gen_random_uuid(),
    client_id       uuid not null references public.client_profiles(client_id) on delete cascade,
    advisor_id      uuid references public.advisors(id) on delete set null,
    document_type   text not null check (char_length(document_type) between 1 and 100),
    -- e.g. 'account_statement', 'capital_gains', 'kyc_certificate', 'tax_form'
    file_name       text not null,
    storage_url     text not null,  -- Supabase Storage object URL or signed URL base
    uploaded_at     timestamptz not null default now(),
    created_at      timestamptz not null default now(),
    updated_at      timestamptz not null default now()
);

comment on table public.documents is
    'Documents made available to clients via the self-service portal.';

create index if not exists idx_documents_client_id
    on public.documents(client_id);

create index if not exists idx_documents_advisor_id
    on public.documents(advisor_id);

create index if not exists idx_documents_uploaded_at
    on public.documents(uploaded_at desc);

drop trigger if exists trg_documents_updated_at on public.documents;
create trigger trg_documents_updated_at
    before update on public.documents
    for each row execute function public.set_updated_at();


-- ============================================================================
-- ROW-LEVEL SECURITY (RLS)
-- ============================================================================
-- Policy design:
--   Clients  → can only see/write rows where client_id = their own profile UUID.
--   Advisors → can see all rows belonging to clients in their accessible scope
--              (own clients, plus subordinate clients for branch_head / admin).
--
-- We model this with two helper functions so the policy expressions stay clean:
--
--   portal_own_client_id()   → uuid of the client_profiles row linked to auth.uid()
--   portal_advisor_client_ids() → set of client_ids managed by the calling advisor
-- ============================================================================


-- ---------------------------------------------------------------------------
-- Helper: resolve the client_id linked to the current Supabase auth user.
--         Returns NULL when the caller is not a client (advisor or anon).
-- ---------------------------------------------------------------------------
create or replace function public.portal_own_client_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
    select client_id
    from   public.client_profiles
    where  auth_user_id = auth.uid()
    limit  1;
$$;

comment on function public.portal_own_client_id is
    'Returns the client_id linked to the currently authenticated Supabase user, '
    'or NULL if the caller is not a registered client.';


-- ---------------------------------------------------------------------------
-- Helper: returns all client_ids belonging to the calling advisor (including
--         subordinates for branch_head / admin roles).
-- ---------------------------------------------------------------------------
create or replace function public.portal_advisor_client_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
    -- Direct clients of this advisor
    select cp.client_id
    from   public.client_profiles cp
    where  cp.advisor_id = auth.uid()

    union

    -- Clients of subordinate advisors (branch_head / admin scope)
    select cp.client_id
    from   public.client_profiles cp
    join   public.advisors sub on sub.id = cp.advisor_id
    join   public.advisors me  on me.id  = auth.uid()
    where  me.role in ('branch_head', 'admin')
      and  sub.firm_id = me.firm_id;
$$;

comment on function public.portal_advisor_client_ids is
    'Returns all client_ids accessible to the calling advisor, '
    'including subordinate clients for branch_head / admin.';


-- ============================================================================
-- RLS on service_requests
-- ============================================================================
alter table public.service_requests enable row level security;

-- Drop existing policies to allow idempotent re-runs
drop policy if exists srq_client_select   on public.service_requests;
drop policy if exists srq_client_insert   on public.service_requests;
drop policy if exists srq_advisor_select  on public.service_requests;
drop policy if exists srq_advisor_update  on public.service_requests;

-- Clients: see only their own rows
create policy srq_client_select
    on public.service_requests
    for select
    using (client_id = public.portal_own_client_id());

-- Clients: insert only for themselves (client_id must match; advisor_id resolved server-side)
create policy srq_client_insert
    on public.service_requests
    for insert
    with check (client_id = public.portal_own_client_id());

-- Advisors: read all requests for clients they manage
create policy srq_advisor_select
    on public.service_requests
    for select
    using (client_id in (select public.portal_advisor_client_ids()));

-- Advisors: update status / resolved_at on requests for their clients
create policy srq_advisor_update
    on public.service_requests
    for update
    using  (client_id in (select public.portal_advisor_client_ids()))
    with check (client_id in (select public.portal_advisor_client_ids()));


-- ============================================================================
-- RLS on documents
-- ============================================================================
alter table public.documents enable row level security;

drop policy if exists doc_client_select   on public.documents;
drop policy if exists doc_advisor_select  on public.documents;
drop policy if exists doc_advisor_insert  on public.documents;
drop policy if exists doc_advisor_update  on public.documents;
drop policy if exists doc_advisor_delete  on public.documents;

-- Clients: see only their own documents
create policy doc_client_select
    on public.documents
    for select
    using (client_id = public.portal_own_client_id());

-- Advisors: read all documents for clients they manage
create policy doc_advisor_select
    on public.documents
    for select
    using (client_id in (select public.portal_advisor_client_ids()));

-- Advisors: upload documents for their clients
create policy doc_advisor_insert
    on public.documents
    for insert
    with check (client_id in (select public.portal_advisor_client_ids()));

-- Advisors: update document metadata
create policy doc_advisor_update
    on public.documents
    for update
    using  (client_id in (select public.portal_advisor_client_ids()))
    with check (client_id in (select public.portal_advisor_client_ids()));

-- Advisors: delete documents for their clients
create policy doc_advisor_delete
    on public.documents
    for delete
    using (client_id in (select public.portal_advisor_client_ids()));


-- ============================================================================
-- NOTE: client_profiles must have the auth_user_id column for
--       portal_own_client_id() to work.  Add it if absent:
-- ============================================================================
--   alter table public.client_profiles
--       add column if not exists auth_user_id uuid references auth.users(id);
--
--   create index if not exists idx_client_profiles_auth_user_id
--       on public.client_profiles(auth_user_id);
-- ============================================================================
-- END 16_portal.sql
-- ============================================================================
