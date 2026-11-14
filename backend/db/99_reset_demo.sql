-- =============================================================================
-- DEMO DATA ONLY — Do not run in production.
-- This script deletes all auditor and transaction data for one demo advisor,
-- respecting foreign key order. After running, re-run 03_seed_demo.sql to
-- restore the demo dataset.
-- =============================================================================

DO $$
DECLARE
    -- UUID of the demo advisor (matches 03_seed_demo.sql).
    -- Verify this matches your demo advisor before running.
    v_advisor_id uuid := '31a9167e-7cb1-4293-b7a8-8cc638b25c66'::uuid;
BEGIN

    -- -------------------------------------------------------------------------
    -- Step 1: Delete commission_records
    -- Must be deleted first because commission_records.txn_id is a FK into
    -- transactions. Deleting transactions first would violate the constraint.
    -- -------------------------------------------------------------------------
    DELETE FROM public.commission_records
    WHERE txn_id IN (
        SELECT txn_id
        FROM public.transactions
        WHERE client_id IN (
            SELECT client_id
            FROM public.client_profiles
            WHERE advisor_id = v_advisor_id
        )
    );

    -- -------------------------------------------------------------------------
    -- Step 2: Delete review_queue rows for this advisor
    -- review_queue rows are keyed by advisor_id and may reference transactions
    -- or be queue-only (no matching txn). Deleting by advisor_id covers both
    -- cases without needing a join to transactions.
    -- -------------------------------------------------------------------------
    DELETE FROM public.review_queue
    WHERE advisor_id = v_advisor_id;

    -- -------------------------------------------------------------------------
    -- Step 3: Delete agent_runs for this advisor
    -- agent_runs records each auditor invocation. No other table FKs into it,
    -- so it can be safely deleted once review_queue is cleared.
    -- -------------------------------------------------------------------------
    DELETE FROM public.agent_runs
    WHERE advisor_id = v_advisor_id;

    -- -------------------------------------------------------------------------
    -- Step 4: Delete transactions
    -- Now that commission_records and review_queue rows that reference these
    -- transactions are gone, it is safe to delete the transactions themselves.
    -- -------------------------------------------------------------------------
    DELETE FROM public.transactions
    WHERE client_id IN (
        SELECT client_id
        FROM public.client_profiles
        WHERE advisor_id = v_advisor_id
    );

    -- -------------------------------------------------------------------------
    -- Step 5: Delete mutual_fund_holdings
    -- Holdings are auditor-inserted rows not referenced by any other table at
    -- this point. Deleted after transactions to maintain logical data order.
    -- client_profiles, advisors, and crm_interaction_vectors are intentionally
    -- NOT deleted — the seed baseline must survive so the advisor can log in
    -- and CRM interactions remain intact.
    -- -------------------------------------------------------------------------
    DELETE FROM public.mutual_fund_holdings
    WHERE client_id IN (
        SELECT client_id
        FROM public.client_profiles
        WHERE advisor_id = v_advisor_id
    );

    RAISE NOTICE 'Demo auditor data cleared for advisor %. Re-run 03_seed_demo.sql to restore.', v_advisor_id;

END $$;
