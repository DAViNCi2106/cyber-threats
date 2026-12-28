"use client";

import { useEffect, useMemo, useState } from "react";
import { FilterBar, type FilterState } from "@/components/FilterBar";
import { IncidentModal } from "@/components/IncidentModal";
import { IncidentTable } from "@/components/IncidentTable";
import { StatsBar } from "@/components/StatsBar";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import type { Incident, IngestionRun } from "@/types/incident";

interface LiveIncidentsDashboardProps {
  initialIncidents: Incident[];
  initialLatestRun: IngestionRun | null;
  supabaseConfigured: boolean;
}

export function LiveIncidentsDashboard({
  initialIncidents,
  initialLatestRun,
  supabaseConfigured,
}: LiveIncidentsDashboardProps) {
  const [incidents, setIncidents] = useState<Incident[]>(initialIncidents);
  const [latestRun, setLatestRun] = useState<IngestionRun | null>(
    initialLatestRun
  );
  const [selectedIncident, setSelectedIncident] = useState<Incident | null>(
    null
  );
  const [filters, setFilters] = useState<FilterState>({
    search: "",
    country: "",
    incidentType: "",
    evidenceLevel: "",
  });

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;

    const channel = supabase
      .channel("cyberwatch-live-feed")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "incidents" },
        (payload) => {
          const inserted = payload.new as Incident;
          setIncidents((prev) => {
            if (prev.some((item) => item.id === inserted.id)) return prev;
            return [inserted, ...prev];
          });
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "incidents" },
        (payload) => {
          const updated = payload.new as Incident;
          setIncidents((prev) =>
            prev.map((item) => (item.id === updated.id ? updated : item))
          );
          setSelectedIncident((curr) =>
            curr?.id === updated.id ? updated : curr
          );
        }
      )
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "incidents" },
        (payload) => {
          const deletedId = (payload.old as { id?: string })?.id;
          if (!deletedId) return;
          setIncidents((prev) => prev.filter((item) => item.id !== deletedId));
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "ingestion_runs" },
        (payload) => {
          if (payload.eventType === "INSERT" || payload.eventType === "UPDATE") {
            setLatestRun(payload.new as IngestionRun);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const countries = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of incidents) {
      if (item.country_code) {
        map.set(
          item.country_code,
          item.country_name || map.get(item.country_code) || ""
        );
      }
    }
    return Array.from(map.entries())
      .map(([code, name]) => ({ code, name }))
      .sort((a, b) => (a.name || a.code).localeCompare(b.name || b.code));
  }, [incidents]);

  const incidentTypes = useMemo(() => {
    const set = new Set<string>();
    for (const item of incidents) {
      if (item.incident_type) set.add(item.incident_type);
    }
    return Array.from(set).sort();
  }, [incidents]);

  const filteredIncidents = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    return incidents.filter((item) => {
      if (filters.country && item.country_code !== filters.country) {
        return false;
      }
      if (filters.incidentType && item.incident_type !== filters.incidentType) {
        return false;
      }
      if (
        filters.evidenceLevel &&
        item.evidence_level !== filters.evidenceLevel
      ) {
        return false;
      }
      if (q) {
        const haystack = [
          item.organization,
          item.sector,
          item.country_name,
          item.summary,
          item.incident_type,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [incidents, filters]);

  return (
    <div className="space-y-6">
      <StatsBar incidents={incidents} latestRun={latestRun} />

      <FilterBar
        filters={filters}
        onChange={setFilters}
        countries={countries}
        incidentTypes={incidentTypes}
      />

      <IncidentTable
        incidents={filteredIncidents}
        totalUnfilteredCount={incidents.length}
        supabaseConfigured={supabaseConfigured}
        onSelectIncident={setSelectedIncident}
      />

      <IncidentModal
        incident={selectedIncident}
        onClose={() => setSelectedIncident(null)}
      />
    </div>
  );
}
