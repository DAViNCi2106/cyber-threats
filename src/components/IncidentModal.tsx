"use client";

import { useEffect } from "react";
import {
  AlertCircle,
  Cpu,
  ExternalLink,
  Globe,
  ShieldCheck,
  X,
} from "lucide-react";
import { EvidenceBadge } from "@/components/IncidentTable";
import type { Incident } from "@/types/incident";

interface IncidentModalProps {
  incident: Incident | null;
  onClose: () => void;
}

function formatFinancialLoss(
  amount: number | null,
  currency: string | null
): string {
  if (amount === null || amount === undefined) return "Not stated";
  const cur = currency || "USD";
  return `${cur} ${amount.toLocaleString()}`;
}

export function IncidentModal({ incident, onClose }: IncidentModalProps) {
  useEffect(() => {
    if (!incident) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [incident, onClose]);

  if (!incident) return null;

  const techList = incident.tech_affected ?? [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="incident-modal-title"
    >
      <div
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-700/80 bg-[#0b1120] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <EvidenceBadge level={incident.evidence_level} />
              <span className="rounded-md border border-slate-700 bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
                {incident.attack_vector || incident.incident_type || "Other"}
              </span>
              {incident.is_backfill && (
                <span className="rounded-md border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-medium text-indigo-300">
                  2026 Archive
                </span>
              )}
              <span className="font-mono text-xs text-cyan-400">
                {incident.confidence_score}% confidence
              </span>
            </div>
            <h2
              id="incident-modal-title"
              className="mt-2 text-xl font-semibold text-slate-100"
            >
              {incident.organization}
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Disclosed{" "}
              <span className="font-mono text-slate-300">
                {incident.date_disclosed}
              </span>
              {incident.date_occurred && (
                <>
                  {" · Occurred "}
                  <span className="font-mono text-slate-300">
                    {incident.date_occurred}
                  </span>
                </>
              )}
              {incident.country_name || incident.country_code
                ? ` · ${incident.country_name || incident.country_code}`
                : ""}
              {incident.sector ? ` · ${incident.sector}` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg border border-slate-800 bg-slate-900 p-1.5 text-slate-400 hover:border-slate-700 hover:text-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 space-y-5">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Incident Summary
            </h3>
            <p className="mt-2 rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-sm leading-relaxed text-slate-200">
              {incident.summary}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-3">
              <p className="text-[11px] uppercase tracking-wider text-slate-400">
                People Affected
              </p>
              <p className="mt-1 font-mono text-sm font-semibold text-slate-100 tabular-nums">
                {incident.people_affected !== null
                  ? incident.people_affected.toLocaleString()
                  : "Undisclosed"}
              </p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-3">
              <p className="text-[11px] uppercase tracking-wider text-slate-400">
                Records Affected
              </p>
              <p className="mt-1 font-mono text-sm font-semibold text-slate-100 tabular-nums">
                {incident.records_affected !== null
                  ? incident.records_affected.toLocaleString()
                  : "Undisclosed"}
              </p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-3">
              <p className="text-[11px] uppercase tracking-wider text-slate-400">
                Financial Loss
              </p>
              <p className="mt-1 font-mono text-sm font-semibold text-slate-100 tabular-nums">
                {formatFinancialLoss(
                  incident.financial_loss_amount,
                  incident.financial_loss_currency
                )}
              </p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-3">
              <p className="text-[11px] uppercase tracking-wider text-slate-400">
                Origin
              </p>
              <p className="mt-1 text-sm font-medium capitalize text-slate-100">
                {(incident.origin || "unknown").replaceAll("_", " ")}
              </p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-3">
              <p className="text-[11px] uppercase tracking-wider text-slate-400">
                Attribution
              </p>
              <p className="mt-1 text-sm font-medium text-slate-100">
                {incident.attribution_group || "Unattributed"}
              </p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-3">
              <p className="text-[11px] uppercase tracking-wider text-slate-400">
                Outage / Recovery
              </p>
              <p className="mt-1 text-sm font-medium capitalize text-slate-100">
                {incident.outage_reported === true
                  ? "Outage reported"
                  : incident.outage_reported === false
                    ? "No outage"
                    : "Unstated"}
                {incident.recovery_status &&
                incident.recovery_status !== "not_stated"
                  ? ` · ${incident.recovery_status}`
                  : ""}
              </p>
            </div>
          </div>

          {techList.length > 0 && (
            <div>
              <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                <Cpu className="h-3.5 w-3.5" />
                <span>Technologies &amp; Platforms Affected</span>
              </h3>
              <div className="mt-2 flex flex-wrap gap-2">
                {techList.map((tech) => (
                  <span
                    key={tech}
                    className="rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 font-mono text-xs text-cyan-300"
                  >
                    {tech}
                  </span>
                ))}
              </div>
            </div>
          )}

          {incident.unknowns && (
            <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-4">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-amber-300">
                <AlertCircle className="h-3.5 w-3.5" />
                <span>What Is Still Unknown</span>
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-amber-100/90 whitespace-pre-line">
                {incident.unknowns}
              </p>
            </div>
          )}

          <div>
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <Globe className="h-3.5 w-3.5" />
              <span>Linked Source Articles ({incident.sources?.length ?? 0})</span>
            </h3>
            <div className="mt-2 space-y-2">
              {(incident.sources ?? []).map((src, idx) => (
                <a
                  key={`${src.url}-${idx}`}
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-start justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-3 transition-colors hover:border-cyan-500/40 hover:bg-slate-800/70"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-100 line-clamp-2">
                      {src.title}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                      <span className="font-medium text-slate-300">
                        {src.publisher}
                      </span>
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] uppercase text-cyan-300">
                        {src.lang}
                      </span>
                      {src.published_at && (
                        <span className="font-mono text-[11px] text-slate-500">
                          {new Date(src.published_at).toLocaleString()}
                        </span>
                      )}
                    </div>
                  </div>
                  <ExternalLink className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                </a>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Deduplication &amp; Pipeline Metadata</span>
            </h3>
            <dl className="mt-2 grid grid-cols-1 gap-2 font-mono text-xs sm:grid-cols-2">
              <div>
                <dt className="text-slate-500">dedupe_key</dt>
                <dd className="text-slate-300 break-all">{incident.dedupe_key}</dd>
              </div>
              <div>
                <dt className="text-slate-500">normalized_org</dt>
                <dd className="text-slate-300 break-all">
                  {incident.normalized_org}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">created_at</dt>
                <dd className="text-slate-300">
                  {new Date(incident.created_at).toISOString()}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">updated_at</dt>
                <dd className="text-slate-300">
                  {new Date(incident.updated_at).toISOString()}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </div>
    </div>
  );
}
