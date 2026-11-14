-- ============================================================================
-- 01_schema.sql: Core Database Schema for Mutual Fund Distributor (MFD) CRM
-- Platform: Supabase PostgreSQL
-- ============================================================================

-- 1. EXTENSIONS
-- The pgvector extension provides vector storage and similarity search operators (<=>, <#>, <->)
create extension if not exists vector;

-- 2. REUSABLE TRIGGER FUNCTIONS
-- Automatically update updated_at timestamps on record modifications
create or replace function public.set_updated_at()
returns trigger as $$
begin
    new.updated_at = now();
    return new;
end;
$$ language plpgsql;

-- 3. TABLES DEFINITION

-- ----------------------------------------------------------------------------
-- Table: advisors
-- Matches Supabase auth user id (auth.uid()). Supports branch hierarchy via parent_advisor_id.
-- ----------------------------------------------------------------------------
create table if not exists public.advisors (
    id uuid primary key default gen_random_uuid(),
    full_name text not null,
    email text not null unique,
    role text not null check (role in ('solo', 'rm', 'branch_head', 'admin')),
    parent_advisor_id uuid references public.advisors(id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

comment on table public.advisors is 'MFD advisors and relationship managers; primary key id matches Supabase auth.users.id.';
comment on column public.advisors.parent_advisor_id is 'Self-referencing foreign key to represent reporting/branch hierarchy.';

-- ----------------------------------------------------------------------------
-- Table: client_profiles
-- Investors managed by advisors. Sensitive PAN is strictly stored as sha256 hash.
-- ----------------------------------------------------------------------------
create table if not exists public.client_profiles (
    client_id uuid primary key default gen_random_uuid(),
    advisor_id uuid not null references public.advisors(id) on delete cascade,
    pan_hash varchar(64) not null unique,
    full_name text not null,
    email text,
    mobile_number text,
    risk_profile text not null default 'Unassigned' check (risk_profile in ('Aggressive', 'Moderate', 'Conservative', 'Unassigned')),
    kyc_status text not null default 'Pending',
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

comment on table public.client_profiles is 'Mutual fund investor profiles. PAN is never stored raw; only 64-char hex sha256 hash.';

-- ----------------------------------------------------------------------------
-- Table: mutual_fund_holdings
-- Current snapshot of client holdings by folio and ISIN.
-- ----------------------------------------------------------------------------
create table if not exists public.mutual_fund_holdings (
    holding_id uuid primary key default gen_random_uuid(),
    client_id uuid not null references public.client_profiles(client_id) on delete cascade,
    folio_number text not null,
    isin varchar(12) not null,
    amc_code text not null,
    scheme_name text not null,
    total_units numeric(16,4) not null default 0,
    current_nav numeric(12,4) not null default 0,
    valuation_timestamp timestamptz not null default now(),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint uq_holdings_client_folio_isin unique (client_id, folio_number, isin)
);

comment on table public.mutual_fund_holdings is 'Consolidated holding positions per client, folio, and scheme ISIN.';

-- ----------------------------------------------------------------------------
-- Table: transactions
-- Transaction ledger ingested from RTA feeds (CAMS / KFintech / Karvy / MF Central).
-- ----------------------------------------------------------------------------
create table if not exists public.transactions (
    txn_id uuid primary key default gen_random_uuid(),
    client_id uuid not null references public.client_profiles(client_id) on delete cascade,
    folio_number text not null,
    isin varchar(12) not null,
    txn_type text not null,
    units numeric(16,4) not null default 0,
    amount numeric(14,2) not null default 0,
    nav numeric(12,4) not null default 0,
    txn_date timestamptz not null default now(),
    source_file text,
    raw_record jsonb,
    match_confidence numeric(5,2),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

comment on table public.transactions is 'RTA mutual fund buy/sell/SIP/switch transactions with audit metadata.';

-- ----------------------------------------------------------------------------
-- Table: commission_records
-- Upfront, trail, and clawback commissions earned by advisors.
-- ----------------------------------------------------------------------------
create table if not exists public.commission_records (
    id uuid primary key default gen_random_uuid(),
    advisor_id uuid not null references public.advisors(id) on delete cascade,
    txn_id uuid references public.transactions(txn_id) on delete set null,
    commission_type text not null check (commission_type in ('upfront', 'trail', 'clawback')),
    amount numeric(12,2) not null default 0,
    period text not null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

comment on table public.commission_records is 'Advisor revenue ledger tracking trail, upfront, and clawback commissions.';

-- ----------------------------------------------------------------------------
-- Table: review_queue
-- Queue for transactions or records where automated agent confidence is < 92%.
-- ----------------------------------------------------------------------------
create table if not exists public.review_queue (
    id uuid primary key default gen_random_uuid(),
    source_table text not null,
    source_id uuid not null,
    reason text not null,
    confidence numeric(5,2) not null,
    status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'resolved')),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

comment on table public.review_queue is 'Human-in-the-loop review queue for records with parser confidence under 92%.';

-- ----------------------------------------------------------------------------
-- Table: crm_interaction_vectors
-- Multi-channel client communication logged with vector embeddings for semantic search.
-- ----------------------------------------------------------------------------
create table if not exists public.crm_interaction_vectors (
    interaction_id uuid primary key default gen_random_uuid(),
    client_id uuid not null references public.client_profiles(client_id) on delete cascade,
    channel_source text not null check (channel_source in ('WhatsApp', 'VoiceCall', 'Email')),
    raw_content_text text not null,
    summary_json jsonb,
    interaction_sentiment text,
    embedding_vector vector(1536),
    logged_timestamp timestamptz not null default now(),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

comment on table public.crm_interaction_vectors is 'Omnichannel customer interactions with 1536-dimensional semantic embeddings.';

-- ----------------------------------------------------------------------------
-- Table: api_keys
-- Secure hashed API keys for external service integrations (e.g. WhatsApp webhooks).
-- ----------------------------------------------------------------------------
create table if not exists public.api_keys (
    id uuid primary key default gen_random_uuid(),
    name text not null,
    key_hash varchar(64) not null unique,
    advisor_id uuid not null references public.advisors(id) on delete cascade,
    is_active boolean not null default true,
    created_at timestamptz not null default now(),
    last_used_at timestamptz,
    updated_at timestamptz not null default now()
);

comment on table public.api_keys is 'API keys authenticated via sha256 hex digest for internal and agent integrations.';

-- 4. INDEXES

-- Vector Cosine Similarity index using HNSW for fast nearest-neighbor retrieval
create index if not exists idx_crm_interactions_embedding
    on public.crm_interaction_vectors using hnsw (embedding_vector vector_cosine_ops);

-- Foreign Key & Lookup Indexes
create index if not exists idx_advisors_parent_advisor_id on public.advisors(parent_advisor_id);
create index if not exists idx_client_profiles_advisor_id on public.client_profiles(advisor_id);
create index if not exists idx_client_profiles_mobile_number on public.client_profiles(mobile_number);
create index if not exists idx_holdings_client_id on public.mutual_fund_holdings(client_id);
create index if not exists idx_transactions_client_id on public.transactions(client_id);
create index if not exists idx_commission_records_advisor_id on public.commission_records(advisor_id);
create index if not exists idx_commission_records_txn_id on public.commission_records(txn_id);
create index if not exists idx_review_queue_status on public.review_queue(status);
create index if not exists idx_review_queue_source on public.review_queue(source_table, source_id);
create index if not exists idx_crm_interactions_client_id on public.crm_interaction_vectors(client_id);
create index if not exists idx_api_keys_advisor_id on public.api_keys(advisor_id);

-- 5. UPDATED_AT TRIGGERS
drop trigger if exists trg_advisors_updated_at on public.advisors;
create trigger trg_advisors_updated_at
    before update on public.advisors
    for each row execute function public.set_updated_at();

drop trigger if exists trg_client_profiles_updated_at on public.client_profiles;
create trigger trg_client_profiles_updated_at
    before update on public.client_profiles
    for each row execute function public.set_updated_at();

drop trigger if exists trg_holdings_updated_at on public.mutual_fund_holdings;
create trigger trg_holdings_updated_at
    before update on public.mutual_fund_holdings
    for each row execute function public.set_updated_at();

drop trigger if exists trg_transactions_updated_at on public.transactions;
create trigger trg_transactions_updated_at
    before update on public.transactions
    for each row execute function public.set_updated_at();

drop trigger if exists trg_commission_records_updated_at on public.commission_records;
create trigger trg_commission_records_updated_at
    before update on public.commission_records
    for each row execute function public.set_updated_at();

drop trigger if exists trg_review_queue_updated_at on public.review_queue;
create trigger trg_review_queue_updated_at
    before update on public.review_queue
    for each row execute function public.set_updated_at();

drop trigger if exists trg_crm_interactions_updated_at on public.crm_interaction_vectors;
create trigger trg_crm_interactions_updated_at
    before update on public.crm_interaction_vectors
    for each row execute function public.set_updated_at();

drop trigger if exists trg_api_keys_updated_at on public.api_keys;
create trigger trg_api_keys_updated_at
    before update on public.api_keys
    for each row execute function public.set_updated_at();

-- 6. SEMANTIC SEARCH FUNCTION
-- Returns closest client interactions for a given advisor using cosine distance.
-- Distance operator <=> is cosine distance; similarity is 1 - distance.
create or replace function public.match_interactions(
    query_embedding vector(1536),
    match_count int,
    p_advisor_id uuid
)
returns table (
    interaction_id uuid,
    client_id uuid,
    channel_source text,
    raw_content_text text,
    summary_json jsonb,
    interaction_sentiment text,
    logged_timestamp timestamptz,
    similarity float8
)
language sql
stable
security invoker
as $$
    select
        civ.interaction_id,
        civ.client_id,
        civ.channel_source,
        civ.raw_content_text,
        civ.summary_json,
        civ.interaction_sentiment,
        civ.logged_timestamp,
        (1 - (civ.embedding_vector <=> query_embedding))::float8 as similarity
    from public.crm_interaction_vectors civ
    inner join public.client_profiles cp on cp.client_id = civ.client_id
    where (
        cp.advisor_id = p_advisor_id
        or cp.advisor_id in (
            select a.id from public.advisors a where a.parent_advisor_id = p_advisor_id
        )
    )
      and civ.embedding_vector is not null
    order by civ.embedding_vector <=> query_embedding
    limit match_count;
$$;

comment on function public.match_interactions is 'Finds semantically similar CRM interactions for an advisor (or branch head) using pgvector cosine distance.';
