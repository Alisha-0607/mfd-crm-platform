-- ============================================================================
-- 12_perf_indexes.sql: Performance Indexes for common filters and foreign keys
-- Platform: Supabase PostgreSQL
-- ============================================================================

-- Foreign key & tenant isolation filters
CREATE INDEX IF NOT EXISTS idx_client_profiles_advisor_id
    ON public.client_profiles (advisor_id);

CREATE INDEX IF NOT EXISTS idx_holdings_client_id
    ON public.mutual_fund_holdings (client_id);

CREATE INDEX IF NOT EXISTS idx_transactions_client_txn_date
    ON public.transactions (client_id, txn_date desc);

CREATE INDEX IF NOT EXISTS idx_commission_records_advisor_period
    ON public.commission_records (advisor_id, period);

CREATE INDEX IF NOT EXISTS idx_review_queue_advisor_status
    ON public.review_queue (advisor_id, status);

CREATE INDEX IF NOT EXISTS idx_opportunities_advisor_status
    ON public.opportunities (advisor_id, status);

CREATE INDEX IF NOT EXISTS idx_wa_messages_advisor_client_created
    ON public.whatsapp_messages (advisor_id, client_id, created_at desc);

CREATE INDEX IF NOT EXISTS idx_agent_runs_advisor_started_at
    ON public.agent_runs (advisor_id, started_at desc);

CREATE INDEX IF NOT EXISTS idx_crm_interactions_client_logged
    ON public.crm_interaction_vectors (client_id, logged_timestamp desc);

CREATE INDEX IF NOT EXISTS idx_api_keys_hash_active
    ON public.api_keys (key_hash, is_active);
