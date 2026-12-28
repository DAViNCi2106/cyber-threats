#!/usr/bin/env python3
"""
CyberWatch 2026 Excel & CSV Sync Script (openpyxl).

Fetches all 2026 incidents from Supabase and writes:
1. /data/Global_Cyber_Incidents_2026_Master.xlsx (Dashboard + Master_2026_All + 7 Sector tabs)
2. /data/master_2026_all.csv (for Excel Power Query / GitHub Raw CSV refresh)
"""

from __future__ import annotations

import csv
import logging
import os
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from supabase import create_client

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
logger = logging.getLogger("cyberwatch-sync-excel")

SECTOR_TABS = [
    "Healthcare",
    "Banking_Fintech",
    "Crypto_Web3",
    "Government_Public",
    "Tech_Cloud_IT",
    "Manufacturing_Infra",
    "Retail_Media_Other",
]

HEADERS = [
    "ID",
    "Date Disclosed",
    "Month",
    "Organization",
    "Country",
    "Sector",
    "Attack Vector",
    "Origin",
    "Tech / System Affected",
    "People / Impact Count",
    "Impact Detail",
    "Evidence Level",
    "Outage / Status",
    "Summary",
    "Source",
    "Source URL",
]

HEADER_FILL = PatternFill("solid", fgColor="0F2942")
SUBHEADER_FILL = PatternFill("solid", fgColor="1D6B87")
KPI_FILL = PatternFill("solid", fgColor="EBF2F7")
ZEBRA_FILL = PatternFill("solid", fgColor="F2F6FA")
CONFIRMED_FILL = PatternFill("solid", fgColor="D1E7DD")
FILING_FILL = PatternFill("solid", fgColor="CFF4FC")
NEWS_FILL = PatternFill("solid", fgColor="FFF3CD")

HEADER_FONT = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
TITLE_FONT = Font(name="Calibri", size=14, bold=True, color="FFFFFF")
SUBTITLE_FONT = Font(name="Calibri", size=10, italic=True, color="FFFFFF")
BODY_FONT = Font(name="Calibri", size=10, color="0F172A")
LINK_FONT = Font(name="Calibri", size=10, color="0369A1", underline="single")
BOLD_FONT = Font(name="Calibri", size=10, bold=True, color="0F172A")


def map_sector_tab(item: dict[str, Any]) -> str:
    raw_sector = (item.get("sector") or "").lower()
    vector = (item.get("attack_vector") or item.get("incident_type") or "").lower()
    if "crypto" in raw_sector or "web3" in raw_sector or "defi" in vector or "smart contract" in vector:
        return "Crypto_Web3"
    if "health" in raw_sector or "medical" in raw_sector or "pharma" in raw_sector:
        return "Healthcare"
    if "bank" in raw_sector or "fintech" in raw_sector or "financ" in raw_sector or "insur" in raw_sector:
        return "Banking_Fintech"
    if "gov" in raw_sector or "public" in raw_sector or "educat" in raw_sector or "municipal" in raw_sector:
        return "Government_Public"
    if "tech" in raw_sector or "cloud" in raw_sector or "saas" in raw_sector or "telecom" in raw_sector or "it" == raw_sector:
        return "Tech_Cloud_IT"
    if "manuf" in raw_sector or "energy" in raw_sector or "infra" in raw_sector or "utilit" in raw_sector or "auto" in raw_sector:
        return "Manufacturing_Infra"
    return "Retail_Media_Other"


def map_evidence_label(level: str) -> str:
    if level == "confirmed":
        return "Confirmed"
    if level == "regulatory_filing":
        return "Regulatory Filing"
    return "Reported News"


def build_row_values(item: dict[str, Any], idx: int, sector_tab: str) -> list[Any]:
    sources = item.get("sources") or []
    first_source = sources[0] if sources and isinstance(sources[0], dict) else {}
    date_disclosed = item.get("date_disclosed") or ""
    month = item.get("incident_month") or date_disclosed[:7]

    impact_parts: list[str] = []
    if item.get("people_affected") is not None:
        impact_parts.append(f"{int(item['people_affected']):,} people")
    if item.get("records_affected") is not None:
        impact_parts.append(f"{int(item['records_affected']):,} records")
    if item.get("financial_loss_amount") is not None:
        cur = item.get("financial_loss_currency") or "USD"
        impact_parts.append(f"{cur} {float(item['financial_loss_amount']):,.0f}")

    recovery = item.get("recovery_status")
    if recovery and recovery != "not_stated":
        outage_status = recovery
    elif item.get("outage_reported") is True:
        outage_status = "Disrupted"
    elif item.get("outage_reported") is False:
        outage_status = "No outage reported"
    else:
        outage_status = "Disclosed"

    people_or_records = item.get("people_affected")
    if people_or_records is None:
        people_or_records = item.get("records_affected")

    return [
        f"CW26-{idx:03d}",
        date_disclosed,
        month,
        item.get("organization") or "",
        item.get("country_name") or item.get("country_code") or "",
        sector_tab,
        item.get("attack_vector") or item.get("incident_type") or "Other",
        (item.get("origin") or "unknown").replace("_", " ").title(),
        ", ".join(item.get("tech_affected") or []),
        people_or_records,
        "; ".join(impact_parts),
        map_evidence_label(item.get("evidence_level") or "reported_news"),
        outage_status,
        item.get("summary") or "",
        first_source.get("publisher") or "",
        first_source.get("url") or "",
    ]


def write_incident_sheet(
    ws: Any, title: str, subtitle: str, rows: list[list[Any]]
) -> None:
    ws.merge_cells("A1:P1")
    ws["A1"] = title
    ws["A1"].fill = HEADER_FILL
    ws["A1"].font = TITLE_FONT
    ws["A1"].alignment = Alignment(vertical="center", horizontal="left")
    ws.row_dimensions[1].height = 28

    ws.merge_cells("A2:P2")
    ws["A2"] = subtitle
    ws["A2"].fill = SUBHEADER_FILL
    ws["A2"].font = SUBTITLE_FONT
    ws["A2"].alignment = Alignment(vertical="center", horizontal="left")
    ws.row_dimensions[2].height = 20

    last_row = max(5, 4 + len(rows))
    ws.merge_cells("A3:D3")
    ws["A3"] = f'="Total Incidents: " & COUNTA(A5:A{last_row})'
    ws.merge_cells("E3:H3")
    ws["E3"] = (
        f'="Confirmed / Filing: " & '
        f'(COUNTIF(L5:L{last_row},"Confirmed")+COUNTIF(L5:L{last_row},"Regulatory Filing"))'
    )
    ws.merge_cells("I3:P3")
    ws["I3"] = (
        f"Synced from Supabase on {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')} "
        "— ready for Power Query or website upload"
    )
    for col in range(1, 17):
        cell = ws.cell(row=3, column=col)
        cell.fill = KPI_FILL
        cell.font = BOLD_FONT

    ws.row_dimensions[4].height = 24
    for col_idx, header in enumerate(HEADERS, start=1):
        cell = ws.cell(row=4, column=col_idx, value=header)
        cell.fill = HEADER_FILL
        cell.font = HEADER_FONT
        cell.alignment = Alignment(vertical="center", horizontal="left")

    for r_offset, row_vals in enumerate(rows, start=5):
        for c_idx, val in enumerate(row_vals, start=1):
            cell = ws.cell(row=r_offset, column=c_idx, value=val)
            cell.font = BODY_FONT
            cell.alignment = Alignment(vertical="top", wrap_text=(c_idx in (14, 9)))
            if r_offset % 2 == 0:
                cell.fill = ZEBRA_FILL
            if c_idx == 10 and isinstance(val, (int, float)):
                cell.number_format = "#,##0"
            if c_idx == 12:
                if val == "Confirmed":
                    cell.fill = CONFIRMED_FILL
                elif val == "Regulatory Filing":
                    cell.fill = FILING_FILL
                else:
                    cell.fill = NEWS_FILL
            if c_idx == 16 and isinstance(val, str) and val.startswith("http"):
                cell.hyperlink = val
                cell.font = LINK_FONT

    ws.auto_filter.ref = f"A4:P{last_row}"
    ws.freeze_panes = "A5"

    widths = [11, 14, 10, 28, 16, 20, 24, 14, 24, 16, 24, 18, 18, 52, 20, 40]
    for idx, w in enumerate(widths, start=1):
        ws.column_dimensions[get_column_letter(idx)].width = w


def write_dashboard_sheet(
    ws: Any, master_row_count: int, months: list[str]
) -> None:
    last_row = max(5, 4 + master_row_count)

    ws.merge_cells("A1:L1")
    ws["A1"] = "CyberWatch 2026 — Global Cyber Threats & Data Breaches Workbook"
    ws["A1"].fill = HEADER_FILL
    ws["A1"].font = TITLE_FONT
    ws.row_dimensions[1].height = 30

    ws.merge_cells("A2:L2")
    ws["A2"] = (
        f"Automated Live Sync | Updated: {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')} "
        "| Schema Ready for Website Upload"
    )
    ws["A2"].fill = SUBHEADER_FILL
    ws["A2"].font = SUBTITLE_FONT

    kpis = [
        ("A4:C4", "A5:C5", "TOTAL INCIDENTS", f"=COUNTA(Master_2026_All!A5:A{last_row})"),
        (
            "D4:F4",
            "D5:F5",
            "CONFIRMED / FILING",
            f'=COUNTIF(Master_2026_All!L5:L{last_row},"Confirmed")+COUNTIF(Master_2026_All!L5:L{last_row},"Regulatory Filing")',
        ),
        (
            "G4:I4",
            "G5:I5",
            "REPORTED NEWS",
            f'=COUNTIF(Master_2026_All!L5:L{last_row},"Reported News")',
        ),
        ("J4:L4", "J5:L5", "SUM REPORTED IMPACT", f"=SUM(Master_2026_All!J5:J{last_row})"),
    ]
    for hdr_rng, val_rng, label, formula in kpis:
        ws.merge_cells(hdr_rng)
        ws.merge_cells(val_rng)
        top_left_h = hdr_rng.split(":")[0]
        top_left_v = val_rng.split(":")[0]
        ws[top_left_h] = label
        ws[top_left_h].fill = HEADER_FILL
        ws[top_left_h].font = HEADER_FONT
        ws[top_left_v] = formula
        ws[top_left_v].fill = KPI_FILL
        ws[top_left_v].font = Font(name="Calibri", size=14, bold=True, color="0F2942")
        ws[top_left_v].number_format = "#,##0"

    # Sector table
    ws.merge_cells("A8:E8")
    ws["A8"] = "Incidents by Sector (Dynamic Formula)"
    ws["A8"].font = BOLD_FONT
    for c_idx, h in enumerate(["Sector Tab", "Total", "Confirmed / Filing", "Share %", "Reported"], start=1):
        cell = ws.cell(row=9, column=c_idx, value=h)
        cell.fill = HEADER_FILL
        cell.font = HEADER_FONT

    for i, sec in enumerate(SECTOR_TABS, start=10):
        ws.cell(row=i, column=1, value=sec)
        ws.cell(row=i, column=2, value=f"=COUNTIF(Master_2026_All!$F$5:$F${last_row},A{i})").number_format = "#,##0"
        ws.cell(
            row=i,
            column=3,
            value=(
                f'=COUNTIFS(Master_2026_All!$F$5:$F${last_row},A{i},Master_2026_All!$L$5:$L${last_row},"Confirmed")'
                f'+COUNTIFS(Master_2026_All!$F$5:$F${last_row},A{i},Master_2026_All!$L$5:$L${last_row},"Regulatory Filing")'
            ),
        ).number_format = "#,##0"
        ws.cell(row=i, column=4, value=f"=IFERROR(B{i}/$B$17,0)").number_format = "0.0%"
        ws.cell(row=i, column=5, value=f"=B{i}-C{i}").number_format = "#,##0"

    ws.cell(row=17, column=1, value="Total").font = BOLD_FONT
    ws.cell(row=17, column=2, value="=SUM(B10:B16)").number_format = "#,##0"
    ws.cell(row=17, column=3, value="=SUM(C10:C16)").number_format = "#,##0"
    ws.cell(row=17, column=4, value="=SUM(D10:D16)").number_format = "0.0%"
    ws.cell(row=17, column=5, value="=SUM(E10:E16)").number_format = "#,##0"

    # Month table
    ws.merge_cells("A20:D20")
    ws["A20"] = "Incidents by Month (2026)"
    ws["A20"].font = BOLD_FONT
    for c_idx, h in enumerate(["Month", "Total", "Confirmed / Filing", "Share %"], start=1):
        cell = ws.cell(row=21, column=c_idx, value=h)
        cell.fill = HEADER_FILL
        cell.font = HEADER_FONT

    month_start = 22
    for offset, m in enumerate(months):
        r = month_start + offset
        ws.cell(row=r, column=1, value=m)
        ws.cell(row=r, column=2, value=f"=COUNTIF(Master_2026_All!$C$5:$C${last_row},A{r})").number_format = "#,##0"
        ws.cell(
            row=r,
            column=3,
            value=(
                f'=COUNTIFS(Master_2026_All!$C$5:$C${last_row},A{r},Master_2026_All!$L$5:$L${last_row},"Confirmed")'
                f'+COUNTIFS(Master_2026_All!$C$5:$C${last_row},A{r},Master_2026_All!$L$5:$L${last_row},"Regulatory Filing")'
            ),
        ).number_format = "#,##0"
        total_row = month_start + len(months)
        ws.cell(row=r, column=4, value=f"=IFERROR(B{r}/$B${total_row},0)").number_format = "0.0%"

    total_m_row = month_start + len(months)
    ws.cell(row=total_m_row, column=1, value="Total").font = BOLD_FONT
    ws.cell(row=total_m_row, column=2, value=f"=SUM(B{month_start}:B{total_m_row - 1})").number_format = "#,##0"
    ws.cell(row=total_m_row, column=3, value=f"=SUM(C{month_start}:C{total_m_row - 1})").number_format = "#,##0"
    ws.cell(row=total_m_row, column=4, value=f"=SUM(D{month_start}:D{total_m_row - 1})").number_format = "0.0%"

    for idx in range(1, 13):
        ws.column_dimensions[get_column_letter(idx)].width = 18


def main() -> int:
    load_dotenv()
    supabase_url = os.getenv("SUPABASE_URL")
    supabase_key = os.getenv("SUPABASE_SERVICE_KEY")
    if not supabase_url or not supabase_key:
        logger.error("SUPABASE_URL and SUPABASE_SERVICE_KEY are required.")
        return 1

    supabase = create_client(supabase_url, supabase_key)
    res = (
        supabase.table("incidents")
        .select("*")
        .order("date_disclosed", desc=True)
        .order("created_at", desc=True)
        .limit(5000)
        .execute()
    )
    incidents: list[dict[str, Any]] = res.data or []
    logger.info("Fetched %d incidents from Supabase.", len(incidents))

    master_rows: list[list[Any]] = []
    sector_buckets: dict[str, list[list[Any]]] = {s: [] for s in SECTOR_TABS}
    months_set: set[str] = set()

    for idx, item in enumerate(incidents, start=1):
        sec_tab = map_sector_tab(item)
        row_vals = build_row_values(item, idx, sec_tab)
        master_rows.append(row_vals)
        if row_vals[2]:
            months_set.add(str(row_vals[2]))

        sec_idx = len(sector_buckets[sec_tab]) + 1
        sec_row = list(row_vals)
        sec_row[0] = f"CW26-{sec_idx:03d}"
        sector_buckets[sec_tab].append(sec_row)

    wb = Workbook()
    dash_ws = wb.active
    dash_ws.title = "Dashboard"
    sorted_months = sorted(months_set) or ["2026-12"]
    write_dashboard_sheet(dash_ws, len(master_rows), sorted_months)

    master_ws = wb.create_sheet("Master_2026_All")
    write_incident_sheet(
        master_ws,
        "Master 2026 All — 2026 Verified Incidents",
        f"All {len(master_rows)} 2026 incidents combined — maps 1:1 to Supabase/Next.js upload.",
        master_rows,
    )

    for sec in SECTOR_TABS:
        sec_ws = wb.create_sheet(sec)
        sec_rows = sector_buckets[sec]
        write_incident_sheet(
            sec_ws,
            f"{sec.replace('_', ' ')} — 2026 Verified Incidents",
            f"2026 incidents filtered to {sec.replace('_', ' ')}.",
            sec_rows,
        )

    data_dir = Path("data")
    data_dir.mkdir(parents=True, exist_ok=True)
    xlsx_path = data_dir / "Global_Cyber_Incidents_2026_Master.xlsx"
    csv_path = data_dir / "master_2026_all.csv"

    wb.save(xlsx_path)
    with csv_path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(HEADERS)
        writer.writerows(master_rows)

    logger.info("Saved %s and %s (%d rows).", xlsx_path, csv_path, len(master_rows))
    return 0


if __name__ == "__main__":
    sys.exit(main())
