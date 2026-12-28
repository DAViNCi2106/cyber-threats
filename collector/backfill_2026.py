#!/usr/bin/env python3
"""
CyberWatch 2026 Historical Backfill & CSV Importer.

Supports:
1. Multi-month Google News RSS date-window queries across 8 countries
   (USA, Brazil, India, Japan, Germany, France, UK, Australia) for any 2026 month.
2. Importing verified external CSV datasets (--import-csv <path>) directly into
   Supabase with is_backfill=true and full source attribution.
"""

from __future__ import annotations

import argparse
import calendar
import csv
import json
import logging
import os
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional
from urllib.parse import quote_plus

import httpx
from dotenv import load_dotenv
from google import genai
from supabase import Client, create_client

from collector import (
    EVIDENCE_RANK,
    NON_INCIDENT_PATTERN,
    ExtractedIncident,
    FeedSource,
    build_dedupe_key,
    extract_incident_with_gemini,
    fetch_feed_articles,
    merge_into_existing_incident,
    normalize_organization,
    record_seen_url,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
logger = logging.getLogger("cyberwatch-backfill")


def month_date_window(month_str: str) -> tuple[str, str]:
    """Return (start_date, end_date_exclusive) in YYYY-MM-DD for a YYYY-MM month."""
    year_s, mon_s = month_str.split("-")
    year = int(year_s)
    month = int(mon_s)
    start = f"{year:04d}-{month:02d}-01"
    if month == 12:
        end = f"{year + 1:04d}-01-01"
    else:
        _, _ = calendar.monthrange(year, month)
        end = f"{year:04d}-{month + 1:02d}-01"
    return start, end


def build_windowed_google_news_url(
    query: str, start_date: str, end_date: str, hl: str, gl: str, ceid_lang: str
) -> str:
    q = f"{query} after:{start_date} before:{end_date}"
    return (
        f"https://news.google.com/rss/search?"
        f"q={quote_plus(q)}&hl={hl}&gl={gl}&ceid={gl}:{ceid_lang}"
    )


def get_backfill_feeds_for_month(month_str: str) -> list[FeedSource]:
    """Build multi-country Google News RSS feeds for a specific YYYY-MM window."""
    start_date, end_date = month_date_window(month_str)
    queries = [
        # USA
        ("US - data breach", "data breach", "en-US", "US", "en", "US"),
        ("US - ransomware", "ransomware", "en-US", "US", "en", "US"),
        ("US - cyberattack", "cyberattack", "en-US", "US", "en", "US"),
        # Brazil
        ("BR - ataque cibernetico", "ataque cibernético", "pt-BR", "BR", "pt-419", "BR"),
        ("BR - vazamento de dados", "vazamento de dados", "pt-BR", "BR", "pt-419", "BR"),
        # India
        ("IN - data breach", "data breach", "en-IN", "IN", "en", "IN"),
        ("IN - ransomware", "ransomware", "en-IN", "IN", "en", "IN"),
        # Japan
        ("JP - ransomware", "ランサムウェア", "ja", "JP", "ja", "JP"),
        ("JP - data leak", "個人情報漏えい", "ja", "JP", "ja", "JP"),
        # Germany
        ("DE - Cyberangriff", "Cyberangriff", "de", "DE", "de", "DE"),
        ("DE - Ransomware", "Ransomware", "de", "DE", "de", "DE"),
        # France
        ("FR - cyberattaque", "cyberattaque", "fr", "FR", "fr", "FR"),
        ("FR - rancongiciel", "rançongiciel", "fr", "FR", "fr", "FR"),
        # UK
        ("GB - data breach", "data breach", "en-GB", "GB", "en", "GB"),
        ("GB - ransomware", "ransomware", "en-GB", "GB", "en", "GB"),
        # Australia
        ("AU - data breach", "data breach", "en-AU", "AU", "en", "AU"),
        ("AU - cyberattack", "cyberattack", "en-AU", "AU", "en", "AU"),
    ]
    return [
        FeedSource(
            name=f"[{month_str}] {name}",
            url=build_windowed_google_news_url(
                q, start_date, end_date, hl, gl, ceid_lang
            ),
            lang=hl,
            default_country_hint=country,
        )
        for name, q, hl, gl, ceid_lang, country in queries
    ]


def parse_int_or_none(val: Any) -> Optional[int]:
    if val is None:
        return None
    s = str(val).strip().replace(",", "")
    if not s:
        return None
    try:
        return int(float(s))
    except ValueError:
        return None


def parse_float_or_none(val: Any) -> Optional[float]:
    if val is None:
        return None
    s = str(val).strip().replace(",", "").replace("$", "")
    if not s:
        return None
    try:
        return float(s)
    except ValueError:
        return None


def import_csv_dataset(
    csv_path: str, supabase: Optional[Client], dry_run: bool
) -> int:
    """Import an external verified CSV dataset into incidents with is_backfill=True."""
    path = Path(csv_path)
    if not path.exists():
        logger.error("CSV file not found: %s", csv_path)
        return 1

    run_id: Optional[str] = None
    if supabase is not None and not dry_run:
        res = (
            supabase.table("ingestion_runs")
            .insert({"status": "running", "run_type": "csv_import"})
            .execute()
        )
        if res.data:
            run_id = res.data[0]["id"]

    inserted = 0
    merged = 0
    skipped = 0
    errors: list[str] = []

    with path.open("r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        rows = list(reader)

    logger.info("Loaded %d rows from %s", len(rows), csv_path)

    for idx, row in enumerate(rows, start=1):
        norm_row = {k.strip().lower(): (v or "").strip() for k, v in row.items() if k}
        org = (
            norm_row.get("organization")
            or norm_row.get("victim")
            or norm_row.get("company")
            or norm_row.get("entity")
            or ""
        )
        date_disclosed = (
            norm_row.get("date_disclosed")
            or norm_row.get("date")
            or norm_row.get("disclosed_date")
            or norm_row.get("published_at")
            or ""
        )[:10]
        source_url = (
            norm_row.get("source_url")
            or norm_row.get("url")
            or norm_row.get("link")
            or norm_row.get("reference")
            or ""
        )

        if not org or not date_disclosed.startswith("2026-"):
            skipped += 1
            continue

        country_code = (norm_row.get("country_code") or norm_row.get("country") or "")[:2].upper() or None
        country_name = norm_row.get("country_name") or None
        sector = norm_row.get("sector") or norm_row.get("industry") or None
        incident_type = norm_row.get("incident_type") or norm_row.get("type") or "Cyberattack"
        attack_vector = norm_row.get("attack_vector") or incident_type
        summary = (
            norm_row.get("summary")
            or norm_row.get("description")
            or f"Reported {incident_type.lower()} incident affecting {org} disclosed on {date_disclosed}."
        )
        evidence_raw = (norm_row.get("evidence_level") or "reported_news").lower()
        evidence = evidence_raw if evidence_raw in EVIDENCE_RANK else "reported_news"
        confidence = parse_int_or_none(norm_row.get("confidence_score")) or 80
        tech_raw = norm_row.get("tech_affected") or ""
        tech_list = [t.strip() for t in tech_raw.split(",") if t.strip()][:6]

        norm_org = normalize_organization(org)
        dedupe_key = build_dedupe_key(country_code, norm_org, date_disclosed)
        publisher = norm_row.get("publisher") or path.stem

        article_source = {
            "title": norm_row.get("title") or f"{org} — {incident_type} ({date_disclosed})",
            "url": source_url or f"csv://{path.name}#{idx}",
            "publisher": publisher,
            "lang": norm_row.get("lang") or "en",
            "published_at": f"{date_disclosed}T00:00:00+00:00",
        }

        if dry_run:
            logger.info("[DRY-RUN CSV %d/%d] %s | %s", idx, len(rows), date_disclosed, org)
            inserted += 1
            continue

        assert supabase is not None
        try:
            similar_res = supabase.rpc(
                "find_similar_incident",
                {"p_country": country_code, "p_norm_org": norm_org, "p_date": date_disclosed},
            ).execute()
            matched = (similar_res.data or [None])[0]
            if not matched:
                exact_res = (
                    supabase.table("incidents")
                    .select("*")
                    .eq("dedupe_key", dedupe_key)
                    .limit(1)
                    .execute()
                )
                matched = (exact_res.data or [None])[0]

            if matched:
                extracted_stub = ExtractedIncident(
                    is_actual_2026_incident=True,
                    organization=org,
                    country_code=country_code,
                    country_name=country_name,
                    sector=sector,
                    incident_type=incident_type,
                    date_disclosed=date_disclosed,
                    attack_vector=attack_vector,
                    tech_affected=tech_list,
                    origin=norm_row.get("origin") or "unknown",
                    attribution_group=norm_row.get("attribution_group") or None,
                    people_affected=parse_int_or_none(norm_row.get("people_affected")),
                    records_affected=parse_int_or_none(norm_row.get("records_affected")),
                    financial_loss_amount=parse_float_or_none(norm_row.get("financial_loss_amount")),
                    financial_loss_currency=(norm_row.get("financial_loss_currency") or "")[:3].upper() or None,
                    summary=summary,
                    evidence_level=evidence,
                    confidence_score=confidence,
                )
                merge_into_existing_incident(supabase, matched, extracted_stub, article_source)
                merged += 1
            else:
                supabase.table("incidents").insert(
                    {
                        "dedupe_key": dedupe_key,
                        "organization": org,
                        "normalized_org": norm_org,
                        "country_code": country_code,
                        "country_name": country_name,
                        "sector": sector,
                        "incident_type": incident_type,
                        "date_disclosed": date_disclosed,
                        "incident_month": date_disclosed[:7],
                        "date_occurred": (norm_row.get("date_occurred") or "")[:10] or None,
                        "attack_vector": attack_vector,
                        "tech_affected": tech_list,
                        "origin": norm_row.get("origin") or "unknown",
                        "financial_loss_amount": parse_float_or_none(norm_row.get("financial_loss_amount")),
                        "financial_loss_currency": (norm_row.get("financial_loss_currency") or "")[:3].upper() or None,
                        "attribution_group": norm_row.get("attribution_group") or None,
                        "unknowns": norm_row.get("unknowns") or None,
                        "is_backfill": True,
                        "people_affected": parse_int_or_none(norm_row.get("people_affected")),
                        "records_affected": parse_int_or_none(norm_row.get("records_affected")),
                        "summary": summary,
                        "evidence_level": evidence,
                        "confidence_score": confidence,
                        "sources": [article_source],
                    }
                ).execute()
                inserted += 1
        except Exception as exc:
            errors.append(f"Row {idx} ({org}): {exc}")

    if supabase is not None and not dry_run and run_id is not None:
        status = "partial" if errors else "success"
        supabase.table("ingestion_runs").update(
            {
                "finished_at": datetime.now(timezone.utc).isoformat(),
                "status": status,
                "feeds_checked": 1,
                "articles_fetched": len(rows),
                "articles_new": len(rows) - skipped,
                "incidents_inserted": inserted,
                "incidents_merged": merged,
                "articles_skipped": skipped,
                "error_log": "\n".join(errors)[:4000] if errors else None,
            }
        ).eq("id", run_id).execute()

    logger.info("CSV import done: inserted=%d merged=%d skipped=%d errors=%d", inserted, merged, skipped, len(errors))
    return 0


def backfill_months(
    months: list[str],
    max_per_month: int,
    dry_run: bool,
    supabase: Optional[Client],
    gemini_client: genai.Client,
) -> int:
    run_id: Optional[str] = None
    if supabase is not None and not dry_run:
        res = (
            supabase.table("ingestion_runs")
            .insert({"status": "running", "run_type": "backfill"})
            .execute()
        )
        if res.data:
            run_id = res.data[0]["id"]

    feeds_checked = 0
    articles_fetched = 0
    articles_new = 0
    incidents_inserted = 0
    incidents_merged = 0
    articles_skipped = 0
    errors: list[str] = []

    try:
        with httpx.Client(
            timeout=15.0,
            headers={"User-Agent": "CyberWatch2026-Backfill/1.0 (+https://github.com)"},
        ) as http_client:
            for month_str in months:
                logger.info("=== Backfilling month %s (max=%d) ===", month_str, max_per_month)
                feeds = get_backfill_feeds_for_month(month_str)
                month_articles: list[dict[str, Any]] = []
                seen_urls_mem: set[str] = set()

                for feed in feeds:
                    feeds_checked += 1
                    fetched, err = fetch_feed_articles(http_client, feed)
                    if err:
                        errors.append(err)
                        continue
                    for art in fetched:
                        if art["url"] not in seen_urls_mem:
                            seen_urls_mem.add(art["url"])
                            month_articles.append(art)

                articles_fetched += len(month_articles)

                existing_seen: set[str] = set()
                if supabase is not None and month_articles:
                    urls = [a["url"] for a in month_articles]
                    for i in range(0, len(urls), 100):
                        batch = urls[i : i + 100]
                        try:
                            res = (
                                supabase.table("seen_urls")
                                .select("url")
                                .in_("url", batch)
                                .execute()
                            )
                            for r in res.data or []:
                                existing_seen.add(r["url"])
                        except Exception as exc:
                            errors.append(f"seen_urls lookup ({month_str}): {exc}")

                candidates: list[dict[str, Any]] = []
                for art in month_articles:
                    if art["url"] in existing_seen:
                        articles_skipped += 1
                        continue
                    if NON_INCIDENT_PATTERN.search(art["title"]):
                        articles_skipped += 1
                        if supabase is not None and not dry_run:
                            record_seen_url(supabase, art["url"], "filtered_out")
                        continue
                    candidates.append(art)

                articles_new += len(candidates)
                to_process = candidates[:max_per_month]
                logger.info("[%s] Processing %d/%d new articles", month_str, len(to_process), len(candidates))

                for idx, art in enumerate(to_process, start=1):
                    try:
                        extracted = extract_incident_with_gemini(gemini_client, art)
                    except Exception as exc:
                        errors.append(f"Gemini error ({month_str}): {exc}")
                        if supabase is not None and not dry_run:
                            record_seen_url(supabase, art["url"], "error")
                        continue

                    if (
                        not extracted.is_actual_2026_incident
                        or extracted.confidence_score < 70
                        or not extracted.organization
                    ):
                        articles_skipped += 1
                        if supabase is not None and not dry_run:
                            record_seen_url(supabase, art["url"], "filtered_out")
                        continue

                    date_disclosed = extracted.date_disclosed or f"{month_str}-15"
                    if not date_disclosed.startswith("2026-"):
                        articles_skipped += 1
                        if supabase is not None and not dry_run:
                            record_seen_url(supabase, art["url"], "filtered_out")
                        continue

                    country_code = (
                        extracted.country_code.upper()[:2]
                        if extracted.country_code
                        else art.get("country_hint")
                    )
                    norm_org = normalize_organization(extracted.organization)
                    dedupe_key = build_dedupe_key(country_code, norm_org, date_disclosed)
                    article_source = {
                        "title": art["title"],
                        "url": art["url"],
                        "publisher": art["publisher"],
                        "lang": art["lang"],
                        "published_at": art["published_at"],
                    }

                    if dry_run:
                        logger.info(
                            "[DRY-RUN %s %d/%d] %s | %s (%s) | vector=%s | tech=%s",
                            month_str,
                            idx,
                            len(to_process),
                            date_disclosed,
                            extracted.organization,
                            country_code or "??",
                            extracted.attack_vector,
                            extracted.tech_affected,
                        )
                        print(json.dumps({"dedupe_key": dedupe_key, **extracted.model_dump()}, ensure_ascii=False, indent=2))
                        incidents_inserted += 1
                        continue

                    assert supabase is not None
                    try:
                        similar_res = supabase.rpc(
                            "find_similar_incident",
                            {
                                "p_country": country_code,
                                "p_norm_org": norm_org,
                                "p_date": date_disclosed,
                            },
                        ).execute()
                        matched = (similar_res.data or [None])[0]
                        if not matched:
                            exact_res = (
                                supabase.table("incidents")
                                .select("*")
                                .eq("dedupe_key", dedupe_key)
                                .limit(1)
                                .execute()
                            )
                            matched = (exact_res.data or [None])[0]

                        if matched:
                            merge_into_existing_incident(supabase, matched, extracted, article_source)
                            record_seen_url(supabase, art["url"], "merged")
                            incidents_merged += 1
                        else:
                            evidence = (
                                extracted.evidence_level
                                if extracted.evidence_level in EVIDENCE_RANK
                                else "reported_news"
                            )
                            supabase.table("incidents").insert(
                                {
                                    "dedupe_key": dedupe_key,
                                    "organization": extracted.organization,
                                    "normalized_org": norm_org,
                                    "country_code": country_code,
                                    "country_name": extracted.country_name,
                                    "sector": extracted.sector,
                                    "incident_type": extracted.incident_type or "Other",
                                    "date_disclosed": date_disclosed,
                                    "incident_month": date_disclosed[:7],
                                    "date_occurred": extracted.date_occurred,
                                    "attack_vector": extracted.attack_vector or extracted.incident_type or "Other",
                                    "tech_affected": extracted.tech_affected[:6],
                                    "origin": extracted.origin or "unknown",
                                    "financial_loss_amount": extracted.financial_loss_amount,
                                    "financial_loss_currency": (extracted.financial_loss_currency or "")[:3].upper() or None,
                                    "outage_reported": extracted.outage_reported,
                                    "recovery_status": extracted.recovery_status or "not_stated",
                                    "attribution_group": extracted.attribution_group,
                                    "unknowns": extracted.unknowns,
                                    "is_backfill": True,
                                    "people_affected": extracted.people_affected,
                                    "records_affected": extracted.records_affected,
                                    "summary": extracted.summary,
                                    "evidence_level": evidence,
                                    "confidence_score": extracted.confidence_score,
                                    "sources": [article_source],
                                }
                            ).execute()
                            record_seen_url(supabase, art["url"], "inserted")
                            incidents_inserted += 1
                    except Exception as exc:
                        errors.append(f"DB write ({dedupe_key}): {exc}")
                        record_seen_url(supabase, art["url"], "error")

        status = "partial" if errors else "success"
    except Exception as exc:
        logger.exception("Fatal backfill error: %s", exc)
        errors.append(f"Fatal: {exc}")
        status = "failed"

    if supabase is not None and not dry_run and run_id is not None:
        supabase.table("ingestion_runs").update(
            {
                "finished_at": datetime.now(timezone.utc).isoformat(),
                "status": status,
                "feeds_checked": feeds_checked,
                "articles_fetched": articles_fetched,
                "articles_new": articles_new,
                "incidents_inserted": incidents_inserted,
                "incidents_merged": incidents_merged,
                "articles_skipped": articles_skipped,
                "error_log": "\n".join(errors)[:4000] if errors else None,
            }
        ).eq("id", run_id).execute()

    logger.info(
        "Backfill complete (%s): months=%s inserted=%d merged=%d skipped=%d errors=%d",
        status,
        ",".join(months),
        incidents_inserted,
        incidents_merged,
        articles_skipped,
        len(errors),
    )
    return 0 if status != "failed" else 1


def main() -> int:
    load_dotenv()

    parser = argparse.ArgumentParser(description="CyberWatch 2026 Historical Backfill")
    parser.add_argument("--year", type=int, default=2026, help="Target year (default: 2026)")
    parser.add_argument("--month", type=str, help="Specific month in YYYY-MM format (e.g. 2026-01)")
    parser.add_argument("--all-months", action="store_true", help="Backfill all months 01..12 of --year")
    parser.add_argument("--max-per-month", type=int, default=40, help="Max new articles to process per month")
    parser.add_argument("--import-csv", type=str, help="Path to verified CSV file to import")
    parser.add_argument("--dry-run", action="store_true", help="Run without writing to Supabase")
    args = parser.parse_args()

    supabase_url = os.getenv("SUPABASE_URL")
    supabase_key = os.getenv("SUPABASE_SERVICE_KEY")
    supabase: Optional[Client] = None
    if supabase_url and supabase_key:
        supabase = create_client(supabase_url, supabase_key)
    elif not args.dry_run:
        logger.error("SUPABASE_URL and SUPABASE_SERVICE_KEY are required unless --dry-run is set.")
        return 1

    if args.import_csv:
        return import_csv_dataset(args.import_csv, supabase, args.dry_run)

    gemini_key = os.getenv("GEMINI_API_KEY")
    if not gemini_key:
        logger.error("GEMINI_API_KEY is required for RSS backfill.")
        return 1
    gemini_client = genai.Client(api_key=gemini_key)

    if args.month:
        months = [args.month]
    elif args.all_months:
        months = [f"{args.year:04d}-{m:02d}" for m in range(1, 13)]
    else:
        logger.error("Specify --month YYYY-MM, --all-months, or --import-csv <path>.")
        return 1

    return backfill_months(months, args.max_per_month, args.dry_run, supabase, gemini_client)


if __name__ == "__main__":
    sys.exit(main())
