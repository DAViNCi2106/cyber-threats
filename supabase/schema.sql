-- CyberWatch 2026: Idempotent Supabase Schema
-- Run this script in the Supabase SQL Editor.

-- 1. Required extensions
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 2. Incidents table
CREATE TABLE IF NOT EXISTS public.incidents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dedupe_key TEXT UNIQUE NOT NULL,
  organization TEXT NOT NULL,
  normalized_org TEXT NOT NULL,
  country_code CHAR(2),
  country_name TEXT,
  sector TEXT,
  incident_type TEXT,
  date_disclosed DATE NOT NULL,
  incident_month TEXT,
  date_occurred DATE,
  attack_vector TEXT,
  tech_affected TEXT[] DEFAULT '{}'::text[],
  origin TEXT DEFAULT 'unknown',
  financial_loss_amount NUMERIC,
  financial_loss_currency CHAR(3),
  outage_reported BOOLEAN,
  recovery_status TEXT,
  unknowns TEXT,
  attribution_group TEXT,
  is_backfill BOOLEAN DEFAULT false,
  people_affected BIGINT,
  records_affected BIGINT,
  summary TEXT NOT NULL,
  evidence_level TEXT NOT NULL CHECK (evidence_level IN ('confirmed', 'regulatory_filing', 'reported_news')),
  confidence_score INTEGER NOT NULL CHECK (confidence_score BETWEEN 0 AND 100),
  sources JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Seen URLs table (prevents reprocessing articles)
CREATE TABLE IF NOT EXISTS public.seen_urls (
  url TEXT PRIMARY KEY,
  first_seen_at TIMESTAMPTZ DEFAULT NOW(),
  outcome TEXT CHECK (outcome IN ('inserted', 'merged', 'filtered_out', 'error'))
);

-- 4. Ingestion Runs table (tracks automation health)
CREATE TABLE IF NOT EXISTS public.ingestion_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  started_at TIMESTAMPTZ DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  status TEXT NOT NULL CHECK (status IN ('running', 'success', 'partial', 'failed')),
  feeds_checked INTEGER DEFAULT 0,
  articles_fetched INTEGER DEFAULT 0,
  articles_new INTEGER DEFAULT 0,
  incidents_inserted INTEGER DEFAULT 0,
  incidents_merged INTEGER DEFAULT 0,
  articles_skipped INTEGER DEFAULT 0,
  run_type TEXT DEFAULT 'live',
  error_log TEXT
);

-- 5. Indexes
CREATE INDEX IF NOT EXISTS idx_incidents_normalized_org_trgm
  ON public.incidents USING gin (normalized_org gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_incidents_date_disclosed_desc
  ON public.incidents (date_disclosed DESC);

CREATE INDEX IF NOT EXISTS idx_incidents_country_date
  ON public.incidents (country_code, date_disclosed DESC);

CREATE INDEX IF NOT EXISTS idx_ingestion_runs_started_at_desc
  ON public.ingestion_runs (started_at DESC);

-- Idempotent column upgrades if table already existed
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

ALTER TABLE public.ingestion_runs
  ADD COLUMN IF NOT EXISTS run_type TEXT DEFAULT 'live';

CREATE INDEX IF NOT EXISTS idx_incidents_tech_affected_gin
  ON public.incidents USING gin (tech_affected);

CREATE INDEX IF NOT EXISTS idx_incidents_month_date_desc
  ON public.incidents (incident_month DESC, date_disclosed DESC);

CREATE INDEX IF NOT EXISTS idx_incidents_attack_vector
  ON public.incidents (attack_vector);

CREATE INDEX IF NOT EXISTS idx_incidents_origin
  ON public.incidents (origin);

CREATE OR REPLACE VIEW public.archive_monthly_counts AS
SELECT
  COALESCE(incident_month, to_char(date_disclosed, 'YYYY-MM')) AS incident_month,
  COUNT(*)::bigint AS total_incidents,
  COUNT(*) FILTER (WHERE evidence_level = 'confirmed')::bigint AS confirmed_count,
  COUNT(DISTINCT country_code) FILTER (WHERE country_code IS NOT NULL)::bigint AS countries_count
FROM public.incidents
GROUP BY 1
ORDER BY 1 ASC;

-- 6. RPC function for fuzzy deduplication within ±14 days in the same country
CREATE OR REPLACE FUNCTION public.find_similar_incident(
  p_country CHAR(2),
  p_norm_org TEXT,
  p_date DATE
)
RETURNS SETOF public.incidents
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT *
  FROM public.incidents
  WHERE (
      (p_country IS NULL AND country_code IS NULL)
      OR country_code = p_country
    )
    AND date_disclosed BETWEEN (p_date - INTERVAL '14 days')::date AND (p_date + INTERVAL '14 days')::date
    AND similarity(normalized_org, p_norm_org) >= 0.72
  ORDER BY similarity(normalized_org, p_norm_org) DESC, updated_at DESC
  LIMIT 1;
$$;

-- 7. Row Level Security (RLS)
ALTER TABLE public.incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seen_urls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ingestion_runs ENABLE ROW LEVEL SECURITY;

-- Public read access for incidents and ingestion_runs
DROP POLICY IF EXISTS "Allow public read access on incidents" ON public.incidents;
CREATE POLICY "Allow public read access on incidents"
  ON public.incidents
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Allow public read access on ingestion_runs" ON public.ingestion_runs;
CREATE POLICY "Allow public read access on ingestion_runs"
  ON public.ingestion_runs
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- Note: Writes are performed exclusively with the Supabase service_role key,
-- which bypasses RLS. No public INSERT/UPDATE/DELETE policies are defined.

-- Explicit schema & table grants (required on some Supabase projects)
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT SELECT ON public.incidents, public.ingestion_runs, public.archive_monthly_counts TO anon, authenticated;
GRANT ALL PRIVILEGES ON public.incidents, public.seen_urls, public.ingestion_runs TO service_role;
GRANT EXECUTE ON FUNCTION public.find_similar_incident(CHAR(2), TEXT, DATE) TO anon, authenticated, service_role;

-- 8. Enable Supabase Realtime publication idempotently
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'incidents'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.incidents;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'ingestion_runs'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.ingestion_runs;
  END IF;
END
$$;
