"use client";

import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Database,
  Terminal,
} from "lucide-react";
import type { EvidenceLevel, Incident } from "@/types/incident";

export type SortField =
  | "date_disclosed"
  | "organization"
  | "country_name"
  | "sector"
  | "incident_type"
  | "affected"
  | "evidence_level"
  | "confidence_score"
  | "sources";

export type SortDirection = "asc" | "desc";

interface IncidentTableProps {
  incidents: Incident[];
  totalUnfilteredCount: number;
  supabaseConfigured: boolean;
  onSelectIncident: (incident: Incident) => void;
}

export function EvidenceBadge({ level }: { level: EvidenceLevel }) {
  const styles: Record<EvidenceLevel, { label: string; cls: string }> = {
    confirmed: {
      label: "Confirmed",
      cls: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
    },
    regulatory_filing: {
      label: "Regulatory Filing",
      cls: "border-cyan-500/30 bg-cyan-500/10 text-cyan-300",
    },
    reported_news: {
      label: "Reported News",
      cls: "border-amber-500/30 bg-amber-500/10 text-amber-300",
    },
  };
  const cfg = styles[level] ?? styles.reported_news;
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${cfg.cls}`}
    >
      {cfg.label}
    </span>
  );
}

function formatImpact(incident: Incident): string {
  const parts: string[] = [];
  if (incident.people_affected !== null && incident.people_affected !== undefined) {
    parts.push(`${incident.people_affected.toLocaleString()} people`);
  }
  if (
    incident.records_affected !== null &&
    incident.records_affected !== undefined
  ) {
    parts.push(`${incident.records_affected.toLocaleString()} records`);
  }
  return parts.length > 0 ? parts.join(" · ") : "Undisclosed";
}

function getImpactSortValue(incident: Incident): number {
  return Math.max(
    incident.people_affected ?? -1,
    incident.records_affected ?? -1
  );
}

export function IncidentTable({
  incidents,
  totalUnfilteredCount,
  supabaseConfigured,
  onSelectIncident,
}: IncidentTableProps) {
  const [sortField, setSortField] = useState<SortField>("date_disclosed");
  const [sortDir, setSortDir] = useState<SortDirection>("desc");

  function handleSort(field: SortField) {
    if (sortField === field) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir(
        field === "date_disclosed" ||
          field === "confidence_score" ||
          field === "affected" ||
          field === "sources"
          ? "desc"
          : "asc"
      );
    }
  }

  const sortedIncidents = [...incidents].sort((a, b) => {
    const mult = sortDir === "asc" ? 1 : -1;
    switch (sortField) {
      case "date_disclosed":
        return a.date_disclosed.localeCompare(b.date_disclosed) * mult;
      case "organization":
        return a.organization.localeCompare(b.organization) * mult;
      case "country_name":
        return (
          (a.country_name || a.country_code || "").localeCompare(
            b.country_name || b.country_code || ""
          ) * mult
        );
      case "sector":
        return (a.sector || "").localeCompare(b.sector || "") * mult;
      case "incident_type":
        return (a.incident_type || "").localeCompare(b.incident_type || "") * mult;
      case "affected":
        return (getImpactSortValue(a) - getImpactSortValue(b)) * mult;
      case "evidence_level":
        return a.evidence_level.localeCompare(b.evidence_level) * mult;
      case "confidence_score":
        return (a.confidence_score - b.confidence_score) * mult;
      case "sources":
        return ((a.sources?.length ?? 0) - (b.sources?.length ?? 0)) * mult;
      default:
        return 0;
    }
  });

  if (totalUnfilteredCount === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-700 bg-slate-900/40 p-10 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-cyan-500/30 bg-cyan-500/10 text-cyan-400">
          <Database className="h-6 w-6" />
        </div>
        <h3 className="mt-4 text-base font-semibold text-slate-100">
          {supabaseConfigured
            ? "No 2026 incidents ingested yet"
            : "Supabase environment variables not configured"}
        </h3>
        <p className="mx-auto mt-2 max-w-lg text-sm text-slate-400">
          {supabaseConfigured
            ? "Your database is connected and listening for Realtime updates. Run the Python collector to fetch today's global cybersecurity feeds and populate this table automatically."
            : "Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to .env.local, run supabase/schema.sql, and execute the collector."}
        </p>
        <div className="mx-auto mt-5 max-w-md rounded-lg border border-slate-800 bg-slate-950/90 p-3 text-left font-mono text-xs text-slate-300">
          <div className="mb-1 flex items-center gap-1.5 text-slate-400">
            <Terminal className="h-3.5 w-3.5 text-cyan-400" />
            <span>Run collector locally:</span>
          </div>
          <code>python collector/collector.py --dry-run</code>
          <br />
          <code>python collector/collector.py</code>
        </div>
      </div>
    );
  }

  if (sortedIncidents.length === 0) {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-8 text-center">
        <p className="text-sm font-medium text-slate-200">
          No incidents match your current filters.
        </p>
        <p className="mt-1 text-xs text-slate-400">
          Try clearing the search query or selecting another country or evidence level.
        </p>
      </div>
    );
  }

  const columns: Array<{ key: SortField; label: string; align?: "right" }> = [
    { key: "date_disclosed", label: "Date Disclosed" },
    { key: "organization", label: "Organization" },
    { key: "country_name", label: "Country" },
    { key: "sector", label: "Sector" },
    { key: "incident_type", label: "Type" },
    { key: "affected", label: "People / Records" },
    { key: "evidence_level", label: "Evidence" },
    { key: "confidence_score", label: "Confidence", align: "right" },
    { key: "sources", label: "Sources", align: "right" },
  ];

  return (
    <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60 shadow-sm">
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-800 text-left text-sm">
          <thead className="bg-slate-950/70 text-xs font-medium uppercase tracking-wider text-slate-400">
            <tr>
              {columns.map((col) => {
                const isSorted = sortField === col.key;
                return (
                  <th
                    key={col.key}
                    scope="col"
                    className={`px-4 py-3.5 select-none ${
                      col.align === "right" ? "text-right" : "text-left"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSort(col.key)}
                      className={`inline-flex items-center gap-1 hover:text-slate-200 ${
                        col.align === "right" ? "flex-row-reverse" : ""
                      }`}
                    >
                      <span>{col.label}</span>
                      {isSorted ? (
                        sortDir === "asc" ? (
                          <ArrowUp className="h-3.5 w-3.5 text-cyan-400" />
                        ) : (
                          <ArrowDown className="h-3.5 w-3.5 text-cyan-400" />
                        )
                      ) : (
                        <ArrowUpDown className="h-3 w-3 text-slate-600" />
                      )}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {sortedIncidents.map((incident) => (
              <tr
                key={incident.id}
                onClick={() => onSelectIncident(incident)}
                className="cursor-pointer transition-colors hover:bg-slate-800/50"
              >
                <td className="whitespace-nowrap px-4 py-3.5 font-mono text-xs text-slate-300 tabular-nums">
                  {incident.date_disclosed}
                </td>
                <td className="px-4 py-3.5 font-medium text-slate-100">
                  <div className="max-w-[220px] truncate">
                    {incident.organization}
                  </div>
                </td>
                <td className="whitespace-nowrap px-4 py-3.5 text-slate-300">
                  {incident.country_code ? (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-300">
                        {incident.country_code}
                      </span>
                      <span className="hidden sm:inline text-xs text-slate-400">
                        {incident.country_name || ""}
                      </span>
                    </span>
                  ) : (
                    <span className="text-xs text-slate-500">Unknown</span>
                  )}
                </td>
                <td className="whitespace-nowrap px-4 py-3.5 text-xs text-slate-300">
                  {incident.sector || "Unspecified"}
                </td>
                <td className="whitespace-nowrap px-4 py-3.5">
                  <span className="rounded-md border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-xs text-slate-200">
                    {incident.incident_type || "Other"}
                  </span>
                </td>
                <td className="whitespace-nowrap px-4 py-3.5 text-xs text-slate-300 tabular-nums">
                  {formatImpact(incident)}
                </td>
                <td className="whitespace-nowrap px-4 py-3.5">
                  <EvidenceBadge level={incident.evidence_level} />
                </td>
                <td className="whitespace-nowrap px-4 py-3.5 text-right font-mono text-xs tabular-nums">
                  <span
                    className={
                      incident.confidence_score >= 85
                        ? "text-emerald-400"
                        : incident.confidence_score >= 70
                          ? "text-cyan-400"
                          : "text-amber-400"
                    }
                  >
                    {incident.confidence_score}%
                  </span>
                </td>
                <td className="whitespace-nowrap px-4 py-3.5 text-right font-mono text-xs text-slate-300 tabular-nums">
                  {incident.sources?.length ?? 0}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
