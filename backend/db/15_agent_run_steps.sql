-- 15_agent_run_steps.sql
-- Add plain-language steps column to public.agent_runs for audit trail timelines.

ALTER TABLE public.agent_runs
ADD COLUMN IF NOT EXISTS steps JSONB DEFAULT '[]'::jsonb;

COMMENT ON COLUMN public.agent_runs.steps IS 'List of plain-language execution steps with status, duration, and timestamps.';
