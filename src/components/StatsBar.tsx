"use client";

import { Clock, Globe2, ShieldAlert, TrendingUp } from "lucide-react";
import type { Incident, IngestionRun } from "@/types/incident";

interface StatsBarProps {
  incidents: Incident[];
  latestRun: IngestionRun | null;
}

function formatRelativeTime(isoDate: string | null | undefined): string {
  if (!isoDate) return "Never";
  const diffMs = Date.now() - new Date(isoDate).getTime();
  if (Number.isNaN(diffMs) || diffMs < 0) return "Just now";
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function getRunStatusDot(run: IngestionRun | null): {
  dotClass: string;
  label: string;
} {
  if (!run) {
    return { dotClass: "bg-slate-500", label: "No runs recorded" };
  }
  if (run.status === "success") {
    return { dotClass: "bg-emerald-400", label: "Healthy (success)" };
  }
  if (run.status === "running") {
    return { dotClass: "bg-amber-400 animate-pulse", label: "Running now" };
  }
  if (run.status === "partial") {
    return { dotClass: "bg-amber-400", label: "Partial (check logs)" };
  }
  return { dotClass: "bg-rose-500", label: "Failed" };
}

export function StatsBar({ incidents, latestRun }: StatsBarProps) {
  const totalIncidents = incidents.length;

  const countriesCovered = new Set(
    incidents
      .map((i) => i.country_code?.toUpperCase())
      .filter((c): c is string => Boolean(c))
  ).size;

  const oneDayAgo = Date.now() - 24 * 60 * 60 * 1000;
  const addedLast24h = incidents.filter(
    (i) => new Date(i.created_at).getTime() >= oneDayAgo
  ).length;

  const runTimestamp = latestRun?.finished_at || latestRun?.started_at;
  const statusInfo = getRunStatusDot(latestRun);

  const cards = [
    {
      label: "Total Incidents Tracked",
      value: totalIncidents.toLocaleString(),
      subtext: "Deduplicated 2026 disclosures",
      icon: ShieldAlert,
      accent: "text-cyan-400 bg-cyan-500/10 border-cyan-500/20",
    },
    {
      label: "Countries Covered",
      value: countriesCovered.toLocaleString(),
      subtext: "Distinct affected jurisdictions",
      icon: Globe2,
      accent: "text-indigo-400 bg-indigo-500/10 border-indigo-500/20",
    },
    {
      label: "Added in Last 24h",
      value: addedLast24h.toLocaleString(),
      subtext: "New incidents ingested today",
      icon: TrendingUp,
      accent: "text-emerald-400 bg-emerald-500/10 border-emerald-500/20",
    },
    {
      label: "Last Automation Run",
      value: formatRelativeTime(runTimestamp),
      subtext: statusInfo.label,
      icon: Clock,
      accent: "text-amber-400 bg-amber-500/10 border-amber-500/20",
      statusDot: statusInfo.dotClass,
    },
  ];

  return (
    <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <div
            key={card.label}
            className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 shadow-sm transition-colors hover:border-slate-700"
          >
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
                  {card.label}
                </p>
                <div className="mt-2 flex items-center gap-2">
                  {card.statusDot && (
                    <span
                      className={`h-2.5 w-2.5 rounded-full ${card.statusDot}`}
                      aria-hidden="true"
                    />
                  )}
                  <p className="text-2xl font-semibold tracking-tight text-slate-100 tabular-nums">
                    {card.value}
                  </p>
                </div>
                <p className="mt-1 text-xs text-slate-400">{card.subtext}</p>
              </div>
              <div className={`rounded-lg border p-2 ${card.accent}`}>
                <Icon className="h-4 w-4" />
              </div>
            </div>
          </div>
        );
      })}
    </section>
  );
}
