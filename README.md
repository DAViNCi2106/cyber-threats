# CyberWatch 2026

Automated global cybersecurity breach & ransomware intelligence dashboard built with **Next.js (App Router)**, **Supabase (PostgreSQL + `pg_trgm` + Realtime)**, **Python 3.12 + Gemini Flash**, and **GitHub Actions**.

---

## Repository Layout

- `src/app/` — Next.js App Router pages (`page.tsx` Live Incidents, `health/page.tsx` Automation Health)
- `src/components/` — Dashboard UI (`StatsBar.tsx`, `FilterBar.tsx`, `IncidentTable.tsx`, `IncidentModal.tsx`, `HealthPanel.tsx`, `Navbar.tsx`)
- `src/lib/supabase.ts` — Typed Supabase browser & server clients
- `src/types/incident.ts` — TypeScript interfaces matching the PostgreSQL schema
- `supabase/schema.sql` — Idempotent SQL setup (`pg_trgm`, `pgcrypto`, tables, RPC deduplicator, RLS, Realtime)
- `collector/collector.py` — Multi-country RSS fetcher, Gemini Flash extractor, deduplicator, and Supabase writer
- `collector/requirements.txt` — Python dependencies
- `.github/workflows/ingest.yml` — Scheduled 30-minute GitHub Actions workflow + manual trigger
- `.env.example` — Template for required environment variables

---

## Setup & Verification Guide

### 1. Create Supabase Project & Run Schema
1. Create a new project in [Supabase](https://supabase.com).
2. Open the **SQL Editor** in your Supabase dashboard, paste the contents of `supabase/schema.sql`, and run it.
   - This enables `pg_trgm` and `pgcrypto`, creates `incidents`, `seen_urls`, and `ingestion_runs`, sets up the `find_similar_incident` RPC, configures Row Level Security, and enables Realtime on `incidents` and `ingestion_runs`.

### 2. Configure Environment Variables
Copy `.env.example` to `.env.local` (for Next.js) and `.env` (for the Python collector), then fill in your keys:

```bash
cp .env.example .env.local
cp .env.example .env
```

- **Frontend (`.env.local`):**
  - `NEXT_PUBLIC_SUPABASE_URL`
  - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- **Collector (`.env`):**
  - `SUPABASE_URL`
  - `SUPABASE_SERVICE_KEY` (use the **service_role** secret key, never expose it publicly)
  - `GEMINI_API_KEY`

### 3. Test the Python Collector (`--dry-run`)
Install Python dependencies and test RSS fetching + Gemini Flash extraction without writing to Supabase:

```bash
pip install -r collector/requirements.txt
python collector/collector.py --dry-run
```

Once verified, run a live ingestion to populate your database:

```bash
python collector/collector.py
```

### 4. Run the Next.js Dashboard Locally
```bash
npm install
npm run dev
```

Open `http://localhost:3000` to view **Live Incidents** (with Supabase Realtime updates) and `http://localhost:3000/health` to inspect **Automation Health**.

### 5. Enable 30-Minute Automated Ingestion on GitHub
1. Push this repository to GitHub.
2. Go to **Settings → Secrets and variables → Actions → New repository secret** and add these 3 secrets:
   - `GEMINI_API_KEY`
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_KEY`
3. Open the **Actions** tab, select **CyberWatch 2026 Ingestion**, and click **Run workflow** to verify the first cloud run. Thereafter it runs automatically every 30 minutes.

---

## 2026 Historical Archive & Backfill Guide

### 1. Apply the Archive & Vector Migration
If you already ran `supabase/schema.sql` previously, run `supabase/migrations/002_archive_and_vectors.sql` in the Supabase **SQL Editor** (it is idempotent and adds `incident_month`, `attack_vector`, `tech_affected`, `origin`, `attribution_group`, `financial_loss_*`, `unknowns`, `is_backfill`, and the `archive_monthly_counts` view).

### 2. Test Historical Backfill (`--dry-run`)
```bash
python collector/backfill_2026.py --month 2026-01 --dry-run
```

Run a live backfill for a specific month or all months of 2026:
```bash
python collector/backfill_2026.py --month 2026-01 --max-per-month 40
python collector/backfill_2026.py --all-months --max-per-month 40
```

You can also trigger this from GitHub via **Actions → CyberWatch 2026 Historical Backfill → Run workflow** (enter a `YYYY-MM` month or `all`).

### 3. Import Verified External CSV Datasets
```bash
python collector/backfill_2026.py --import-csv path/to/breaches_2026.csv --dry-run
python collector/backfill_2026.py --import-csv path/to/breaches_2026.csv
```

### 4. Verify the Archive Explorer
- Visit `http://localhost:3000` to see the **Explore 2026 Archive** month strip and quick vector/tech chips.
- Visit `http://localhost:3000/archive` to filter by month, attack vector, affected technology, country, sector, origin, or evidence level, toggle between **Table** and **Timeline** views, and export filtered results as CSV.
- Visit `http://localhost:3000/health` to inspect **Data Coverage by Month (2026)** alongside live & backfill `ingestion_runs`.
