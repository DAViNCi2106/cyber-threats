#!/usr/bin/env python3
"""
CyberWatch 2026 Automated Threat Intelligence Collector.

Fetches multi-country Google News RSS feeds and cybersecurity news feeds,
filters non-incident articles, extracts structured 2026 breach data via
Gemini Flash, deduplicates against Supabase using pg_trgm similarity, and
logs every run to ingestion_runs.
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import re
import sys
from dataclasses import dataclass
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from typing import Any, Optional
from urllib.parse import quote_plus

import feedparser
import httpx
from dotenv import load_dotenv
from google import genai
from google.genai import types
from pydantic import BaseModel, Field
from supabase import Client, create_client

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
logger = logging.getLogger("cyberwatch-collector")

MAX_ARTICLES_PER_RUN = int(os.getenv("MAX_ARTICLES_PER_RUN", "25"))
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")

EVIDENCE_RANK = {
    "reported_news": 1,
    "regulatory_filing": 2,
    "confirmed": 3,
}

# Fast regex pre-filter for obvious non-incident listicles, tutorials, and marketing
NON_INCIDENT_PATTERN = re.compile(
    r"\b("
    r"how to prevent|how to protect|how to stop|how to secure|"
    r"top \d+|best \d+|best tools|best practices|"
    r"what is a |guide to|ultimate guide|checklist|"
    r"tips for|tips to|ways to|reasons why|"
    r"webinar|podcast|buyer'?s guide|market size|forecast \d{4}"
    r")\b",
    re.IGNORECASE,
)

CORP_SUFFIX_PATTERN = re.compile(
    r"\b(inc|incorporated|ltd|limited|corp|corporation|llc|plc|s\.?a\.?|"
    r"gmbh|ag|co|company|pty|bv|nv|lp|llp|holdings|group)\b",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class FeedSource:
    name: str
    url: str
    lang: str
    default_country_hint: Optional[str] = None


def build_google_news_url(query: str, hl: str, gl: str, ceid_lang: str) -> str:
    encoded_q = quote_plus(f"{query} when:1d")
    return (
        f"https://news.google.com/rss/search?"
        f"q={encoded_q}&hl={hl}&gl={gl}&ceid={gl}:{ceid_lang}"
    )


def get_feed_sources() -> list[FeedSource]:
    """Return multi-country Google News RSS feeds and dedicated cyber news feeds."""
    google_queries = [
        # USA (en-US)
        ("Google News US - data breach", "data breach", "en-US", "US", "en", "US"),
        ("Google News US - ransomware", "ransomware", "en-US", "US", "en", "US"),
        ("Google News US - cyberattack", "cyberattack", "en-US", "US", "en", "US"),
        # Brazil (pt-BR)
        ("Google News BR - ataque cibernetico", "ataque cibernético", "pt-BR", "BR", "pt-419", "BR"),
        ("Google News BR - vazamento de dados", "vazamento de dados", "pt-BR", "BR", "pt-419", "BR"),
        ("Google News BR - ransomware", "ransomware", "pt-BR", "BR", "pt-419", "BR"),
        # India (en-IN)
        ("Google News IN - data breach", "data breach", "en-IN", "IN", "en", "IN"),
        ("Google News IN - cyberattack", "cyberattack", "en-IN", "IN", "en", "IN"),
        ("Google News IN - ransomware", "ransomware", "en-IN", "IN", "en", "IN"),
        # Japan (ja-JP)
        ("Google News JP - ransomware", "ランサムウェア", "ja", "JP", "ja", "JP"),
        ("Google News JP - cyberattack", "サイバー攻撃", "ja", "JP", "ja", "JP"),
        ("Google News JP - data leak", "個人情報漏えい", "ja", "JP", "ja", "JP"),
        # Germany (de-DE)
        ("Google News DE - Cyberangriff", "Cyberangriff", "de", "DE", "de", "DE"),
        ("Google News DE - Ransomware", "Ransomware", "de", "DE", "de", "DE"),
        ("Google News DE - Datenleck", "Datenleck", "de", "DE", "de", "DE"),
        # France (fr-FR)
        ("Google News FR - cyberattaque", "cyberattaque", "fr", "FR", "fr", "FR"),
        ("Google News FR - rancongiciel", "rançongiciel", "fr", "FR", "fr", "FR"),
        ("Google News FR - fuite de donnees", "fuite de données", "fr", "FR", "fr", "FR"),
        # UK (en-GB)
        ("Google News UK - data breach", "data breach", "en-GB", "GB", "en", "GB"),
        ("Google News UK - cyber attack", "cyber attack", "en-GB", "GB", "en", "GB"),
        ("Google News UK - ransomware", "ransomware", "en-GB", "GB", "en", "GB"),
    ]

    feeds: list[FeedSource] = [
        FeedSource(
            name=name,
            url=build_google_news_url(query, hl, gl, ceid_lang),
            lang=hl,
            default_country_hint=country,
        )
        for name, query, hl, gl, ceid_lang, country in google_queries
    ]

    # Major cybersecurity RSS feeds
    feeds.extend(
        [
            FeedSource(
                name="The Record",
                url="https://therecord.media/feed",
                lang="en",
            ),
            FeedSource(
                name="BleepingComputer",
                url="https://www.bleepingcomputer.com/feed/",
                lang="en",
            ),
            FeedSource(
                name="CISA Advisories",
                url="https://www.cisa.gov/cybersecurity-advisories/all.xml",
                lang="en",
                default_country_hint="US",
            ),
        ]
    )
    return feeds


class ExtractedIncident(BaseModel):
    is_actual_2026_incident: bool = Field(
        description="True only if the article reports a specific real-world cybersecurity breach, ransomware, exploit, or cyberattack occurring or disclosed in 2026."
    )
    organization: Optional[str] = Field(
        default=None,
        description="Affected organization or company name in English/Latin characters.",
    )
    country_code: Optional[str] = Field(
        default=None,
        description="ISO 3166-1 alpha-2 uppercase country code of the affected organization (e.g. US, GB, BR, DE, FR, JP, IN).",
    )
    country_name: Optional[str] = Field(
        default=None,
        description="Full English country name of the affected organization.",
    )
    sector: Optional[str] = Field(
        default=None,
        description="Industry sector (e.g. Healthcare, Finance, Government, Technology, Retail, Education, Energy, Telecom, Manufacturing, Other).",
    )
    incident_type: Optional[str] = Field(
        default=None,
        description="One of: Ransomware, Data Breach, Exploit, DDoS, Cyberattack, Other.",
    )
    date_disclosed: Optional[str] = Field(
        default=None,
        description="Disclosed or reported date in YYYY-MM-DD format (must be in 2026).",
    )
    date_occurred: Optional[str] = Field(
        default=None,
        description="Date the incident actually occurred in YYYY-MM-DD format if stated, otherwise null.",
    )
    incident_month: Optional[str] = Field(
        default=None,
        description="Month of disclosure in YYYY-MM format (derived from date_disclosed).",
    )
    attack_vector: Optional[str] = Field(
        default=None,
        description="One of: Ransomware, Data Breach, Zero-Day / Vulnerability, Supply Chain, Phishing / Credential Theft, DDoS, API / Cloud Misconfig, Smart Contract / DeFi Exploit, Insider / Error, Other.",
    )
    tech_affected: list[str] = Field(
        default_factory=list,
        description="Array of 1-4 specific technologies or platforms mentioned in the report (e.g. AWS, Azure, WordPress, VPN, Active Directory, ERP, Ethereum, Solana, SaaS, Web Portal, Database), or empty list if unstated.",
    )
    origin: str = Field(
        default="unknown",
        description="One of: direct, supplier, fourth_party, operational_error, unknown.",
    )
    financial_loss_amount: Optional[float] = Field(
        default=None,
        description="Reported financial loss or ransom amount as a number, or null if unstated.",
    )
    financial_loss_currency: Optional[str] = Field(
        default=None,
        description="3-letter ISO currency code (e.g. USD, EUR, GBP) if financial_loss_amount is present, else null.",
    )
    outage_reported: Optional[bool] = Field(
        default=None,
        description="True if service/operational outage was reported, False if explicitly no outage, null if unstated.",
    )
    recovery_status: Optional[str] = Field(
        default=None,
        description="One of: ongoing, recovered, partial, not_stated.",
    )
    attribution_group: Optional[str] = Field(
        default=None,
        description="Threat actor or ransomware group name if publicly reported (e.g. LockBit, Unattributed), or null.",
    )
    unknowns: Optional[str] = Field(
        default=None,
        description="Brief bullet-style text of key facts still unknown (e.g. '- Root cause undisclosed; - Exact record count unconfirmed'), or null.",
    )
    people_affected: Optional[int] = Field(
        default=None,
        description="Estimated number of individuals affected, or null if unknown.",
    )
    records_affected: Optional[int] = Field(
        default=None,
        description="Estimated number of records/files affected, or null if unknown.",
    )
    summary: str = Field(
        default="",
        description="Concise 2-sentence English factual summary using attributed language (e.g., 'According to...', 'Reportedly...').",
    )
    evidence_level: str = Field(
        default="reported_news",
        description="One of: confirmed, regulatory_filing, reported_news.",
    )
    confidence_score: int = Field(
        default=0,
        ge=0,
        le=100,
        description="Confidence from 0 to 100 that this is a real, distinct 2026 cybersecurity incident.",
    )


def normalize_organization(name: str) -> str:
    """Normalize organization name for fuzzy matching and dedupe_key generation."""
    cleaned = CORP_SUFFIX_PATTERN.sub(" ", name.lower())
    cleaned = re.sub(r"[^a-z0-9\s]", " ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned or re.sub(r"[^a-z0-9]", "", name.lower())


def build_dedupe_key(
    country_code: Optional[str], normalized_org: str, date_disclosed: str
) -> str:
    cc = (country_code or "XX").upper()[:2]
    ym = date_disclosed[:7] if len(date_disclosed) >= 7 else "2026-01"
    org_slug = normalized_org.replace(" ", "-")[:80]
    return f"{cc}:{org_slug}:{ym}"


def parse_published_at(entry: Any) -> str:
    """Parse RSS entry published/updated date into ISO-8601 UTC string."""
    for attr in ("published", "updated"):
        raw = getattr(entry, attr, None) or entry.get(attr)
        if raw:
            try:
                dt = parsedate_to_datetime(raw)
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=timezone.utc)
                return dt.astimezone(timezone.utc).isoformat()
            except Exception:
                pass
    return datetime.now(timezone.utc).isoformat()


def strip_html(text: str) -> str:
    return re.sub(r"<[^>]+>", " ", text or "").strip()


def fetch_feed_articles(
    http_client: httpx.Client, feed: FeedSource
) -> tuple[list[dict[str, Any]], Optional[str]]:
    """Fetch and parse a single RSS feed safely."""
    try:
        resp = http_client.get(feed.url, follow_redirects=True)
        resp.raise_for_status()
        parsed = feedparser.parse(resp.text)
        articles: list[dict[str, Any]] = []
        for entry in parsed.entries:
            url = (entry.get("link") or "").strip()
            title = strip_html(entry.get("title") or "")
            snippet = strip_html(entry.get("summary") or entry.get("description") or "")
            if not url or not title:
                continue
            publisher = feed.name
            source_obj = entry.get("source")
            if isinstance(source_obj, dict) and source_obj.get("title"):
                publisher = source_obj["title"]
            articles.append(
                {
                    "title": title,
                    "url": url,
                    "snippet": snippet[:1200],
                    "publisher": publisher,
                    "lang": feed.lang,
                    "published_at": parse_published_at(entry),
                    "country_hint": feed.default_country_hint,
                }
            )
        return articles, None
    except Exception as exc:
        return [], f"{feed.name}: {exc}"


def extract_incident_with_gemini(
    client: genai.Client, article: dict[str, Any]
) -> ExtractedIncident:
    """Use Gemini Flash to translate/extract structured 2026 incident JSON."""
    prompt = f"""You are a cybersecurity threat intelligence analyst.
Analyze the following news article metadata and extract structured data ONLY if it reports an actual, specific cybersecurity incident (ransomware, data breach, exploit, DDoS, or cyberattack) that occurred or was disclosed in 2026.

Rules:
1. If the article is a general guide, opinion piece, vulnerability-only advisory without a named victim, product announcement, or an incident from before 2026, set is_actual_2026_incident = false.
2. Translate non-English titles/snippets into English.
3. Write `summary` as exactly 2 concise English factual sentences using attributed language (e.g., "According to...", "Reportedly...").
4. `date_disclosed` MUST be YYYY-MM-DD in 2026 (fallback to the article published_at date if exact disclosure day is omitted). Set `incident_month` to YYYY-MM.
5. `date_occurred` is YYYY-MM-DD if stated separately from disclosure, otherwise null.
6. `evidence_level` must be one of: "confirmed", "regulatory_filing", "reported_news".
7. `incident_type` must be one of: "Ransomware", "Data Breach", "Exploit", "DDoS", "Cyberattack", "Other".
8. `attack_vector` must be one of: "Ransomware", "Data Breach", "Zero-Day / Vulnerability", "Supply Chain", "Phishing / Credential Theft", "DDoS", "API / Cloud Misconfig", "Smart Contract / DeFi Exploit", "Insider / Error", "Other".
9. `tech_affected` must be a list of 1-4 specific technologies/platforms mentioned (e.g. AWS, Azure, WordPress, VPN, Active Directory, ERP, Ethereum, Solana, SaaS, Web Portal, Database), or [] if none are stated.
10. `origin` must be one of: "direct", "supplier", "fourth_party", "operational_error", "unknown".
11. Extract `financial_loss_amount`, `financial_loss_currency` (3-letter code), `outage_reported` (true/false/null), `recovery_status` ("ongoing", "recovered", "partial", "not_stated"), `attribution_group`, and `unknowns` (short bullets of what remains unknown).

Article:
- Title: {article['title']}
- Publisher: {article['publisher']}
- Language: {article['lang']}
- Published At: {article['published_at']}
- Country Hint: {article.get('country_hint') or 'Unknown'}
- Snippet: {article['snippet']}
"""

    response = client.models.generate_content(
        model=GEMINI_MODEL,
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=ExtractedIncident,
            temperature=0.1,
        ),
    )

    if response.parsed is not None and isinstance(response.parsed, ExtractedIncident):
        return response.parsed

    raw_text = (response.text or "").strip()
    data = json.loads(raw_text)
    return ExtractedIncident.model_validate(data)


def upgrade_evidence_level(existing: str, incoming: str) -> str:
    if EVIDENCE_RANK.get(incoming, 0) > EVIDENCE_RANK.get(existing, 0):
        return incoming
    return existing


def record_seen_url(supabase: Client, url: str, outcome: str) -> None:
    try:
        supabase.table("seen_urls").upsert(
            {"url": url, "outcome": outcome}, on_conflict="url"
        ).execute()
    except Exception as exc:
        logger.warning("Failed to record seen_url (%s): %s", outcome, exc)


def merge_into_existing_incident(
    supabase: Client,
    existing: dict[str, Any],
    extracted: ExtractedIncident,
    article_source: dict[str, Any],
) -> None:
    existing_sources: list[dict[str, Any]] = existing.get("sources") or []
    existing_urls = {s.get("url") for s in existing_sources if isinstance(s, dict)}
    updated_sources = list(existing_sources)
    if article_source["url"] not in existing_urls:
        updated_sources.append(article_source)

    new_evidence = upgrade_evidence_level(
        existing.get("evidence_level", "reported_news"), extracted.evidence_level
    )
    update_payload: dict[str, Any] = {
        "sources": updated_sources,
        "evidence_level": new_evidence,
        "confidence_score": max(
            int(existing.get("confidence_score") or 0), extracted.confidence_score
        ),
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }

    if existing.get("people_affected") is None and extracted.people_affected is not None:
        update_payload["people_affected"] = extracted.people_affected
    if (
        existing.get("records_affected") is None
        and extracted.records_affected is not None
    ):
        update_payload["records_affected"] = extracted.records_affected
    if not existing.get("sector") and extracted.sector:
        update_payload["sector"] = extracted.sector
    if not existing.get("date_occurred") and extracted.date_occurred:
        update_payload["date_occurred"] = extracted.date_occurred
    if not existing.get("attack_vector") and extracted.attack_vector:
        update_payload["attack_vector"] = extracted.attack_vector
    if (not existing.get("origin") or existing.get("origin") == "unknown") and extracted.origin and extracted.origin != "unknown":
        update_payload["origin"] = extracted.origin
    if not existing.get("attribution_group") and extracted.attribution_group:
        update_payload["attribution_group"] = extracted.attribution_group
    if existing.get("financial_loss_amount") is None and extracted.financial_loss_amount is not None:
        update_payload["financial_loss_amount"] = extracted.financial_loss_amount
        update_payload["financial_loss_currency"] = extracted.financial_loss_currency
    if existing.get("outage_reported") is None and extracted.outage_reported is not None:
        update_payload["outage_reported"] = extracted.outage_reported
    if (not existing.get("recovery_status") or existing.get("recovery_status") == "not_stated") and extracted.recovery_status:
        update_payload["recovery_status"] = extracted.recovery_status
    if not existing.get("unknowns") and extracted.unknowns:
        update_payload["unknowns"] = extracted.unknowns
    if extracted.tech_affected:
        merged_tech = list(dict.fromkeys([*(existing.get("tech_affected") or []), *extracted.tech_affected]))[:8]
        update_payload["tech_affected"] = merged_tech

    supabase.table("incidents").update(update_payload).eq("id", existing["id"]).execute()


def main() -> int:
    load_dotenv()

    parser = argparse.ArgumentParser(description="CyberWatch 2026 RSS & AI Collector")
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Fetch feeds and run Gemini extraction without writing to Supabase.",
    )
    args = parser.parse_args()

    gemini_api_key = os.getenv("GEMINI_API_KEY")
    supabase_url = os.getenv("SUPABASE_URL")
    supabase_key = os.getenv("SUPABASE_SERVICE_KEY")

    if not gemini_api_key:
        logger.error("GEMINI_API_KEY is required.")
        return 1

    supabase: Optional[Client] = None
    if not args.dry_run:
        if not supabase_url or not supabase_key:
            logger.error(
                "SUPABASE_URL and SUPABASE_SERVICE_KEY are required unless --dry-run is set."
            )
            return 1
        supabase = create_client(supabase_url, supabase_key)
    elif supabase_url and supabase_key:
        # Optional read-only check for seen_urls during dry-run if credentials exist
        supabase = create_client(supabase_url, supabase_key)

    gemini_client = genai.Client(api_key=gemini_api_key)

    run_id: Optional[str] = None
    if supabase is not None and not args.dry_run:
        run_res = (
            supabase.table("ingestion_runs")
            .insert({"status": "running", "run_type": "live"})
            .execute()
        )
        if run_res.data:
            run_id = run_res.data[0]["id"]

    feeds = get_feed_sources()
    feeds_checked = 0
    articles_fetched = 0
    articles_new = 0
    incidents_inserted = 0
    incidents_merged = 0
    articles_skipped = 0
    errors: list[str] = []

    try:
        all_articles: list[dict[str, Any]] = []
        seen_in_memory: set[str] = set()

        with httpx.Client(
            timeout=15.0,
            headers={"User-Agent": "CyberWatch2026/1.0 (+https://github.com)"},
        ) as http_client:
            for feed in feeds:
                feeds_checked += 1
                fetched, err = fetch_feed_articles(http_client, feed)
                if err:
                    logger.warning("Feed error: %s", err)
                    errors.append(err)
                    continue
                for art in fetched:
                    if art["url"] not in seen_in_memory:
                        seen_in_memory.add(art["url"])
                        all_articles.append(art)

        articles_fetched = len(all_articles)
        logger.info(
            "Checked %d feeds; fetched %d unique candidate URLs.",
            feeds_checked,
            articles_fetched,
        )

        # Filter out URLs already in seen_urls
        existing_seen: set[str] = set()
        if supabase is not None and all_articles:
            urls = [a["url"] for a in all_articles]
            for i in range(0, len(urls), 100):
                batch = urls[i : i + 100]
                try:
                    res = (
                        supabase.table("seen_urls")
                        .select("url")
                        .in_("url", batch)
                        .execute()
                    )
                    for row in res.data or []:
                        existing_seen.add(row["url"])
                except Exception as exc:
                    errors.append(f"seen_urls lookup error: {exc}")

        candidate_articles: list[dict[str, Any]] = []
        for art in all_articles:
            if art["url"] in existing_seen:
                articles_skipped += 1
                continue
            if NON_INCIDENT_PATTERN.search(art["title"]):
                articles_skipped += 1
                if supabase is not None and not args.dry_run:
                    record_seen_url(supabase, art["url"], "filtered_out")
                continue
            candidate_articles.append(art)

        articles_new = len(candidate_articles)
        to_process = candidate_articles[:MAX_ARTICLES_PER_RUN]
        logger.info(
            "New candidate articles: %d (processing up to %d).",
            articles_new,
            len(to_process),
        )

        for idx, art in enumerate(to_process, start=1):
            try:
                extracted = extract_incident_with_gemini(gemini_client, art)
            except Exception as exc:
                err_msg = f"Gemini extraction failed for {art['url']}: {exc}"
                logger.warning(err_msg)
                errors.append(err_msg)
                if supabase is not None and not args.dry_run:
                    record_seen_url(supabase, art["url"], "error")
                continue

            if (
                not extracted.is_actual_2026_incident
                or extracted.confidence_score < 70
                or not extracted.organization
            ):
                articles_skipped += 1
                logger.info(
                    "[%d/%d] Filtered out (%s, conf=%d): %s",
                    idx,
                    len(to_process),
                    extracted.is_actual_2026_incident,
                    extracted.confidence_score,
                    art["title"][:80],
                )
                if supabase is not None and not args.dry_run:
                    record_seen_url(supabase, art["url"], "filtered_out")
                continue

            date_disclosed = extracted.date_disclosed or art["published_at"][:10]
            if not date_disclosed.startswith("2026-"):
                articles_skipped += 1
                if supabase is not None and not args.dry_run:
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

            if args.dry_run:
                logger.info(
                    "[DRY-RUN %d/%d] %s | %s (%s) | %s | conf=%d",
                    idx,
                    len(to_process),
                    date_disclosed,
                    extracted.organization,
                    country_code or "??",
                    extracted.incident_type or "Other",
                    extracted.confidence_score,
                )
                print(
                    json.dumps(
                        {
                            "dedupe_key": dedupe_key,
                            "normalized_org": norm_org,
                            **extracted.model_dump(),
                            "source": article_source,
                        },
                        ensure_ascii=False,
                        indent=2,
                    )
                )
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
                    # Fallback check on exact dedupe_key
                    exact_res = (
                        supabase.table("incidents")
                        .select("*")
                        .eq("dedupe_key", dedupe_key)
                        .limit(1)
                        .execute()
                    )
                    matched = (exact_res.data or [None])[0]

                if matched:
                    merge_into_existing_incident(
                        supabase, matched, extracted, article_source
                    )
                    record_seen_url(supabase, art["url"], "merged")
                    incidents_merged += 1
                    logger.info(
                        "[%d/%d] Merged into %s (%s)",
                        idx,
                        len(to_process),
                        matched["organization"],
                        dedupe_key,
                    )
                else:
                    evidence = (
                        extracted.evidence_level
                        if extracted.evidence_level in EVIDENCE_RANK
                        else "reported_news"
                    )
                    insert_payload = {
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
                        "is_backfill": False,
                        "people_affected": extracted.people_affected,
                        "records_affected": extracted.records_affected,
                        "summary": extracted.summary,
                        "evidence_level": evidence,
                        "confidence_score": extracted.confidence_score,
                        "sources": [article_source],
                    }
                    supabase.table("incidents").insert(insert_payload).execute()
                    record_seen_url(supabase, art["url"], "inserted")
                    incidents_inserted += 1
                    logger.info(
                        "[%d/%d] Inserted %s (%s)",
                        idx,
                        len(to_process),
                        extracted.organization,
                        dedupe_key,
                    )
            except Exception as exc:
                err_msg = f"DB write failed for {dedupe_key}: {exc}"
                logger.error(err_msg)
                errors.append(err_msg)
                record_seen_url(supabase, art["url"], "error")

        status = "success"
        if errors and (incidents_inserted > 0 or incidents_merged > 0):
            status = "partial"
        elif errors and incidents_inserted == 0 and incidents_merged == 0:
            status = "partial" if feeds_checked > 0 else "failed"

    except Exception as exc:
        logger.exception("Fatal collector error: %s", exc)
        errors.append(f"Fatal error: {exc}")
        status = "failed"

    if supabase is not None and not args.dry_run and run_id is not None:
        try:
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
        except Exception as exc:
            logger.error("Failed to finalize ingestion_runs row: %s", exc)

    logger.info(
        "Run complete (%s): feeds=%d fetched=%d new=%d inserted=%d merged=%d skipped=%d errors=%d",
        status,
        feeds_checked,
        articles_fetched,
        articles_new,
        incidents_inserted,
        incidents_merged,
        articles_skipped,
        len(errors),
    )
    return 0 if status != "failed" else 1


if __name__ == "__main__":
    sys.exit(main())
