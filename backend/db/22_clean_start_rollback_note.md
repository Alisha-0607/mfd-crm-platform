# Rollback Note: `22_clean_start.sql`

> **RUN ONLY IN THE TEST PROJECT FIRST.**

## Deletes Cannot Be Undone

Once `backend/db/22_clean_start.sql` commits (`COMMIT;`), all deleted rows are **permanently removed** and **cannot be rolled back** via SQL.

The script wraps all `DELETE` statements inside a `BEGIN; ... COMMIT;` transaction block:
- **Before `COMMIT;`** (e.g., if an error occurs mid-script or if you intentionally replace `COMMIT;` with `ROLLBACK;` for a dry run), PostgreSQL will undo the deletes.
- **After `COMMIT;`**, there is no SQL undo. All data in the following tables is gone:
  - `service_requests` (if present)
  - `documents` (if present)
  - `chat_messages`
  - `whatsapp_messages`
  - `crm_interaction_vectors`
  - `opportunities`
  - `pending_actions`
  - `orders`
  - `review_queue`
  - `commission_records`
  - `transactions`
  - `mutual_fund_holdings`
  - `external_holdings`
  - `client_profiles`

(`advisors`, `firms`, `commission_rules`, `api_keys`, and `auth.users` are preserved.)

## Take a Supabase Backup First

Before running `22_clean_start.sql` on any environment—and **especially** before running against staging or production—take a full backup in Supabase:

1. **Supabase Dashboard Backup / PITR**:
   - Open your Supabase project -> **Database** -> **Backups**.
   - Confirm a recent daily backup exists or trigger a manual backup / note the exact timestamp for Point-in-Time Recovery (PITR) if enabled on your plan.
2. **Logical Dump (`pg_dump`)** (recommended if your plan does not support on-demand manual backups):
   - Export a full schema + data dump using `pg_dump` against your direct Postgres connection string and store it safely before executing the script.
3. **Verify in Test Project First**:
   - Run `22_clean_start.sql` in your **test** Supabase project first, inspect the `BEFORE` and `AFTER` row counts in the output, and verify that `advisors`, `firms`, `commission_rules`, `api_keys`, and `auth.users` remain intact.

## Recovery If Run Accidentally

If `22_clean_start.sql` is committed by mistake:
- Restore the Supabase project from the pre-run **Database Backup / PITR** in the Supabase Dashboard, or restore from your `pg_dump` archive.
- If you only need to re-seed demo data in a non-production environment, re-run the project's demo seed scripts after confirming the schema state.
