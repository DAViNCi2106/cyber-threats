"use client";

import { Fragment, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Terminal,
  XCircle,
} from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import type {
  IngestionRun,
  IngestionStatus,
  MonthlyArchiveCount,
} from "@/types/incident";

interface HealthPanelProps {
  initialRuns: IngestionRun[];
  monthlyCounts: MonthlyArchiveCount[];
  supabaseConfigured: boolean;
}

const MONTHS_2026 = [
  { key: "2026-01", label: "Jan" },
  { key: "2026-02", label: "Feb" },
  { key: "2026-03", label: "Mar" },
  { key: "2026-04", label: "Apr" },
  { key: "2026-05", label: "May" },
  { key: "2026-06", label: "Jun" },
  { key: "2026-07", label: "Jul" },
  { key: "2026-08", label: "Aug" },
  { key: "2026-09", label: "Sep" },
  { key: "2026-10", label: "Oct" },
  { key: "2026-11", label: "Nov" },
  { key: "2026-12", label: "Dec" },
];

function StatusBadge({ status }: { status: IngestionStatus }) {
  const map: Record<
    IngestionStatus,
    { label: string; cls: string; icon: typeof CheckCircle2 }
  > = {
    success: {
      label: "Success",
      cls: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
      icon: CheckCircle2,
    },
    running: {
      label: "Running",
      cls: "border-cyan-500/30 bg-cyan-500/10 text-cyan-300 animate-pulse",
      icon: Clock,
    },
    partial: {
      label: "Partial",
      cls: "border-amber-500/30 bg-amber-500/10 text-amber-300",
      icon: AlertTriangle,
    },
    failed: {
      label: "Failed",
      cls: "border-rose-500/30 bg-rose-500/10 text-rose-300",
      icon: XCircle,
    },
  };
  const cfg = map[status] ?? map.failed;
  const Icon = cfg.icon;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${cfg.cls}`}
    >
      <Icon className="h-3.5 w-3.5" />
      {cfg.label}
    </span>
  );
}

function formatDuration(startedAt: string, finishedAt: string | null): string {
  if (!finishedAt) return "In progress";
  const ms = new Date(finishedAt).getTime() - new Date(startedAt).getTime();
  if (Number.isNaN(ms) || ms < 0) return "—";
  const secs = Math.round(ms / 1000);
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return `${mins}m ${rem}s`;
}

export function HealthPanel({
  initialRuns,
  monthlyCounts,
  supabaseConfigured,
}: HealthPanelProps) {
  const [runs, setRuns] = useState<IngestionRun[]>(initialRuns);
  const [expandedRunIds, setExpandedRunIds] = useState<Record<string, boolean>>(
    {}
  );

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;

    const channel = supabase
      .channel("cyberwatch-health-runs")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "ingestion_runs" },
        (payload) => {
          const inserted = payload.new as IngestionRun;
          setRuns((prev) => {
            if (prev.some((r) => r.id === inserted.id)) return prev;
            return [inserted, ...prev].slice(0, 25);
          });
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "ingestion_runs" },
        (payload) => {
          const updated = payload.new as IngestionRun;
          setRuns((prev) =>
            prev.map((r) => (r.id === updated.id ? updated : r))
          );
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  function toggleLog(id: string) {
    setExpandedRunIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  const checklistItems = [
    {
      title: "Supabase Schema & Realtime",
      detail:
        "Run /supabase/schema.sql in Supabase SQL Editor (enables pg_trgm, RLS, and Realtime for incidents + ingestion_runs).",
      done: supabaseConfigured && runs.length > 0,
    },
    {
      title: "Frontend Environment (.env.local)",
      detail:
        "NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY configured.",
      done: supabaseConfigured,
    },
    {
      title: "Collector Environment (.env / GitHub Secrets)",
      detail:
        "GEMINI_API_KEY, SUPABASE_URL, and SUPABASE_SERVICE_KEY added for collector/collector.py & .github/workflows/ingest.yml.",
      done: runs.length > 0,
    },
  ];

  const monthMap = new Map<string, MonthlyArchiveCount>();
  let maxMonthCount = 1;
  for (const row of monthlyCounts) {
    monthMap.set(row.incident_month, row);
    if (row.total_incidents > maxMonthCount) {
      maxMonthCount = row.total_incidents;
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
              Data Coverage by Month (2026)
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Spot which months of 2026 have data vs. which months need
              backfilling with <code className="text-cyan-300">backfill_2026.py</code>
            </p>
          </div>
          <span className="font-mono text-xs text-slate-400">
            {monthlyCounts.length}/12 months populated
          </span>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2.5 sm:grid-cols-6 lg:grid-cols-12">
          {MONTHS_2026.map((m) => {
            const count = monthMap.get(m.key)?.total_incidents ?? 0;
            const pct = count > 0 ? Math.max(12, Math.round((count / maxMonthCount) * 100)) : 0;
            return (
              <div
                key={m.key}
                className="flex flex-col justify-between rounded-lg border border-slate-800 bg-slate-950/60 p-2.5"
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-slate-400">{m.label}</span>
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      count > 0 ? "text-emerald-400" : "text-slate-600"
                    }`}
                  >
                    {count}
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full rounded-full ${
                      count > 0 ? "bg-cyan-400" : "bg-transparent"
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
          Pipeline Verification Checklist
        </h2>
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
          {checklistItems.map((item) => (
            <div
              key={item.title}
              className="rounded-lg border border-slate-800 bg-slate-950/60 p-3.5"
            >
              <div className="flex items-center gap-2">
                {item.done ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                ) : (
                  <Clock className="h-4 w-4 shrink-0 text-amber-400" />
                )}
                <span className="text-sm font-medium text-slate-100">
                  {item.title}
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                {item.detail}
              </p>
            </div>
          ))}
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3.5">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Recent Ingestion Runs
            </h2>
            <p className="text-xs text-slate-400">
              Last 25 automated runs logged by collector.py (updates in real time)
            </p>
          </div>
          <span className="font-mono text-xs text-slate-400 tabular-nums">
            {runs.length} runs
          </span>
        </div>

        {runs.length === 0 ? (
          <div className="p-10 text-center">
            <Terminal className="mx-auto h-8 w-8 text-slate-500" />
            <p className="mt-3 text-sm font-medium text-slate-200">
              No ingestion runs recorded yet
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Run <code className="text-cyan-300">python collector/collector.py</code>{" "}
              or trigger the GitHub Actions workflow to see health metrics here.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-800 text-left text-sm">
              <thead className="bg-slate-950/70 text-xs font-medium uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-4 py-3">Start Time</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Duration</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Feeds</th>
                  <th className="px-4 py-3 text-right">Fetched</th>
                  <th className="px-4 py-3 text-right">New</th>
                  <th className="px-4 py-3 text-right">Inserted</th>
                  <th className="px-4 py-3 text-right">Merged</th>
                  <th className="px-4 py-3 text-right">Skipped</th>
                  <th className="px-4 py-3">Error Log</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {runs.map((run) => {
                  const hasErrors = Boolean(run.error_log);
                  const isExpanded = Boolean(expandedRunIds[run.id]);
                  return (
                    <Fragment key={run.id}>
                      <tr className="transition-colors hover:bg-slate-800/40">
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-300 tabular-nums">
                          {new Date(run.started_at).toLocaleString()}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <span className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 font-mono text-[10px] uppercase text-slate-300">
                            {run.run_type || "live"}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-300 tabular-nums">
                          {formatDuration(run.started_at, run.finished_at)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <StatusBadge status={run.status} />
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs text-slate-300 tabular-nums">
                          {run.feeds_checked}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs text-slate-300 tabular-nums">
                          {run.articles_fetched}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs text-slate-300 tabular-nums">
                          {run.articles_new}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs text-emerald-400 tabular-nums">
                          {run.incidents_inserted}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs text-cyan-400 tabular-nums">
                          {run.incidents_merged}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs text-slate-400 tabular-nums">
                          {run.articles_skipped}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs">
                          {hasErrors ? (
                            <button
                              type="button"
                              onClick={() => toggleLog(run.id)}
                              className="inline-flex items-center gap-1 rounded border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-xs text-rose-300 hover:bg-rose-500/20"
                            >
                              {isExpanded ? (
                                <ChevronDown className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5" />
                              )}
                              View Log
                            </button>
                          ) : (
                            <span className="text-slate-500">None</span>
                          )}
                        </td>
                      </tr>
                      {hasErrors && isExpanded && (
                        <tr key={`${run.id}-log`} className="bg-slate-950/80">
                          <td colSpan={11} className="px-4 py-3">
                            <pre className="max-h-48 overflow-auto rounded-lg border border-rose-500/20 bg-black/50 p-3 font-mono text-xs text-rose-200 whitespace-pre-wrap">
                              {run.error_log}
                            </pre>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
