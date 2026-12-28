import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import type { EvidenceLevel } from "@/types/incident";

export const dynamic = "force-dynamic";

interface IncomingWorkbookRow {
  date_disclosed?: string;
  month?: string;
  organization?: string;
  country?: string;
  sector?: string;
  attack_vector?: string;
  origin?: string;
  tech_affected?: string;
  people_count?: number | string | null;
  impact_detail?: string;
  evidence_level?: string;
  outage_status?: string;
  summary?: string;
  source?: string;
  source_url?: string;
}

const CORP_SUFFIX_RE =
  /\b(inc|incorporated|ltd|limited|corp|corporation|llc|plc|s\.?a\.?|gmbh|ag|co|company|pty|bv|nv|lp|llp|holdings|group)\b/gi;

function normalizeOrg(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(CORP_SUFFIX_RE, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || name.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function mapEvidenceLevel(raw?: string): EvidenceLevel {
  const v = (raw || "").toLowerCase();
  if (v.includes("confirm")) return "confirmed";
  if (v.includes("filing") || v.includes("regulat")) return "regulatory_filing";
  return "reported_news";
}

function mapOrigin(raw?: string): string {
  const v = (raw || "").toLowerCase().replace(/\s+/g, "_");
  if (
    v === "direct" ||
    v === "supplier" ||
    v === "fourth_party" ||
    v === "operational_error"
  ) {
    return v;
  }
  if (v.includes("cloud") || v.includes("parent")) return "supplier";
  return "unknown";
}

function parseNumberOrNull(val: unknown): number | null {
  if (val === null || val === undefined || val === "") return null;
  const num = Number(String(val).replace(/,/g, "").trim());
  return Number.isFinite(num) ? Math.round(num) : null;
}

const COUNTRY_NAME_TO_CODE: Record<string, string> = {
  usa: "US",
  "united states": "US",
  uk: "GB",
  "united kingdom": "GB",
  india: "IN",
  japan: "JP",
  germany: "DE",
  france: "FR",
  brazil: "BR",
  australia: "AU",
  "south korea": "KR",
  canada: "CA",
  norway: "NO",
  cyprus: "CY",
  israel: "IL",
  taiwan: "TW",
  spain: "ES",
  indonesia: "ID",
  "new zealand": "NZ",
  belgium: "BE",
  italy: "IT",
  switzerland: "CH",
};

function resolveCountryCode(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (trimmed.length === 2) return trimmed.toUpperCase();
  return COUNTRY_NAME_TO_CODE[trimmed.toLowerCase()] ?? null;
}

export async function POST(req: Request) {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_KEY;

  if (!supabaseUrl || !serviceKey) {
    return NextResponse.json(
      {
        error:
          "Server missing SUPABASE_URL or SUPABASE_SERVICE_KEY for importing.",
      },
      { status: 500 }
    );
  }

  let body: { rows?: IncomingWorkbookRow[]; filename?: string };
  try {
    body = (await req.json()) as {
      rows?: IncomingWorkbookRow[];
      filename?: string;
    };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const rows = body.rows ?? [];
  if (!Array.isArray(rows) || rows.length === 0) {
    return NextResponse.json(
      { error: "No rows provided to import." },
      { status: 400 }
    );
  }

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: runData } = await supabase
    .from("ingestion_runs")
    .insert({ status: "running", run_type: "xlsx_upload" })
    .select("id")
    .single();
  const runId = runData?.id as string | undefined;

  let inserted = 0;
  let merged = 0;
  let skipped = 0;
  const errors: string[] = [];

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const org = (r.organization || "").trim();
    const dateDisclosed = (r.date_disclosed || "").trim().slice(0, 10);
    if (!org || !dateDisclosed.startsWith("2026-")) {
      skipped++;
      continue;
    }

    const countryCode = resolveCountryCode(r.country);
    const normOrg = normalizeOrg(org);
    const month = (r.month || dateDisclosed.slice(0, 7)).slice(0, 7);
    const dedupeKey = `${countryCode || "XX"}:${normOrg.replace(/\s+/g, "-").slice(0, 80)}:${month}`;

    const techArray = (r.tech_affected || "")
      .split(/[,;/]/)
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 6);

    const evidence = mapEvidenceLevel(r.evidence_level);
    const sourceUrl = (r.source_url || "").trim() || `xlsx://${body.filename || "upload"}#${i + 1}`;
    const sourceObj = {
      title: `${org} — ${r.attack_vector || "Cyber Incident"} (${dateDisclosed})`,
      url: sourceUrl,
      publisher: (r.source || "").trim() || body.filename || "Workbook Upload",
      lang: "en",
      published_at: `${dateDisclosed}T00:00:00+00:00`,
    };

    try {
      const { data: similarData } = await supabase.rpc("find_similar_incident", {
        p_country: countryCode,
        p_norm_org: normOrg,
        p_date: dateDisclosed,
      });

      let matched = Array.isArray(similarData) ? similarData[0] : null;
      if (!matched) {
        const { data: exactData } = await supabase
          .from("incidents")
          .select("*")
          .eq("dedupe_key", dedupeKey)
          .limit(1);
        matched = exactData?.[0] ?? null;
      }

      if (matched) {
        const existingSources = Array.isArray(matched.sources)
          ? matched.sources
          : [];
        const hasUrl = existingSources.some(
          (s: { url?: string }) => s?.url === sourceUrl
        );
        const updatedSources = hasUrl
          ? existingSources
          : [...existingSources, sourceObj];

        await supabase
          .from("incidents")
          .update({
            sources: updatedSources,
            updated_at: new Date().toISOString(),
            tech_affected: Array.from(
              new Set([...(matched.tech_affected || []), ...techArray])
            ).slice(0, 8),
          })
          .eq("id", matched.id);
        merged++;
      } else {
        const peopleCount = parseNumberOrNull(r.people_count);
        await supabase.from("incidents").insert({
          dedupe_key: dedupeKey,
          organization: org,
          normalized_org: normOrg,
          country_code: countryCode,
          country_name: (r.country || "").trim() || null,
          sector: (r.sector || "").trim() || null,
          incident_type: (r.attack_vector || "Cyberattack").split("(")[0].trim(),
          date_disclosed: dateDisclosed,
          incident_month: month,
          attack_vector: (r.attack_vector || "Other").trim(),
          tech_affected: techArray,
          origin: mapOrigin(r.origin),
          recovery_status: (r.outage_status || "").toLowerCase().includes("ongoing")
            ? "ongoing"
            : "not_stated",
          is_backfill: true,
          people_affected: peopleCount,
          summary:
            (r.summary || "").trim() ||
            `Reported cybersecurity incident affecting ${org} disclosed on ${dateDisclosed}.`,
          evidence_level: evidence,
          confidence_score: evidence === "confirmed" ? 95 : 85,
          sources: [sourceObj],
        });
        inserted++;
      }
    } catch (err) {
      errors.push(`${org}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (runId) {
    await supabase
      .from("ingestion_runs")
      .update({
        finished_at: new Date().toISOString(),
        status: errors.length > 0 ? "partial" : "success",
        feeds_checked: 1,
        articles_fetched: rows.length,
        articles_new: rows.length - skipped,
        incidents_inserted: inserted,
        incidents_merged: merged,
        articles_skipped: skipped,
        error_log: errors.length > 0 ? errors.join("\n").slice(0, 4000) : null,
      })
      .eq("id", runId);
  }

  return NextResponse.json({ inserted, merged, skipped, errors });
}
