export type EvidenceLevel = "confirmed" | "regulatory_filing" | "reported_news";

export type IncidentType =
  | "Ransomware"
  | "Data Breach"
  | "Exploit"
  | "DDoS"
  | "Cyberattack"
  | "Other";

export type OriginType =
  | "direct"
  | "supplier"
  | "fourth_party"
  | "operational_error"
  | "unknown";

export type RecoveryStatus = "ongoing" | "recovered" | "partial" | "not_stated";

export interface IncidentSource {
  title: string;
  url: string;
  publisher: string;
  lang: string;
  published_at: string;
}

export interface Incident {
  id: string;
  dedupe_key: string;
  organization: string;
  normalized_org: string;
  country_code: string | null;
  country_name: string | null;
  sector: string | null;
  incident_type: string | null;
  date_disclosed: string;
  incident_month: string | null;
  date_occurred: string | null;
  attack_vector: string | null;
  tech_affected: string[] | null;
  origin: OriginType | string | null;
  financial_loss_amount: number | null;
  financial_loss_currency: string | null;
  outage_reported: boolean | null;
  recovery_status: RecoveryStatus | string | null;
  unknowns: string | null;
  attribution_group: string | null;
  is_backfill: boolean | null;
  people_affected: number | null;
  records_affected: number | null;
  summary: string;
  evidence_level: EvidenceLevel;
  confidence_score: number;
  sources: IncidentSource[];
  created_at: string;
  updated_at: string;
}

export interface MonthlyArchiveCount {
  incident_month: string;
  total_incidents: number;
  confirmed_count: number;
  countries_count: number;
}

export type IngestionStatus = "running" | "success" | "partial" | "failed";

export interface IngestionRun {
  id: string;
  started_at: string;
  finished_at: string | null;
  status: IngestionStatus;
  run_type?: "live" | "backfill" | "csv_import" | string | null;
  feeds_checked: number;
  articles_fetched: number;
  articles_new: number;
  incidents_inserted: number;
  incidents_merged: number;
  articles_skipped: number;
  error_log: string | null;
}
