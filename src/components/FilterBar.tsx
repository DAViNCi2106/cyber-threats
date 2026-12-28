"use client";

import { Search, X } from "lucide-react";

export interface FilterState {
  search: string;
  country: string;
  incidentType: string;
  evidenceLevel: string;
}

interface FilterBarProps {
  filters: FilterState;
  onChange: (next: FilterState) => void;
  countries: Array<{ code: string; name: string }>;
  incidentTypes: string[];
}

export function FilterBar({
  filters,
  onChange,
  countries,
  incidentTypes,
}: FilterBarProps) {
  const hasActiveFilters =
    filters.search !== "" ||
    filters.country !== "" ||
    filters.incidentType !== "" ||
    filters.evidenceLevel !== "";

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4 lg:flex-row lg:items-center">
      <div className="relative flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
        <input
          type="text"
          value={filters.search}
          onChange={(e) => onChange({ ...filters, search: e.target.value })}
          placeholder="Search organization, sector, or summary..."
          className="w-full rounded-lg border border-slate-700/80 bg-slate-950/70 py-2 pl-9 pr-3 text-sm text-slate-100 placeholder-slate-500 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500"
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:flex lg:items-center">
        <select
          aria-label="Filter by country"
          value={filters.country}
          onChange={(e) => onChange({ ...filters, country: e.target.value })}
          className="rounded-lg border border-slate-700/80 bg-slate-950/70 px-3 py-2 text-sm text-slate-200 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500"
        >
          <option value="">All Countries</option>
          {countries.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name ? `${c.name} (${c.code})` : c.code}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by incident type"
          value={filters.incidentType}
          onChange={(e) =>
            onChange({ ...filters, incidentType: e.target.value })
          }
          className="rounded-lg border border-slate-700/80 bg-slate-950/70 px-3 py-2 text-sm text-slate-200 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500"
        >
          <option value="">All Types</option>
          {incidentTypes.map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by evidence level"
          value={filters.evidenceLevel}
          onChange={(e) =>
            onChange({ ...filters, evidenceLevel: e.target.value })
          }
          className="rounded-lg border border-slate-700/80 bg-slate-950/70 px-3 py-2 text-sm text-slate-200 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500"
        >
          <option value="">All Evidence Levels</option>
          <option value="confirmed">Confirmed</option>
          <option value="regulatory_filing">Regulatory Filing</option>
          <option value="reported_news">Reported News</option>
        </select>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={() =>
              onChange({
                search: "",
                country: "",
                incidentType: "",
                evidenceLevel: "",
              })
            }
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-700 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
            Clear
          </button>
        )}
      </div>
    </div>
  );
}
