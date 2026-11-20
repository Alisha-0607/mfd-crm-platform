-- ============================================================================
-- 12_perf.sql: Consolidated performance functions for dashboard and portfolio metrics
-- Platform: Supabase PostgreSQL
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_dashboard_summary(p_advisor_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
AS $$
DECLARE
    v_client_count int;
    v_total_aum numeric;
    v_pending_reviews int;
    v_new_opportunities int;
    v_commission_this_month numeric;
    v_current_month text;
BEGIN
    v_current_month := to_char(now() at time zone 'utc', 'YYYY-MM');

    -- Client count
    SELECT count(*) INTO v_client_count
    FROM public.client_profiles
    WHERE advisor_id = p_advisor_id;

    -- Total AUM
    SELECT coalesce(sum(h.total_units * h.current_nav), 0) INTO v_total_aum
    FROM public.mutual_fund_holdings h
    JOIN public.client_profiles c ON h.client_id = c.client_id
    WHERE c.advisor_id = p_advisor_id;

    -- Pending reviews
    SELECT count(*) INTO v_pending_reviews
    FROM public.review_queue
    WHERE advisor_id = p_advisor_id AND status = 'pending';

    -- New opportunities
    SELECT count(*) INTO v_new_opportunities
    FROM public.opportunities
    WHERE advisor_id = p_advisor_id AND status = 'new';

    -- Commission this month
    SELECT coalesce(sum(
        CASE WHEN commission_type = 'clawback' THEN -amount ELSE amount END
    ), 0) INTO v_commission_this_month
    FROM public.commission_records
    WHERE advisor_id = p_advisor_id
      AND (period = v_current_month OR substring(created_at::text from 1 for 7) = v_current_month);

    IF v_commission_this_month < 0 THEN
        v_commission_this_month := 0;
    END IF;

    RETURN jsonb_build_object(
        'client_count', v_client_count,
        'total_aum', round(v_total_aum, 2),
        'pending_reviews', v_pending_reviews,
        'new_opportunities', v_new_opportunities,
        'commission_this_month', round(v_commission_this_month, 2)
    );
END;
$$;
