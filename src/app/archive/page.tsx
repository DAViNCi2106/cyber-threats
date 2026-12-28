import { Suspense } from "react";
import { ArchiveExplorer } from "@/components/ArchiveExplorer";
import {
  createSupabaseServerClient,
  isSupabaseConfigured,
} from "@/lib/supabase";
import type { Incident } from "@/types/incident";

export const dynamic = "force-dynamic";

export default async function ArchivePage() {
  const configured = isSupabaseConfigured();
  const supabase = createSupabaseServerClient();

  let incidents: Incident[] = [];
  if (supabase) {
    const { data } = await supabase
      .from("incidents")
      .select("*")
      .order("date_disclosed", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(2000);
    if (data) {
      incidents = data as Incident[];
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
          2026 Cyber Threat &amp; Breach Archive
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Search, filter, and export the complete chronological 2026 dataset by
          month, attack vector, affected technology, country, and origin.
        </p>
      </div>

      <Suspense
        fallback={
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-8 text-center text-sm text-slate-400">
            Loading 2026 archive...
          </div>
        }
      >
        <ArchiveExplorer
          initialIncidents={incidents}
          supabaseConfigured={configured}
        />
      </Suspense>
    </div>
  );
}
