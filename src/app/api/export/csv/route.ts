import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase";
import type { Incident } from "@/types/incident";

export const dynamic = "force-dynamic";

function csvCell(val: unknown): string {
  const s = val === null || val === undefined ? "" : String(val);
  if (s.includes(",") || s.includes('"') || s.includes("\n") || s.includes("\r")) {
    return `"${s.replaceAll('"', '""')}"`;
  }
  return s;
}

function mapEvidenceLabel(level: string): string {
  switch (level) {
    case "confirmed":
      return "Confirmed";
    case "regulatory_filing":
      return "Regulatory Filing";
    default:
      return "Reported News";
  }
}

export async function GET() {
  const supabase = createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase is not configured." },
      { status: 500 }
    );
  }

  const { data, error } = await supabase
    .from("incidents")
    .select("*")
    .order("date_disclosed", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(5000);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const incidents = (data ?? []) as Incident[];
  const headers = [
    "ID",
    "Date Disclosed",
    "Month",
    "Organization",
    "Country",
    "Sector",
    "Attack Vector",
    "Origin",
    "Tech / System Affected",
    "People / Impact Count",
    "Impact Detail",
    "Evidence Level",
    "Outage / Status",
    "Summary",
    "Source",
    "Source URL",
  ];

  const lines = [headers.map(csvCell).join(",")];

  incidents.forEach((item, idx) => {
    const firstSource = item.sources?.[0];
    const impactParts: string[] = [];
    if (item.people_affected !== null && item.people_affected !== undefined) {
      impactParts.push(`${item.people_affected.toLocaleString()} people`);
    }
    if (item.records_affected !== null && item.records_affected !== undefined) {
      impactParts.push(`${item.records_affected.toLocaleString()} records`);
    }
    if (item.financial_loss_amount !== null && item.financial_loss_amount !== undefined) {
      impactParts.push(
        `${item.financial_loss_currency || "USD"} ${item.financial_loss_amount.toLocaleString()}`
      );
    }

    const outageStatus =
      item.recovery_status && item.recovery_status !== "not_stated"
        ? item.recovery_status
        : item.outage_reported === true
          ? "Disrupted"
          : item.outage_reported === false
            ? "No outage reported"
            : "Disclosed";

    const row = [
      `CW26-${String(idx + 1).padStart(3, "0")}`,
      item.date_disclosed,
      item.incident_month || item.date_disclosed.slice(0, 7),
      item.organization,
      item.country_name || item.country_code || "",
      item.sector || "Retail_Media_Other",
      item.attack_vector || item.incident_type || "Other",
      item.origin || "unknown",
      (item.tech_affected ?? []).join(", "),
      item.people_affected ?? item.records_affected ?? "",
      impactParts.join("; "),
      mapEvidenceLabel(item.evidence_level),
      outageStatus,
      item.summary,
      firstSource?.publisher || "",
      firstSource?.url || "",
    ];
    lines.push(row.map(csvCell).join(","));
  });

  return new NextResponse(lines.join("\n"), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'inline; filename="Master_2026_All.csv"',
      "Cache-Control": "no-store, max-age=0",
    },
  });
}
