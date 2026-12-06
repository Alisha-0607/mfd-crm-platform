-- ============================================================================
-- 23_jobs.sql: Unified background/async job tracking table with Realtime
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL,
    advisor_id UUID REFERENCES public.advisors(id) ON DELETE SET NULL,
    client_id UUID REFERENCES public.client_profiles(client_id) ON DELETE SET NULL,
    job_type TEXT NOT NULL CHECK (job_type IN ('import', 'audio_note', 'statement_upload')),
    status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
    progress INTEGER NOT NULL DEFAULT 0 CHECK (progress >= 0 AND progress <= 100),
    file_name TEXT,
    message TEXT,
    rows_imported INTEGER NOT NULL DEFAULT 0,
    rows_need_review INTEGER NOT NULL DEFAULT 0,
    rows_duplicates INTEGER NOT NULL DEFAULT 0,
    result_summary JSONB,
    error_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_jobs_user_id_created_at
    ON public.jobs (user_id, created_at DESC);

ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own jobs" ON public.jobs;
CREATE POLICY "Users can view own jobs"
    ON public.jobs
    FOR SELECT
    TO authenticated
    USING (user_id = auth.uid());

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        BEGIN
            ALTER PUBLICATION supabase_realtime ADD TABLE public.jobs;
        EXCEPTION WHEN duplicate_object THEN
            NULL;
        END;
    END IF;
END $$;
