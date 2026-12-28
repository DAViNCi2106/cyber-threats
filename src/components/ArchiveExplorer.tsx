"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Calendar,
  Download,
  List,
  Search,
  Table2,
  Upload,
  X,
} from "lucide-react";
import * as XLSX from "xlsx";
import { IncidentModal } from "@/components/IncidentModal";
import { EvidenceBadge, IncidentTable } from "@/components/IncidentTable";
import type { Incident } from "@/types/incident";

interface ArchiveExplorerProps {
  initialIncidents: Incident[];
  supabaseConfigured: boolean;
}

type ViewMode = "table" | "timeline";
type SortOption = "newest" | "oldest" | "people" | "confidence";

const MONTH_OPTIONS = [
  { value: "2026-12", label: "December 2026" },
  { value: "2026-11", label: "November 2026" },
  { value: "2026-10", label: "October 2026" },
  { value: "2026-09", label: "September 2026" },
  { value: "2026-08", label: "August 2026" },
  { value: "2026-07", label: "July 2026" },
  { value: "2026-06", label: "June 2026" },
  { value: "2026-05", label: "May 2026" },
  { value: "2026-04", label: "April 2026" },
  { value: "2026-03", label: "March 2026" },
  { value: "2026-02", label: "February 2026" },
  { value: "2026-01", label: "January 2026" },
];

function formatMonthHeading(ym: string): string {
  const found = MONTH_OPTIONS.find((m) => m.value === ym);
  return found ? found.label : ym;
}

function escapeCsvCell(val: unknown): string {
  const s = val === null || val === undefined ? "" : String(val);
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replaceAll('"', '""')}"`;
  }
  return s;
}

export function ArchiveExplorer({
  initialIncidents,
  supabaseConfigured,
}: ArchiveExplorerProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [search, setSearch] = useState(searchParams.get("q") ?? "");
  const [month, setMonth] = useState(searchParams.get("month") ?? "");
  const [vector, setVector] = useState(searchParams.get("vector") ?? "");
  const [tech, setTech] = useState(searchParams.get("tech") ?? "");
  const [country, setCountry] = useState(searchParams.get("country") ?? "");
  const [sector, setSector] = useState(searchParams.get("sector") ?? "");
  const [origin, setOrigin] = useState(searchParams.get("origin") ?? "");
  const [evidence, setEvidence] = useState(searchParams.get("evidence") ?? "");
  const [sortOrder, setSortOrder] = useState<SortOption>(
    (searchParams.get("sort") as SortOption) || "newest"
  );
  const [viewMode, setViewMode] = useState<ViewMode>(
    searchParams.get("view") === "timeline" ? "timeline" : "table"
  );
  const [visibleLimit, setVisibleLimit] = useState(50);
  const [selectedIncident, setSelectedIncident] = useState<Incident | null>(
    null
  );
  const [importing, setImporting] = useState(false);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Sync URL query params when filters change
  useEffect(() => {
    const params = new URLSearchParams();
    if (search.trim()) params.set("q", search.trim());
    if (month) params.set("month", month);
    if (vector) params.set("vector", vector);
    if (tech) params.set("tech", tech);
    if (country) params.set("country", country);
    if (sector) params.set("sector", sector);
    if (origin) params.set("origin", origin);
    if (evidence) params.set("evidence", evidence);
    if (sortOrder !== "newest") params.set("sort", sortOrder);
    if (viewMode !== "table") params.set("view", viewMode);

    const qs = params.toString();
    const target = qs ? `${pathname}?${qs}` : pathname;
    router.replace(target, { scroll: false });
  }, [
    search,
    month,
    vector,
    tech,
    country,
    sector,
    origin,
    evidence,
    sortOrder,
    viewMode,
    pathname,
    router,
  ]);

  const filterOptions = useMemo(() => {
    const vectorSet = new Set<string>();
    const techSet = new Set<string>();
    const countryMap = new Map<string, string>();
    const sectorSet = new Set<string>();

    for (const item of initialIncidents) {
      const vec = item.attack_vector || item.incident_type;
      if (vec) vectorSet.add(vec);
      for (const t of item.tech_affected ?? []) {
        if (t) techSet.add(t);
      }
      if (item.country_code) {
        countryMap.set(
          item.country_code,
          item.country_name || countryMap.get(item.country_code) || ""
        );
      }
      if (item.sector) sectorSet.add(item.sector);
    }

    return {
      vectors: Array.from(vectorSet).sort(),
      techs: Array.from(techSet).sort(),
      countries: Array.from(countryMap.entries())
        .map(([code, name]) => ({ code, name }))
        .sort((a, b) => (a.name || a.code).localeCompare(b.name || b.code)),
      sectors: Array.from(sectorSet).sort(),
    };
  }, [initialIncidents]);

  const filteredAndSorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = initialIncidents.filter((item) => {
      const itemMonth =
        item.incident_month || item.date_disclosed?.slice(0, 7) || "";
      if (month && itemMonth !== month) return false;
      const itemVec = item.attack_vector || item.incident_type || "";
      if (vector && itemVec !== vector && item.incident_type !== vector) {
        return false;
      }
      if (
        tech &&
        !(item.tech_affected ?? []).some(
          (t) => t.toLowerCase() === tech.toLowerCase()
        )
      ) {
        return false;
      }
      if (country && item.country_code !== country) return false;
      if (sector && item.sector !== sector) return false;
      if (origin && (item.origin || "unknown") !== origin) return false;
      if (evidence && item.evidence_level !== evidence) return false;

      if (q) {
        const haystack = [
          item.organization,
          item.summary,
          item.attribution_group,
          item.sector,
          item.country_name,
          item.attack_vector,
          ...(item.tech_affected ?? []),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      switch (sortOrder) {
        case "oldest":
          return a.date_disclosed.localeCompare(b.date_disclosed);
        case "people":
          return (b.people_affected ?? -1) - (a.people_affected ?? -1);
        case "confidence":
          return b.confidence_score - a.confidence_score;
        case "newest":
        default:
          return b.date_disclosed.localeCompare(a.date_disclosed);
      }
    });
  }, [
    initialIncidents,
    search,
    month,
    vector,
    tech,
    country,
    sector,
    origin,
    evidence,
    sortOrder,
  ]);

  const visibleItems = filteredAndSorted.slice(0, visibleLimit);

  const groupedByMonth = useMemo(() => {
    const groups = new Map<string, Incident[]>();
    for (const item of visibleItems) {
      const ym =
        item.incident_month || item.date_disclosed?.slice(0, 7) || "Unknown";
      const list = groups.get(ym) ?? [];
      list.push(item);
      groups.set(ym, list);
    }
    return Array.from(groups.entries());
  }, [visibleItems]);

  const hasFilters = Boolean(
    search ||
      month ||
      vector ||
      tech ||
      country ||
      sector ||
      origin ||
      evidence ||
      sortOrder !== "newest"
  );

  function clearAllFilters() {
    setSearch("");
    setMonth("");
    setVector("");
    setTech("");
    setCountry("");
    setSector("");
    setOrigin("");
    setEvidence("");
    setSortOrder("newest");
  }

  function handleExportCsv() {
    const headers = [
      "date_disclosed",
      "date_occurred",
      "incident_month",
      "organization",
      "country_code",
      "country_name",
      "sector",
      "attack_vector",
      "tech_affected",
      "origin",
      "attribution_group",
      "people_affected",
      "records_affected",
      "financial_loss_amount",
      "financial_loss_currency",
      "evidence_level",
      "confidence_score",
      "summary",
      "source_urls",
    ];
    const lines = [headers.join(",")];
    for (const item of filteredAndSorted) {
      const row = [
        item.date_disclosed,
        item.date_occurred,
        item.incident_month || item.date_disclosed?.slice(0, 7),
        item.organization,
        item.country_code,
        item.country_name,
        item.sector,
        item.attack_vector || item.incident_type,
        (item.tech_affected ?? []).join("; "),
        item.origin,
        item.attribution_group,
        item.people_affected,
        item.records_affected,
        item.financial_loss_amount,
        item.financial_loss_currency,
        item.evidence_level,
        item.confidence_score,
        item.summary,
        (item.sources ?? []).map((s) => s.url).join(" | "),
      ];
      lines.push(row.map(escapeCsvCell).join(","));
    }
    const blob = new Blob([lines.join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `cyberwatch-2026-${month || "all"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    setImportNotice(null);

    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      const sheetName =
        wb.SheetNames.find((n) => n === "Master_2026_All") ?? wb.SheetNames[0];
      const ws = wb.Sheets[sheetName];

      // Master_2026_All has title/banner rows 1-3 and headers on row 4; fallback to row 1 if needed
      const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1 });
      let headerIdx = rawMatrix.findIndex(
        (row) =>
          Array.isArray(row) &&
          row.some(
            (cell) =>
              typeof cell === "string" &&
              cell.trim().toLowerCase() === "organization"
          )
      );
      if (headerIdx === -1) headerIdx = 0;

      const headers = (rawMatrix[headerIdx] as string[]).map((h) =>
        String(h || "").trim().toLowerCase()
      );
      const dataRows = rawMatrix.slice(headerIdx + 1);

      const mapped = dataRows
        .filter((r) => Array.isArray(r) && r.some((c) => c !== undefined && c !== ""))
        .map((r) => {
          const row = r as unknown[];
          const get = (candidates: string[]): string => {
            for (const cand of candidates) {
              const idx = headers.findIndex((h) => h.includes(cand));
              if (idx !== -1 && row[idx] !== undefined && row[idx] !== null) {
                return String(row[idx]).trim();
              }
            }
            return "";
          };
          return {
            date_disclosed: get(["date disclosed", "date_disclosed", "date"]),
            month: get(["month", "incident_month"]),
            organization: get(["organization", "company", "victim"]),
            country: get(["country", "country_name", "country_code"]),
            sector: get(["sector", "industry"]),
            attack_vector: get(["attack vector", "attack_vector", "type"]),
            origin: get(["origin"]),
            tech_affected: get(["tech / system", "tech_affected", "tech"]),
            people_count: get(["people / impact count", "people_affected", "impact count"]),
            impact_detail: get(["impact detail"]),
            evidence_level: get(["evidence level", "evidence_level"]),
            outage_status: get(["outage / status", "recovery_status"]),
            summary: get(["summary", "description"]),
            source: get(["source", "publisher"]),
            source_url: get(["source url", "source_url", "url", "link"]),
          };
        });

      const res = await fetch("/api/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows: mapped, filename: file.name }),
      });
      const json = await res.json();
      if (!res.ok) {
        setImportNotice(`Import failed: ${json.error || res.statusText}`);
      } else {
        setImportNotice(
          `Imported ${file.name}: ${json.inserted} inserted, ${json.merged} merged, ${json.skipped} skipped.`
        );
        router.refresh();
      }
    } catch (err) {
      setImportNotice(
        `Import error: ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  return (
    <div className="space-y-5">
      {/* Multi-filter bar */}
      <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search organization, threat actor, tech stack, or summary..."
              className="w-full rounded-lg border border-slate-700/80 bg-slate-950/70 py-2 pl-9 pr-3 text-sm text-slate-100 placeholder-slate-500 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-700/80 bg-slate-950 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode("table")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium ${
                  viewMode === "table"
                    ? "bg-slate-800 text-cyan-300"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Table2 className="h-3.5 w-3.5" />
                Table
              </button>
              <button
                type="button"
                onClick={() => setViewMode("timeline")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium ${
                  viewMode === "timeline"
                    ? "bg-slate-800 text-cyan-300"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <List className="h-3.5 w-3.5" />
                Timeline
              </button>
            </div>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredAndSorted.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5 text-cyan-400" />
              Export CSV ({filteredAndSorted.length})
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleFileUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={importing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-2 text-xs font-medium text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" />
              {importing ? "Importing..." : "Import XLSX / CSV"}
            </button>
          </div>
        </div>

        {importNotice && (
          <div className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-200">
            {importNotice}
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-8">
          <select
            aria-label="Filter by month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="rounded-lg border border-slate-700/80 bg-slate-950/70 px-2.5 py-2 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
          >
            <option value="">All 2026 Months</option>
            {MONTH_OPTIONS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by attack vector"
            value={vector}
            onChange={(e) => setVector(e.target.value)}
            className="rounded-lg border border-slate-700/80 bg-slate-950/70 px-2.5 py-2 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
          >
            <option value="">All Vectors</option>
            {filterOptions.vectors.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by tech affected"
            value={tech}
            onChange={(e) => setTech(e.target.value)}
            className="rounded-lg border border-slate-700/80 bg-slate-950/70 px-2.5 py-2 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
          >
            <option value="">All Tech</option>
            {filterOptions.techs.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by country"
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            className="rounded-lg border border-slate-700/80 bg-slate-950/70 px-2.5 py-2 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
          >
            <option value="">All Countries</option>
            {filterOptions.countries.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name ? `${c.name} (${c.code})` : c.code}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by sector"
            value={sector}
            onChange={(e) => setSector(e.target.value)}
            className="rounded-lg border border-slate-700/80 bg-slate-950/70 px-2.5 py-2 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
          >
            <option value="">All Sectors</option>
            {filterOptions.sectors.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by origin"
            value={origin}
            onChange={(e) => setOrigin(e.target.value)}
            className="rounded-lg border border-slate-700/80 bg-slate-950/70 px-2.5 py-2 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
          >
            <option value="">All Origins</option>
            <option value="direct">Direct</option>
            <option value="supplier">Supplier</option>
            <option value="fourth_party">Fourth Party</option>
            <option value="operational_error">Operational Error</option>
            <option value="unknown">Unknown</option>
          </select>

          <select
            aria-label="Filter by evidence level"
            value={evidence}
            onChange={(e) => setEvidence(e.target.value)}
            className="rounded-lg border border-slate-700/80 bg-slate-950/70 px-2.5 py-2 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
          >
            <option value="">All Evidence</option>
            <option value="confirmed">Confirmed</option>
            <option value="regulatory_filing">Regulatory Filing</option>
            <option value="reported_news">Reported News</option>
          </select>

          <select
            aria-label="Sort order"
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value as SortOption)}
            className="rounded-lg border border-slate-700/80 bg-slate-950/70 px-2.5 py-2 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
          >
            <option value="newest">Newest First</option>
            <option value="oldest">Oldest First</option>
            <option value="people">Highest People Affected</option>
            <option value="confidence">Highest Confidence</option>
          </select>
        </div>

        {hasFilters && (
          <div className="flex items-center justify-between pt-1 text-xs text-slate-400">
            <span>
              Showing <strong className="text-slate-200">{filteredAndSorted.length}</strong>{" "}
              of {initialIncidents.length} 2026 incidents
            </span>
            <button
              type="button"
              onClick={clearAllFilters}
              className="inline-flex items-center gap-1 text-cyan-400 hover:text-cyan-300"
            >
              <X className="h-3.5 w-3.5" />
              Reset all filters
            </button>
          </div>
        )}
      </div>

      {/* Table or Chronological Timeline View */}
      {viewMode === "table" ? (
        <IncidentTable
          incidents={visibleItems}
          totalUnfilteredCount={initialIncidents.length}
          supabaseConfigured={supabaseConfigured}
          onSelectIncident={setSelectedIncident}
        />
      ) : groupedByMonth.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-8 text-center text-sm text-slate-400">
          No incidents match the selected archive filters.
        </div>
      ) : (
        <div className="space-y-6">
          {groupedByMonth.map(([ym, items]) => (
            <div key={ym} className="space-y-3">
              <div className="flex items-center gap-2 border-b border-slate-800 pb-2">
                <Calendar className="h-4 w-4 text-cyan-400" />
                <h2 className="text-base font-semibold text-slate-100">
                  {formatMonthHeading(ym)}
                </h2>
                <span className="rounded-full bg-slate-800 px-2 py-0.5 font-mono text-xs text-slate-300 tabular-nums">
                  {items.length}
                </span>
              </div>

              <div className="space-y-2.5 border-l border-slate-800 pl-4">
                {items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedIncident(item)}
                    className="block w-full rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-left transition-colors hover:border-cyan-500/40 hover:bg-slate-800/60"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs text-cyan-400 tabular-nums">
                          {item.date_disclosed}
                        </span>
                        <span className="text-sm font-semibold text-slate-100">
                          {item.organization}
                        </span>
                        {item.country_code && (
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-300">
                            {item.country_code}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
                          {item.attack_vector || item.incident_type || "Other"}
                        </span>
                        <EvidenceBadge level={item.evidence_level} />
                      </div>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-slate-300 line-clamp-2">
                      {item.summary}
                    </p>
                    {(item.tech_affected ?? []).length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {(item.tech_affected ?? []).map((t) => (
                          <span
                            key={t}
                            className="rounded border border-cyan-500/20 bg-cyan-500/10 px-2 py-0.5 font-mono text-[11px] text-cyan-300"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    )}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {visibleLimit < filteredAndSorted.length && (
        <div className="flex justify-center pt-2">
          <button
            type="button"
            onClick={() => setVisibleLimit((prev) => prev + 50)}
            className="rounded-lg border border-slate-700 bg-slate-900 px-5 py-2.5 text-sm font-medium text-slate-200 hover:border-cyan-500/50 hover:bg-slate-800"
          >
            Load More ({filteredAndSorted.length - visibleLimit} remaining)
          </button>
        </div>
      )}

      <IncidentModal
        incident={selectedIncident}
        onClose={() => setSelectedIncident(null)}
      />
    </div>
  );
}
