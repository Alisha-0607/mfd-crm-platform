-- ============================================================================
--   ____  _   _ _   _    ___  _   _ _  __   __  ___ _   _
--  |  _ \| | | | \ | |  / _ \| \ | | | \ \ / / |_ _| \ | |
--  | |_) | | | |  \| | | | | |  \| | |  \ V /   | ||  \| |
--  |  _ <| |_| | |\  | | |_| | |\  | |___| |    | || |\  |
--  |_| \_\\___/|_| \_|  \___/|_| \_|_____|_|   |___|_| \_|
--
--              RUN ONLY IN THE TEST PROJECT FIRST
-- ============================================================================
-- File: backend/db/22_clean_start.sql
-- Purpose:
--   Deletes ALL demo business data in foreign-key dependency order so the
--   database can be reset to a clean state while preserving platform setup:
--     KEPT: advisors, firms, commission_rules, api_keys, auth.users
--     DELETED:
--       Portal tables (if they exist): service_requests, documents
--       Business tables: chat_messages, whatsapp_messages,
--         crm_interaction_vectors, opportunities, pending_actions, orders,
--         review_queue, commission_records, transactions,
--         mutual_fund_holdings, external_holdings, client_profiles
--
-- WARNING:
--   This operation is irreversible once committed. Take a Supabase database
--   backup before running. See 22_clean_start_rollback_note.md.
-- ============================================================================

BEGIN;

-- 1. Print row counts BEFORE deletion
DO $$
DECLARE
    t TEXT;
    cnt BIGINT;
    target_tables TEXT[] := ARRAY[
        'service_requests',
        'documents',
        'chat_messages',
        'whatsapp_messages',
        'crm_interaction_vectors',
        'opportunities',
        'pending_actions',
        'orders',
        'review_queue',
        'commission_records',
        'transactions',
        'mutual_fund_holdings',
        'external_holdings',
        'client_profiles'
    ];
    preserved_tables TEXT[] := ARRAY[
        'advisors',
        'firms',
        'commission_rules',
        'api_keys'
    ];
BEGIN
    RAISE NOTICE '=== ROW COUNTS BEFORE CLEAN START ===';
    FOREACH t IN ARRAY target_tables LOOP
        IF to_regclass('public.' || t) IS NOT NULL THEN
            EXECUTE format('SELECT count(*) FROM public.%I', t) INTO cnt;
            RAISE NOTICE '  [DELETE TARGET] %: %', t, cnt;
        ELSE
            RAISE NOTICE '  [DELETE TARGET] %: (table does not exist, skipping)', t;
        END IF;
    END LOOP;

    FOREACH t IN ARRAY preserved_tables LOOP
        IF to_regclass('public.' || t) IS NOT NULL THEN
            EXECUTE format('SELECT count(*) FROM public.%I', t) INTO cnt;
            RAISE NOTICE '  [PRESERVED]     %: %', t, cnt;
        END IF;
    END LOOP;

    IF to_regclass('auth.users') IS NOT NULL THEN
        EXECUTE 'SELECT count(*) FROM auth.users' INTO cnt;
        RAISE NOTICE '  [PRESERVED]     auth.users: %', cnt;
    END IF;
END $$;

-- 2. Delete demo business data in dependency order (children first, parents last)
DO $$
DECLARE
    t TEXT;
    deleted_cnt BIGINT;
    delete_order TEXT[] := ARRAY[
        -- Portal tables (if they exist)
        'service_requests',
        'documents',
        -- Core business tables in dependency order
        'chat_messages',
        'whatsapp_messages',
        'crm_interaction_vectors',
        'opportunities',
        'pending_actions',
        'orders',
        'review_queue',
        'commission_records',
        'transactions',
        'mutual_fund_holdings',
        'external_holdings',
        'client_profiles'
    ];
BEGIN
    RAISE NOTICE '=== DELETING DEMO BUSINESS DATA ===';
    FOREACH t IN ARRAY delete_order LOOP
        IF to_regclass('public.' || t) IS NOT NULL THEN
            EXECUTE format('DELETE FROM public.%I', t);
            GET DIAGNOSTICS deleted_cnt = ROW_COUNT;
            RAISE NOTICE '  Deleted % rows from %', deleted_cnt, t;
        END IF;
    END LOOP;
END $$;

-- 3. Print row counts AFTER deletion
DO $$
DECLARE
    t TEXT;
    cnt BIGINT;
    target_tables TEXT[] := ARRAY[
        'service_requests',
        'documents',
        'chat_messages',
        'whatsapp_messages',
        'crm_interaction_vectors',
        'opportunities',
        'pending_actions',
        'orders',
        'review_queue',
        'commission_records',
        'transactions',
        'mutual_fund_holdings',
        'external_holdings',
        'client_profiles'
    ];
    preserved_tables TEXT[] := ARRAY[
        'advisors',
        'firms',
        'commission_rules',
        'api_keys'
    ];
BEGIN
    RAISE NOTICE '=== ROW COUNTS AFTER CLEAN START ===';
    FOREACH t IN ARRAY target_tables LOOP
        IF to_regclass('public.' || t) IS NOT NULL THEN
            EXECUTE format('SELECT count(*) FROM public.%I', t) INTO cnt;
            RAISE NOTICE '  [DELETE TARGET] %: %', t, cnt;
        ELSE
            RAISE NOTICE '  [DELETE TARGET] %: (table does not exist, skipped)', t;
        END IF;
    END LOOP;

    FOREACH t IN ARRAY preserved_tables LOOP
        IF to_regclass('public.' || t) IS NOT NULL THEN
            EXECUTE format('SELECT count(*) FROM public.%I', t) INTO cnt;
            RAISE NOTICE '  [PRESERVED]     %: %', t, cnt;
        END IF;
    END LOOP;

    IF to_regclass('auth.users') IS NOT NULL THEN
        EXECUTE 'SELECT count(*) FROM auth.users' INTO cnt;
        RAISE NOTICE '  [PRESERVED]     auth.users: %', cnt;
    END IF;
END $$;

COMMIT;
