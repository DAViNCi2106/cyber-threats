"use client";

import Link from "next/link";
import { Activity, ArrowRight, Calendar, Radio } from "lucide-react";
import type { MonthlyArchiveCount } from "@/types/incident";

interface HeroArchivePanelProps {
  monthlyCounts: MonthlyArchiveCount[];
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

const QUICK_CHIPS = [
  { label: "Ransomware", href: "/archive?vector=Ransomware" },
  { label: "Data Breach", href: "/archive?vector=Data+Breach" },
  { label: "Supply Chain", href: "/archive?vector=Supply+Chain" },
  { label: "Cloud / SaaS", href: "/archive?tech=SaaS" },
  { label: "Web / API", href: "/archive?vector=API+%2F+Cloud+Misconfig" },
  { label: "Crypto / DeFi", href: "/archive?vector=Smart+Contract+%2F+DeFi+Exploit" },
  { label: "Zero-Day", href: "/archive?vector=Zero-Day+%2F+Vulnerability" },
];

export function HeroArchivePanel({ monthlyCounts }: HeroArchivePanelProps) {
  const countMap = new Map<string, MonthlyArchiveCount>();
  for (const row of monthlyCounts) {
    if (row.incident_month) {
      countMap.set(row.incident_month, row);
    }
  }

  return (
    <section className="relative overflow-hidden rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900/90 via-[#0b1222] to-slate-950 p-6 shadow-lg sm:p-8">
      <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
        <div className="max-w-3xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-xs font-medium text-cyan-300">
            <Calendar className="h-3.5 w-3.5" />
            <span>Full-Year 2026 Threat Intelligence</span>
          </div>
          <h1 className="mt-3 text-2xl font-semibold tracking-tight text-slate-100 sm:text-3xl">
            CyberWatch 2026 — Global Cyber Threat &amp; Breach Archive
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">
            Real-time 30-minute ingestion combined with a full chronological
            2026 archive of deduplicated ransomware attacks, data breaches,
            supply-chain compromises, and zero-day exploits worldwide.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Link
            href="/archive"
            className="inline-flex items-center gap-2 rounded-lg bg-cyan-500 px-4 py-2.5 text-sm font-semibold text-slate-950 shadow-sm transition-colors hover:bg-cyan-400"
          >
            <span>Browse Full 2026 Timeline</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
          <a
            href="#live-feed"
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm font-medium text-slate-200 transition-colors hover:border-slate-600 hover:bg-slate-800"
          >
            <Radio className="h-4 w-4 text-emerald-400" />
            <span>Live Feed</span>
          </a>
          <Link
            href="/health"
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm font-medium text-slate-200 transition-colors hover:border-slate-600 hover:bg-slate-800"
          >
            <Activity className="h-4 w-4 text-cyan-400" />
            <span>Automation Health</span>
          </Link>
        </div>
      </div>

      <div className="mt-6 border-t border-slate-800/80 pt-5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Explore 2026 Archive by Month
          </h2>
          <span className="text-xs text-slate-500">
            Click any month to open filtered timeline
          </span>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-12">
          {MONTHS_2026.map((m) => {
            const stats = countMap.get(m.key);
            const total = stats?.total_incidents ?? 0;
            return (
              <Link
                key={m.key}
                href={`/archive?month=${m.key}`}
                className={`group rounded-lg border p-2.5 text-center transition-colors ${
                  total > 0
                    ? "border-slate-700/80 bg-slate-900/80 hover:border-cyan-500/60 hover:bg-slate-800/80"
                    : "border-slate-800/70 bg-slate-950/50 text-slate-500 hover:border-slate-700"
                }`}
              >
                <div className="text-[11px] font-medium text-slate-400 group-hover:text-cyan-300">
                  {m.label}
                </div>
                <div
                  className={`mt-1 font-mono text-base font-semibold tabular-nums ${
                    total > 0 ? "text-slate-100" : "text-slate-600"
                  }`}
                >
                  {total}
                </div>
              </Link>
            );
          })}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-400">
            Quick Vectors &amp; Tech:
          </span>
          {QUICK_CHIPS.map((chip) => (
            <Link
              key={chip.label}
              href={chip.href}
              className="rounded-full border border-slate-700/80 bg-slate-900/70 px-3 py-1 text-xs font-medium text-slate-300 transition-colors hover:border-cyan-500/50 hover:bg-cyan-500/10 hover:text-cyan-300"
            >
              {chip.label}
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
