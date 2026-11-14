-- ============================================================================
-- 03_seed_demo.sql: Demo Seed Data for Mutual Fund Distributor (MFD) CRM
-- Platform: Supabase PostgreSQL
-- ============================================================================
--
-- INSTRUCTIONS:
-- 1. Create a user in Supabase (Authentication -> Users) and copy their UID.
-- 2. Replace the value of 'v_advisor_id' below with that UID (already done if
--    you are reading your own copy).
-- 3. Run this entire script in the Supabase SQL Editor. It is idempotent
--    (safe to re-run).
-- 4. This script also creates the advisor row, so no separate advisor insert
--    is needed.
--
-- NOTE: All UUID literals below use valid hex characters only (0-9, a-f).
-- All client data is FAKE.
-- ============================================================================

do $$
declare
    -- =========================================================================
    -- >>> YOUR SUPABASE AUTH USER ID <<<
    -- =========================================================================
    v_advisor_id uuid := '31a9167e-7cb1-4293-b7a8-8cc638b25c66'::uuid;

    -- Fixed deterministic UUIDs for fake clients
    v_c1 uuid := 'c1000000-0000-0000-0000-000000000001'::uuid;
    v_c2 uuid := 'c2000000-0000-0000-0000-000000000002'::uuid;
    v_c3 uuid := 'c3000000-0000-0000-0000-000000000003'::uuid;
    v_c4 uuid := 'c4000000-0000-0000-0000-000000000004'::uuid;
    v_c5 uuid := 'c5000000-0000-0000-0000-000000000005'::uuid;

    -- Fixed deterministic UUIDs for fake holdings (8 total)
    v_h1 uuid := 'a1000000-0000-0000-0000-000000000001'::uuid;
    v_h2 uuid := 'a2000000-0000-0000-0000-000000000002'::uuid;
    v_h3 uuid := 'a3000000-0000-0000-0000-000000000003'::uuid;
    v_h4 uuid := 'a4000000-0000-0000-0000-000000000004'::uuid;
    v_h5 uuid := 'a5000000-0000-0000-0000-000000000005'::uuid;
    v_h6 uuid := 'a6000000-0000-0000-0000-000000000006'::uuid;
    v_h7 uuid := 'a7000000-0000-0000-0000-000000000007'::uuid;
    v_h8 uuid := 'a8000000-0000-0000-0000-000000000008'::uuid;

    -- Fixed deterministic UUIDs for fake transactions (10 total)
    v_t1 uuid := 'b1000000-0000-0000-0000-000000000001'::uuid;
    v_t2 uuid := 'b2000000-0000-0000-0000-000000000002'::uuid;
    v_t3 uuid := 'b3000000-0000-0000-0000-000000000003'::uuid;
    v_t4 uuid := 'b4000000-0000-0000-0000-000000000004'::uuid;
    v_t5 uuid := 'b5000000-0000-0000-0000-000000000005'::uuid;
    v_t6 uuid := 'b6000000-0000-0000-0000-000000000006'::uuid;
    v_t7 uuid := 'b7000000-0000-0000-0000-000000000007'::uuid;
    v_t8 uuid := 'b8000000-0000-0000-0000-000000000008'::uuid;
    v_t9 uuid := 'b9000000-0000-0000-0000-000000000009'::uuid;
    v_t10 uuid := 'b0000000-0000-0000-0000-000000000010'::uuid;

    -- Fixed deterministic UUIDs for fake CRM interactions (6 total)
    v_i1 uuid := 'd1000000-0000-0000-0000-000000000001'::uuid;
    v_i2 uuid := 'd2000000-0000-0000-0000-000000000002'::uuid;
    v_i3 uuid := 'd3000000-0000-0000-0000-000000000003'::uuid;
    v_i4 uuid := 'd4000000-0000-0000-0000-000000000004'::uuid;
    v_i5 uuid := 'd5000000-0000-0000-0000-000000000005'::uuid;
    v_i6 uuid := 'd6000000-0000-0000-0000-000000000006'::uuid;

begin
    -- 1. SEED ADVISOR
    insert into public.advisors (id, full_name, email, role, parent_advisor_id)
    values (
        v_advisor_id,
        'Demo Branch Head Advisor',
        'demo.advisor@example.com',
        'branch_head',
        null
    )
    on conflict (id) do update
    set full_name = excluded.full_name,
        email = excluded.email,
        role = excluded.role;

    -- 2. SEED 5 FAKE CLIENTS
    -- PAN values are sha256 hex digests of fake strings 'DEMO-PAN-001' .. 'DEMO-PAN-005'.
    -- Obvious fake mobile numbers: 90000 00001 .. 90000 00005.
    insert into public.client_profiles (
        client_id, advisor_id, pan_hash, full_name, email, mobile_number, risk_profile, kyc_status
    )
    values
    (
        v_c1,
        v_advisor_id,
        encode(sha256('DEMO-PAN-001'::bytea), 'hex'),
        'Aarav Demo Sharma',
        'aarav.demo@example.com',
        '90000 00001',
        'Aggressive',
        'Verified'
    ),
    (
        v_c2,
        v_advisor_id,
        encode(sha256('DEMO-PAN-002'::bytea), 'hex'),
        'Priya Demo Patel',
        'priya.demo@example.com',
        '90000 00002',
        'Moderate',
        'Verified'
    ),
    (
        v_c3,
        v_advisor_id,
        encode(sha256('DEMO-PAN-003'::bytea), 'hex'),
        'Rohan Demo Iyer',
        'rohan.demo@example.com',
        '90000 00003',
        'Conservative',
        'Pending'
    ),
    (
        v_c4,
        v_advisor_id,
        encode(sha256('DEMO-PAN-004'::bytea), 'hex'),
        'Neha Demo Gupta',
        'neha.demo@example.com',
        '90000 00004',
        'Moderate',
        'Verified'
    ),
    (
        v_c5,
        v_advisor_id,
        encode(sha256('DEMO-PAN-005'::bytea), 'hex'),
        'Vikram Demo Verma',
        'vikram.demo@example.com',
        '90000 00005',
        'Unassigned',
        'Pending'
    )
    on conflict (client_id) do nothing;

    -- 3. SEED 8 MUTUAL FUND HOLDINGS
    -- Plausible Indian mutual fund scheme names and validly-formatted fake ISINs
    insert into public.mutual_fund_holdings (
        holding_id, client_id, folio_number, isin, amc_code, scheme_name, total_units, current_nav, valuation_timestamp
    )
    values
    -- Client 1 Holdings (2)
    (
        v_h1,
        v_c1,
        '101/DEMO/01',
        'INF965501011',
        'HDFC_MF',
        'HDFC Top 100 Fund - Direct Plan - Growth',
        1250.5000,
        945.2300,
        now()
    ),
    (
        v_h2,
        v_c1,
        '101/DEMO/02',
        'INF174K01033',
        'ICICI_PRU_MF',
        'ICICI Prudential Flexicap Fund - Direct Plan - Growth',
        820.7500,
        68.4500,
        now()
    ),
    -- Client 2 Holdings (2)
    (
        v_h3,
        v_c2,
        '202/DEMO/01',
        'INF200K01022',
        'SBI_MF',
        'SBI Bluechip Fund - Direct Plan - Growth',
        3100.2500,
        82.1200,
        now()
    ),
    (
        v_h4,
        v_c2,
        '202/DEMO/02',
        'INF740K01044',
        'DSP_MF',
        'DSP Midcap Fund - Direct Plan - Growth',
        1540.0000,
        124.6700,
        now()
    ),
    -- Client 3 Holdings (1)
    (
        v_h5,
        v_c3,
        '303/DEMO/01',
        'INF789K01077',
        'UTI_MF',
        'UTI Nifty 50 Index Fund - Direct Plan - Growth',
        4500.0000,
        165.8000,
        now()
    ),
    -- Client 4 Holdings (2)
    (
        v_h6,
        v_c4,
        '404/DEMO/01',
        'INF209K01055',
        'MIRAE_ASSET',
        'Mirae Asset Large & Midcap Fund - Direct Plan - Growth',
        2200.1250,
        112.3500,
        now()
    ),
    (
        v_h7,
        v_c4,
        '404/DEMO/02',
        'INF277K01088',
        'KOTAK_MF',
        'Kotak Emerging Equity Fund - Direct Plan - Growth',
        980.5000,
        98.7500,
        now()
    ),
    -- Client 5 Holdings (1)
    (
        v_h8,
        v_c5,
        '505/DEMO/01',
        'INF846K01066',
        'AXIS_MF',
        'Axis Small Cap Fund - Direct Plan - Growth',
        1150.0000,
        88.9000,
        now()
    )
    on conflict (holding_id) do nothing;

    -- 4. SEED 10 TRANSACTIONS
    insert into public.transactions (
        txn_id, client_id, folio_number, isin, txn_type, units, amount, nav, txn_date, source_file, raw_record, match_confidence
    )
    values
    (
        v_t1,
        v_c1,
        '101/DEMO/01',
        'INF965501011',
        'SIP',
        250.5000,
        25000.00,
        99.8004,
        now() - interval '60 days',
        'CAMS_FEED_DEMO_202409.csv',
        '{"feed_source": "CAMS", "tr_num": "C1001", "scheme": "HDFC Top 100", "mode": "AUTO_DEBIT"}'::jsonb,
        99.50
    ),
    (
        v_t2,
        v_c1,
        '101/DEMO/01',
        'INF965501011',
        'SIP',
        250.0000,
        25000.00,
        100.0000,
        now() - interval '30 days',
        'CAMS_FEED_DEMO_202410.csv',
        '{"feed_source": "CAMS", "tr_num": "C1002", "scheme": "HDFC Top 100", "mode": "AUTO_DEBIT"}'::jsonb,
        99.80
    ),
    (
        v_t3,
        v_c1,
        '101/DEMO/02',
        'INF174K01033',
        'PURCHASE',
        820.7500,
        55000.00,
        67.0120,
        now() - interval '90 days',
        'KFIN_FEED_DEMO_202408.csv',
        '{"feed_source": "KFintech", "tr_num": "K2001", "scheme": "ICICI Flexicap", "mode": "NET_BANKING"}'::jsonb,
        98.40
    ),
    (
        v_t4,
        v_c2,
        '202/DEMO/01',
        'INF200K01022',
        'PURCHASE',
        2000.0000,
        160000.00,
        80.0000,
        now() - interval '120 days',
        'CAMS_FEED_DEMO_202407.csv',
        '{"feed_source": "CAMS", "tr_num": "C3001", "scheme": "SBI Bluechip", "mode": "CHEQUE"}'::jsonb,
        100.00
    ),
    (
        v_t5,
        v_c2,
        '202/DEMO/01',
        'INF200K01022',
        'SIP',
        1100.2500,
        90000.00,
        81.7996,
        now() - interval '45 days',
        'CAMS_FEED_DEMO_202409.csv',
        '{"feed_source": "CAMS", "tr_num": "C3002", "scheme": "SBI Bluechip", "mode": "AUTO_DEBIT"}'::jsonb,
        99.10
    ),
    (
        v_t6,
        v_c2,
        '202/DEMO/02',
        'INF740K01044',
        'PURCHASE',
        1540.0000,
        190000.00,
        123.3766,
        now() - interval '75 days',
        'KFIN_FEED_DEMO_202408.csv',
        '{"feed_source": "KFintech", "tr_num": "K4001", "scheme": "DSP Midcap", "mode": "UPI"}'::jsonb,
        97.50
    ),
    (
        v_t7,
        v_c3,
        '303/DEMO/01',
        'INF789K01077',
        'PURCHASE',
        4500.0000,
        740000.00,
        164.4444,
        now() - interval '180 days',
        'CAMS_FEED_DEMO_202405.csv',
        '{"feed_source": "CAMS", "tr_num": "C5001", "scheme": "UTI Nifty 50", "mode": "RTGS"}'::jsonb,
        100.00
    ),
    (
        v_t8,
        v_c4,
        '404/DEMO/01',
        'INF209K01055',
        'SIP',
        2200.1250,
        245000.00,
        111.3572,
        now() - interval '40 days',
        'KFIN_FEED_DEMO_202410.csv',
        '{"feed_source": "KFintech", "tr_num": "K6001", "scheme": "Mirae Large & Midcap", "mode": "NACH"}'::jsonb,
        98.90
    ),
    (
        v_t9,
        v_c4,
        '404/DEMO/02',
        'INF277K01088',
        'PURCHASE',
        980.5000,
        95000.00,
        96.8893,
        now() - interval '60 days',
        'KFIN_FEED_DEMO_202409.csv',
        '{"feed_source": "KFintech", "tr_num": "K6002", "scheme": "Kotak Emerging", "mode": "NET_BANKING"}'::jsonb,
        96.70
    ),
    (
        v_t10,
        v_c5,
        '505/DEMO/01',
        'INF846K01066',
        'PURCHASE',
        1150.0000,
        100000.00,
        86.9565,
        now() - interval '15 days',
        'CAMS_FEED_DEMO_202410.csv',
        '{"feed_source": "CAMS", "tr_num": "C7001", "scheme": "Axis Small Cap", "mode": "UPI"}'::jsonb,
        91.20 -- Lower confidence triggers review_queue
    )
    on conflict (txn_id) do nothing;

    -- 5. SEED 6 CRM INTERACTIONS (embedding_vector left null)
    insert into public.crm_interaction_vectors (
        interaction_id, client_id, channel_source, raw_content_text, summary_json, interaction_sentiment, embedding_vector, logged_timestamp
    )
    values
    (
        v_i1,
        v_c1,
        'WhatsApp',
        'Hi Aarav, sharing your Q3 portfolio valuation report. Large cap equity allocation has grown to 65% of your target corpus. Let us discuss rebalancing next Tuesday.',
        '{"topic": "portfolio_review", "status": "delivered", "next_action": "schedule_call_tuesday", "priority": "normal"}'::jsonb,
        'Neutral',
        null,
        now() - interval '2 days'
    ),
    (
        v_i2,
        v_c1,
        'VoiceCall',
        'Client called inquiring about broader market volatility and impact on small cap holdings. Reassured client regarding 7-year investment horizon and advised continuing regular SIPs without interruption.',
        '{"topic": "market_volatility", "resolution": "stay_invested", "client_sentiment": "reassured", "duration_seconds": 380}'::jsonb,
        'Positive',
        null,
        now() - interval '5 days'
    ),
    (
        v_i3,
        v_c2,
        'Email',
        'Sent consolidated capital gains summary for FY 2024-25 and shortlisted ELSS tax saving options ahead of 80C filing window.',
        '{"topic": "tax_planning", "attachments": ["FY24_25_Capital_Gains.pdf"], "status": "sent"}'::jsonb,
        'Positive',
        null,
        now() - interval '8 days'
    ),
    (
        v_i4,
        v_c3,
        'WhatsApp',
        'Compliance reminder sent regarding pending CKYC re-verification and net banking mandate authentication on the MF Central portal.',
        '{"topic": "compliance", "action_item": "ckyc_mandate_verification", "status": "pending_client_action"}'::jsonb,
        'Neutral',
        null,
        now() - interval '12 days'
    ),
    (
        v_i5,
        v_c4,
        'VoiceCall',
        'Comprehensive review on daughter higher education goal. Agreed to step up monthly SIP allocation by INR 15,000 across existing flexicap and midcap funds.',
        '{"topic": "goal_planning", "goal": "higher_education", "step_up_amount": 15000, "status": "mandate_initiated"}'::jsonb,
        'Very Positive',
        null,
        now() - interval '14 days'
    ),
    (
        v_i6,
        v_c5,
        'Email',
        'Welcome packet delivered to Vikram Verma including risk profiling questionnaire link and documentation checklist for first-time mutual fund onboarding.',
        '{"topic": "onboarding", "stage": "risk_assessment_pending", "link_sent": true}'::jsonb,
        'Neutral',
        null,
        now() - interval '18 days'
    )
    on conflict (interaction_id) do nothing;

    -- 6. SEED SAMPLE REVIEW QUEUE RECORD (records with confidence under 92%)
    insert into public.review_queue (
        source_table, source_id, reason, confidence, status
    )
    values (
        'transactions',
        v_t10,
        'RTA feed investor name partial match confidence (91.20% is below 92% threshold)',
        91.20,
        'pending'
    )
    on conflict do nothing;

    -- 7. SEED SAMPLE COMMISSION RECORD
    insert into public.commission_records (
        advisor_id, txn_id, commission_type, amount, period
    )
    values (
        v_advisor_id,
        v_t1,
        'trail',
        187.50,
        '2024-10'
    )
    on conflict do nothing;

    raise notice 'Demo seed data successfully inserted for advisor: %', v_advisor_id;
end $$;