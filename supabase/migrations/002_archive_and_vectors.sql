-- CyberWatch 2026 Migration 002: 2026 Archive, Attack Vectors & Tech Stack
-- Idempotent migration: safe to run multiple times in Supabase SQL Editor.

ALTER TABLE public.incidents
  ADD COLUMN IF NOT EXISTS incident_month TEXT,
  ADD COLUMN IF NOT EXISTS date_occurred DATE,
  ADD COLUMN IF NOT EXISTS attack_vector TEXT,
  ADD COLUMN IF NOT EXISTS tech_affected TEXT[] DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS origin TEXT DEFAULT 'unknown',
  ADD COLUMN IF NOT EXISTS financial_loss_amount NUMERIC,
  ADD COLUMN IF NOT EXISTS financial_loss_currency CHAR(3),
  ADD COLUMN IF NOT EXISTS outage_reported BOOLEAN,
  ADD COLUMN IF NOT EXISTS recovery_status TEXT,
  ADD COLUMN IF NOT EXISTS unknowns TEXT,
  ADD COLUMN IF NOT EXISTS attribution_group TEXT,
  ADD COLUMN IF NOT EXISTS is_backfill BOOLEAN DEFAULT false;

-- Backfill incident_month for any existing rows
UPDATE public.incidents
SET incident_month = to_char(date_disclosed, 'YYYY-MM')
WHERE incident_month IS NULL AND date_disclosed IS NOT NULL;

-- Tag live vs backfill runs in ingestion_runs
ALTER TABLE public.ingestion_runs
  ADD COLUMN IF NOT EXISTS run_type TEXT DEFAULT 'live';

-- Indexes for fast archive filtering
CREATE INDEX IF NOT EXISTS idx_incidents_tech_affected_gin
  ON public.incidents USING gin (tech_affected);

CREATE INDEX IF NOT EXISTS idx_incidents_month_date_desc
  ON public.incidents (incident_month DESC, date_disclosed DESC);

CREATE INDEX IF NOT EXISTS idx_incidents_attack_vector
  ON public.incidents (attack_vector);

CREATE INDEX IF NOT EXISTS idx_incidents_origin
  ON public.incidents (origin);

-- Monthly counts view for the Hero Archive Strip and /health coverage chart
CREATE OR REPLACE VIEW public.archive_monthly_counts AS
SELECT
  COALESCE(incident_month, to_char(date_disclosed, 'YYYY-MM')) AS incident_month,
  COUNT(*)::bigint AS total_incidents,
  COUNT(*) FILTER (WHERE evidence_level = 'confirmed')::bigint AS confirmed_count,
  COUNT(DISTINCT country_code) FILTER (WHERE country_code IS NOT NULL)::bigint AS countries_count
FROM public.incidents
GROUP BY 1
ORDER BY 1 ASC;

GRANT SELECT ON public.archive_monthly_counts TO anon, authenticated, service_role;
