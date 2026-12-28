import { HealthPanel } from "@/components/HealthPanel";
import {
  createSupabaseServerClient,
  isSupabaseConfigured,
} from "@/lib/supabase";
import type { IngestionRun, MonthlyArchiveCount } from "@/types/incident";

export const dynamic = "force-dynamic";

export default async function HealthPage() {
  const configured = isSupabaseConfigured();
  const supabase = createSupabaseServerClient();

  let runs: IngestionRun[] = [];
  let monthlyCounts: MonthlyArchiveCount[] = [];

  if (supabase) {
    const [runsRes, countsRes] = await Promise.all([
      supabase
        .from("ingestion_runs")
        .select("*")
        .order("started_at", { ascending: false })
        .limit(25),
      supabase.from("archive_monthly_counts").select("*"),
    ]);
    if (runsRes.data) {
      runs = runsRes.data as IngestionRun[];
    }
    if (countsRes.data) {
      monthlyCounts = countsRes.data as MonthlyArchiveCount[];
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
          Automation Health
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Monitor GitHub Actions &amp; Python collector runs, 2026 monthly
          archive coverage, deduplication rates, and feed errors.
        </p>
      </div>

      <HealthPanel
        initialRuns={runs}
        monthlyCounts={monthlyCounts}
        supabaseConfigured={configured}
      />
    </div>
  );
}
