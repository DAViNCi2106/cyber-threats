import { HeroArchivePanel } from "@/components/HeroArchivePanel";
import { LiveIncidentsDashboard } from "@/components/LiveIncidentsDashboard";
import {
  createSupabaseServerClient,
  isSupabaseConfigured,
} from "@/lib/supabase";
import type {
  Incident,
  IngestionRun,
  MonthlyArchiveCount,
} from "@/types/incident";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const configured = isSupabaseConfigured();
  const supabase = createSupabaseServerClient();

  let incidents: Incident[] = [];
  let latestRun: IngestionRun | null = null;
  let monthlyCounts: MonthlyArchiveCount[] = [];

  if (supabase) {
    const [incidentsRes, runRes, countsRes] = await Promise.all([
      supabase
        .from("incidents")
        .select("*")
        .order("date_disclosed", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(500),
      supabase
        .from("ingestion_runs")
        .select("*")
        .order("started_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase.from("archive_monthly_counts").select("*"),
    ]);

    if (incidentsRes.data) {
      incidents = incidentsRes.data as Incident[];
    }
    if (runRes.data) {
      latestRun = runRes.data as IngestionRun;
    }
    if (countsRes.data) {
      monthlyCounts = countsRes.data as MonthlyArchiveCount[];
    }
  }

  return (
    <div className="space-y-8">
      <HeroArchivePanel monthlyCounts={monthlyCounts} />

      <div id="live-feed" className="scroll-mt-20 space-y-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-100">
            Live 2026 Incidents
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Real-time global feed of deduplicated 2026 cybersecurity breaches,
            ransomware attacks, and disclosures.
          </p>
        </div>

        <LiveIncidentsDashboard
          initialIncidents={incidents}
          initialLatestRun={latestRun}
          supabaseConfigured={configured}
        />
      </div>
    </div>
  );
}
