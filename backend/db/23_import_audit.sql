-- ============================================================================
-- 23_import_audit.sql: Import Batch Audit Trail & Idempotency
-- Platform: Supabase PostgreSQL
-- ============================================================================

-- 1. Table: import_batches
-- Tracks every RTA file import attempt, its SHA-256 file hash for idempotency,
-- and row-level outcome counts.
create table if not exists public.import_batches (
    id uuid primary key default gen_random_uuid(),
    firm_id uuid references public.firms(id) on delete set null,
    advisor_id uuid not null references public.advisors(id) on delete cascade,
    file_name text not null,
    file_hash varchar(64) not null,
    status text not null default 'processing'
        check (status in ('processing', 'completed', 'partial', 'failed', 'duplicate')),
    rows_total integer not null default 0,
    rows_ok integer not null default 0,
    rows_review integer not null default 0,
    rows_duplicate integer not null default 0,
    created_at timestamptz not null default now()
);

comment on table public.import_batches is 'Audit log of RTA file imports with SHA-256 file_hash for duplicate file refusal.';

-- Prevent importing the same file hash twice for the same advisor (excluding failed runs)
create unique index if not exists uq_import_batches_advisor_file_hash
    on public.import_batches(advisor_id, file_hash)
    where status <> 'failed';

create index if not exists idx_import_batches_advisor_created
    on public.import_batches(advisor_id, created_at desc);

create index if not exists idx_import_batches_firm_id
    on public.import_batches(firm_id)
    where firm_id is not null;

-- 2. Link transactions to import_batches
alter table public.transactions
    add column if not exists batch_id uuid references public.import_batches(id) on delete set null;

create index if not exists idx_transactions_batch_id
    on public.transactions(batch_id)
    where batch_id is not null;

-- 3. Row-Level Security (RLS)
alter table public.import_batches enable row level security;

drop policy if exists "import_batches_advisor_select" on public.import_batches;
create policy "import_batches_advisor_select"
    on public.import_batches
    for select
    using (advisor_id = auth.uid());

drop policy if exists "import_batches_advisor_insert" on public.import_batches;
create policy "import_batches_advisor_insert"
    on public.import_batches
    for insert
    with check (advisor_id = auth.uid());

drop policy if exists "import_batches_advisor_update" on public.import_batches;
create policy "import_batches_advisor_update"
    on public.import_batches
    for update
    using (advisor_id = auth.uid());
