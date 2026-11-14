# Mutual Fund Distributor (MFD) CRM - Database Layer

This directory contains the PostgreSQL database scripts for the AI-Native MFD & Wealth CRM running on Supabase PostgreSQL with `pgvector` and Row-Level Security (RLS).

---

## Execution Order

Run the SQL scripts in the following order inside the **Supabase Studio SQL Editor** (`Dashboard -> SQL Editor -> New query`):

| Order | File | Description |
|---|---|---|
| **1** | [01_schema.sql](file:///c:/Users/alish/Downloads/mfd-crm-platform/backend/db/01_schema.sql) | Enables `vector` extension, creates all 8 core tables with UUID PKs & timestamptz audit timestamps, creates HNSW and foreign key indexes, sets updated_at triggers, and defines the `match_interactions()` vector search function. |
| **2** | [02_security.sql](file:///c:/Users/alish/Downloads/mfd-crm-platform/backend/db/02_security.sql) | Enables Row-Level Security (RLS) on **all 8 tables**, defines advisor & branch-head isolation policies, locks down `api_keys` and `review_queue` to backend only, and configures explicit privileges for `service_role` and `authenticated` while revoking all access from `anon`. |
| **3** | [03_seed_demo.sql](file:///c:/Users/alish/Downloads/mfd-crm-platform/backend/db/03_seed_demo.sql) | Seeds realistic fake demo data: 1 demo advisor, 5 fake clients (with sha256 PAN hashes and fake 90000 0000X mobile numbers), 8 holdings across popular Indian mutual funds, 10 transactions with RTA audit JSON, and 6 CRM interactions across WhatsApp, VoiceCall, and Email. |

> [!IMPORTANT]
> **Before running `03_seed_demo.sql`**:
> If you have signed up an advisor in Supabase Auth (`Authentication -> Users`), copy your user's **User UID** and replace the placeholder variable at the top of `03_seed_demo.sql`:
> ```sql
> v_advisor_id uuid := '00000000-0000-0000-0000-000000000001'::uuid;
> ```
> If you are just testing the schema without creating an auth user first, you can run `03_seed_demo.sql` as-is.

---

## Verifying the Setup

Run these verification queries in the Supabase SQL Editor to confirm that everything is installed and functioning properly:

### 1. Verify Extension & Tables Created
```sql
-- Check that pgvector is installed
select name, default_version, installed_version, comment
from pg_available_extensions
where name = 'vector';

-- List all created CRM tables
select table_name
from information_schema.tables
where table_schema = 'public'
  and table_name in (
    'advisors',
    'client_profiles',
    'mutual_fund_holdings',
    'transactions',
    'commission_records',
    'review_queue',
    'crm_interaction_vectors',
    'api_keys'
  )
order by table_name;
```

### 2. Verify Row-Level Security (RLS) is Active on ALL Tables
```sql
select
    tablename,
    rowsecurity as rls_enabled
from pg_tables
where schemaname = 'public'
  and tablename in (
    'advisors',
    'client_profiles',
    'mutual_fund_holdings',
    'transactions',
    'commission_records',
    'review_queue',
    'crm_interaction_vectors',
    'api_keys'
  );
-- All 8 tables must show rls_enabled = true.
```

### 3. Verify Seed Data Counts
```sql
select 'advisors' as table_name, count(*) as count from public.advisors
union all
select 'client_profiles', count(*) from public.client_profiles
union all
select 'mutual_fund_holdings', count(*) from public.mutual_fund_holdings
union all
select 'transactions', count(*) from public.transactions
union all
select 'crm_interaction_vectors', count(*) from public.crm_interaction_vectors
union all
select 'commission_records', count(*) from public.commission_records
union all
select 'review_queue', count(*) from public.review_queue;
```
Expected output:
- `advisors`: 1
- `client_profiles`: 5
- `mutual_fund_holdings`: 8
- `transactions`: 10
- `crm_interaction_vectors`: 6
- `commission_records`: 1
- `review_queue`: 1

### 4. Verify PAN Hash Masking
```sql
select full_name, mobile_number, pan_hash, length(pan_hash) as hash_len
from public.client_profiles;
-- pan_hash must be a 64-character hex sha256 digest, NEVER raw PAN.
```

### 5. Test Vector Similarity Search Function
```sql
-- Test vector search function with a zero vector (1536 dims)
select *
from public.match_interactions(
    query_embedding := array_fill(0.0::float4, array[1536])::vector,
    match_count := 5,
    p_advisor_id := '00000000-0000-0000-0000-000000000001'::uuid
);
-- Returns 0 rows gracefully when embeddings are null in demo seed, confirming function signature and compilation.
```

---

## Schema Architecture Notes

1. **Hierarchy & Multi-Tenancy**:
   - `advisors.parent_advisor_id` enables branch heads and administrative hierarchies.
   - `get_accessible_advisor_ids()` is defined as `SECURITY DEFINER` to prevent infinite recursion during RLS evaluation.
   - Branch heads have read access to client profiles, holdings, and transactions belonging to all reporting advisors under their branch.

2. **Security & Privacy**:
   - PAN is strictly hashed as SHA-256 (`varchar(64)`); plain PAN numbers are never stored in the database.
   - `anon` role is explicitly stripped of all permissions.
   - `api_keys` and `review_queue` have RLS enabled with zero user policies; they can only be queried or mutated by backend processes via the Supabase `service_role` key.

3. **Performance**:
   - `crm_interaction_vectors.embedding_vector` uses an **HNSW** index with `vector_cosine_ops` for sub-millisecond approximate nearest neighbor searches across communication logs.
   - Foreign keys and frequent lookup fields (`client_profiles.mobile_number`, `review_queue.status`, etc.) are individually indexed.


---

## Reset Demo Data

Use this script after running the AI auditor against sample data to wipe all auditor-inserted rows and restore a clean slate. This lets you re-run `03_seed_demo.sql` and start a fresh demo cycle without having to recreate the whole database.

> [!CAUTION]
> **This script permanently deletes rows from `commission_records`, `review_queue`, `agent_runs`, `transactions`, and `mutual_fund_holdings`.** It is intended for the demo environment only. Never run it against a production database.

### Script

| File | Description |
|---|---|
| `99_reset_demo.sql` | Idempotent script that deletes all auditor-inserted data for the demo advisor in FK-safe order, then prints a confirmation notice. |

### Steps

1. Open `99_reset_demo.sql` and verify that `v_advisor_id` at the top of the `DO $$` block matches your demo advisor's UID (default: `31a9167e-7cb1-4293-b7a8-8cc638b25c66`).
2. Run `99_reset_demo.sql` in the **Supabase SQL Editor** (`Dashboard → SQL Editor → New query`).
3. Re-run `03_seed_demo.sql` to restore the full baseline demo dataset.

### What is preserved

The following tables are **not touched** by this script — they form the seed baseline and must remain intact so the advisor account stays functional:

- `advisors` — the demo advisor row
- `client_profiles` — all 5 demo clients
- `crm_interaction_vectors` — WhatsApp, voice call, and email interaction logs

Only the rows inserted by the auditor pipeline (`transactions`, `mutual_fund_holdings`, `commission_records`, `review_queue`, `agent_runs`) are removed.

### Idempotency

The script is safe to run multiple times. Each `DELETE` statement uses a `WHERE` clause scoped to the demo advisor's clients; running it against an already-cleared database simply deletes zero rows and completes without error.
