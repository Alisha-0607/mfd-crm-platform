"""Generate fictional CAMS, KFintech, and Franklin RTA sample files.

All generated investor names, PANs, folios, and transactions are synthetic
test data produced with a seeded Faker instance and must never be replaced
with real investor data.
"""

from __future__ import annotations

import csv
import random
from datetime import date, timedelta
from pathlib import Path

from faker import Faker
from openpyxl import Workbook

SEED = 42
ROWS_PER_FILE = 40
OUT_DIR = Path(__file__).resolve().parent / "out"

# Publicly listed AMC and regular-plan growth scheme names grouped by RTA.
CAMS_SCHEMES = [
    ("HDFC", "HDFC Mutual Fund", "HDFC001", "HDFC Flexi Cap Fund - Regular Plan - Growth"),
    ("HDFC", "HDFC Mutual Fund", "HDFC002", "HDFC Mid-Cap Opportunities Fund - Regular Plan - Growth"),
    ("ICICI", "ICICI Prudential Mutual Fund", "ICICI01", "ICICI Prudential Bluechip Fund - Regular Plan - Growth"),
    ("ICICI", "ICICI Prudential Mutual Fund", "ICICI02", "ICICI Prudential Balanced Advantage Fund - Regular Plan - Growth"),
    ("SBI", "SBI Mutual Fund", "SBI001", "SBI Bluechip Fund - Regular Plan - Growth"),
    ("SBI", "SBI Mutual Fund", "SBI002", "SBI Small Cap Fund - Regular Plan - Growth"),
    ("ABSL", "Aditya Birla Sun Life Mutual Fund", "ABSL01", "Aditya Birla Sun Life Frontline Equity Fund - Regular Plan - Growth"),
    ("KOTAK", "Kotak Mahindra Mutual Fund", "KOTAK1", "Kotak Emerging Equity Fund - Regular Plan - Growth"),
]

KFINTECH_SCHEMES = [
    ("AXIS", "Axis Mutual Fund", "AX01", "Axis Bluechip Fund - Regular Plan - Growth"),
    ("AXIS", "Axis Mutual Fund", "AX02", "Axis Midcap Fund - Regular Plan - Growth"),
    ("NIPPON", "Nippon India Mutual Fund", "NI01", "Nippon India Small Cap Fund - Regular Plan - Growth"),
    ("NIPPON", "Nippon India Mutual Fund", "NI02", "Nippon India Large Cap Fund - Regular Plan - Growth"),
    ("MIRAE", "Mirae Asset Mutual Fund", "MA01", "Mirae Asset Large Cap Fund - Regular Plan - Growth"),
    ("UTI", "UTI Mutual Fund", "UT01", "UTI Nifty 50 Index Fund - Regular Plan - Growth"),
    ("MOTILAL", "Motilal Oswal Mutual Fund", "MO01", "Motilal Oswal Midcap Fund - Regular Plan - Growth"),
]

FRANKLIN_SCHEMES = [
    ("FTI", "Franklin Templeton Mutual Fund", "FT01", "Franklin India Flexi Cap Fund - Regular Plan - Growth"),
    ("FTI", "Franklin Templeton Mutual Fund", "FT02", "Franklin India Bluechip Fund - Regular Plan - Growth"),
    ("FTI", "Franklin Templeton Mutual Fund", "FT03", "Franklin India Prima Fund - Regular Plan - Growth"),
    ("FTI", "Franklin Templeton Mutual Fund", "FT04", "Franklin India Focused Equity Fund - Regular Plan - Growth"),
    ("FTI", "Franklin Templeton Mutual Fund", "FT05", "Franklin India Liquid Fund - Regular Plan - Growth"),
]

TEST_PAN_PREFIXES = ("TESTP", "FAKEP", "DEMOP", "MOCKP", "SAMPP")


def make_fake_pan(index: int) -> str:
    """Return an obviously fake PAN strictly matching AAAAA9999A."""
    prefix = TEST_PAN_PREFIXES[index % len(TEST_PAN_PREFIXES)]
    digits = f"{(index + 1):04d}"
    suffix = chr(ord("A") + (index % 26))
    return f"{prefix}{digits}{suffix}"


def make_fake_folio(tag: str, index: int) -> str:
    """Return an obviously fake folio identifier."""
    return f"FAKE-{tag}-{100000 + index}/0{(index % 9) + 1}"


def build_investors(fake: Faker, tag: str, count: int = 12) -> list[dict[str, str]]:
    """Create a deterministic pool of fictional Indian investors."""
    investors: list[dict[str, str]] = []
    for idx in range(count):
        investors.append(
            {
                "name": fake.name(),
                "pan": make_fake_pan(idx),
                "folio": make_fake_folio(tag, idx),
            }
        )
    return investors


def generate_transactions(
    fake: Faker,
    rng: random.Random,
    schemes: list[tuple[str, str, str, str]],
    tag: str,
    tx_types: dict[str, list[str]],
) -> list[dict[str, object]]:
    """Generate 40 transactions including purchases, SIPs, redemptions, switches, duplicates, and mismatches."""
    investors = build_investors(fake, tag)
    base_date = date(2026, 1, 5)
    rows: list[dict[str, object]] = []

    categories = (
        ["purchase"] * 10
        + ["sip"] * 12
        + ["redemption"] * 7
        + ["switch"] * 6
    )
    rng.shuffle(categories)

    for idx, category in enumerate(categories, start=1):
        inv = rng.choice(investors)
        amc_code, amc_name, sch_code, scheme_name = rng.choice(schemes)
        tx_date = base_date + timedelta(days=rng.randint(0, 180))
        process_date = tx_date + timedelta(days=rng.randint(1, 3))
        nav = round(rng.uniform(18.0, 245.0), 4)

        if category == "sip":
            amount = float(rng.choice([2500, 5000, 10000, 15000, 25000]))
        elif category == "purchase":
            amount = float(rng.choice([10000, 25000, 50000, 100000, 150000]))
        elif category == "redemption":
            amount = -float(rng.choice([5000, 12000, 25000, 40000]))
        else:
            amount = float(rng.choice([15000, 30000, 50000]))
            if idx % 2 == 0:
                amount = -amount

        units = round(amount / nav, 4)
        tx_label = rng.choice(tx_types[category])
        if category == "switch" and amount < 0:
            tx_label = tx_types["switch_out"][0]
        elif category == "switch":
            tx_label = tx_types["switch_in"][0]

        rows.append(
            {
                "amc_code": amc_code,
                "amc_name": amc_name,
                "folio": inv["folio"],
                "name": inv["name"],
                "pan": inv["pan"],
                "sch_code": sch_code,
                "scheme_name": scheme_name,
                "tx_type": tx_label,
                "ref_no": f"{tag}-TXN-{10000 + idx}",
                "tx_date": tx_date.strftime("%Y-%m-%d"),
                "process_date": process_date.strftime("%Y-%m-%d"),
                "amount": round(amount, 2),
                "units": units,
                "nav": nav,
                "mode": rng.choice(["DEMAT", "PHYSICAL", "ONLINE"]),
                "remark": "Synthetic test record",
            }
        )

    # 2 intentional duplicate rows (same ref_no, folio, scheme, date, amount)
    rows.append(dict(rows[2]))
    rows.append(dict(rows[9]))

    # 3 intentional mismatch rows for reconciliation / validation testing
    # 1) Amount vs units*NAV math mismatch
    math_mismatch = dict(rows[4])
    math_mismatch["ref_no"] = f"{tag}-TXN-90001"
    math_mismatch["amount"] = round(float(math_mismatch["amount"]) + 1234.56, 2)
    math_mismatch["remark"] = "Mismatch: amount != units * nav"
    rows.append(math_mismatch)

    # 2) Folio/PAN mismatch (same folio, different fake PAN)
    pan_mismatch = dict(rows[7])
    pan_mismatch["ref_no"] = f"{tag}-TXN-90002"
    pan_mismatch["pan"] = "FAKEZ9999Z"
    pan_mismatch["remark"] = "Mismatch: folio mapped to different PAN"
    rows.append(pan_mismatch)

    # 3) Process date earlier than trade date
    date_mismatch = dict(rows[11])
    date_mismatch["ref_no"] = f"{tag}-TXN-90003"
    orig_tx = date.fromisoformat(str(date_mismatch["tx_date"]))
    date_mismatch["process_date"] = (orig_tx - timedelta(days=5)).strftime("%Y-%m-%d")
    date_mismatch["remark"] = "Mismatch: process_date before tx_date"
    rows.append(date_mismatch)

    assert len(rows) == ROWS_PER_FILE
    return rows


def write_cams_csv(path: Path, rows: list[dict[str, object]]) -> None:
    """Write a CAMS-style transaction CSV."""
    headers = [
        "AMC_CODE",
        "AMC_NAME",
        "FOLIO_NO",
        "INV_NAME",
        "PAN",
        "SCH_CODE",
        "SCHEME_NAME",
        "TRXN_TYPE",
        "TRXN_NO",
        "TRXN_DATE",
        "PROCESS_DATE",
        "AMOUNT",
        "UNITS",
        "NAV",
        "TRXN_MODE",
        "REMARKS",
    ]
    with path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(headers)
        for r in rows:
            writer.writerow(
                [
                    r["amc_code"],
                    r["amc_name"],
                    r["folio"],
                    r["name"],
                    r["pan"],
                    r["sch_code"],
                    r["scheme_name"],
                    r["tx_type"],
                    r["ref_no"],
                    r["tx_date"],
                    r["process_date"],
                    r["amount"],
                    r["units"],
                    r["nav"],
                    r["mode"],
                    r["remark"],
                ]
            )


def write_kfintech_csv(path: Path, rows: list[dict[str, object]]) -> None:
    """Write a KFintech-style transaction CSV using distinct column names."""
    headers = [
        "Fund_Code",
        "Fund_Description",
        "Folio_Number",
        "Investor_Name",
        "PAN_No",
        "Scheme_Code",
        "Scheme_Description",
        "Transaction_Type",
        "Trxn_Ref_No",
        "Trade_Date",
        "Post_Date",
        "Gross_Amount",
        "Units_Allotted",
        "Price_NAV",
        "Channel",
        "Notes",
    ]
    with path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(headers)
        for r in rows:
            writer.writerow(
                [
                    r["amc_code"],
                    r["amc_name"],
                    r["folio"],
                    r["name"],
                    r["pan"],
                    r["sch_code"],
                    r["scheme_name"],
                    r["tx_type"],
                    r["ref_no"],
                    r["tx_date"],
                    r["process_date"],
                    r["amount"],
                    r["units"],
                    r["nav"],
                    r["mode"],
                    r["remark"],
                ]
            )


def write_franklin_xlsx(path: Path, rows: list[dict[str, object]]) -> None:
    """Write a Franklin-style transaction XLSX workbook."""
    wb = Workbook()
    ws = wb.active
    ws.title = "Transactions"

    headers = [
        "AMC",
        "Folio ID",
        "Account Holder",
        "Tax ID (PAN)",
        "Product Code",
        "Fund Name",
        "Tx Type",
        "Ref No",
        "Tx Date",
        "Value Date",
        "Tx Amount",
        "Unit Balance Change",
        "Unit Price",
        "Mode",
        "Remarks",
    ]
    ws.append(headers)

    for r in rows:
        ws.append(
            [
                r["amc_name"],
                r["folio"],
                r["name"],
                r["pan"],
                r["sch_code"],
                r["scheme_name"],
                r["tx_type"],
                r["ref_no"],
                r["tx_date"],
                r["process_date"],
                r["amount"],
                r["units"],
                r["nav"],
                r["mode"],
                r["remark"],
            ]
        )

    wb.save(path)


def main() -> None:
    Faker.seed(SEED)
    fake = Faker("en_IN")
    rng = random.Random(SEED)

    OUT_DIR.mkdir(parents=True, exist_ok=True)

    cams_rows = generate_transactions(
        fake=fake,
        rng=rng,
        schemes=CAMS_SCHEMES,
        tag="CAMS",
        tx_types={
            "purchase": ["Purchase", "Additional Purchase"],
            "sip": ["SIP", "Systematic Investment"],
            "redemption": ["Redemption", "Partial Redemption"],
            "switch": ["Switch In"],
            "switch_in": ["Switch In"],
            "switch_out": ["Switch Out"],
        },
    )
    write_cams_csv(OUT_DIR / "cams_transactions_sample.csv", cams_rows)

    kfintech_rows = generate_transactions(
        fake=fake,
        rng=rng,
        schemes=KFINTECH_SCHEMES,
        tag="KFIN",
        tx_types={
            "purchase": ["PUR", "ADDPUR"],
            "sip": ["SIN", "SIP_PUR"],
            "redemption": ["RED", "RED_PART"],
            "switch": ["SWI"],
            "switch_in": ["SWI"],
            "switch_out": ["SWO"],
        },
    )
    write_kfintech_csv(OUT_DIR / "kfintech_transactions_sample.csv", kfintech_rows)

    franklin_rows = generate_transactions(
        fake=fake,
        rng=rng,
        schemes=FRANKLIN_SCHEMES,
        tag="FTI",
        tx_types={
            "purchase": ["Fresh Purchase", "Additional Purchase"],
            "sip": ["SIP Purchase"],
            "redemption": ["Redemption"],
            "switch": ["Switch-In"],
            "switch_in": ["Switch-In"],
            "switch_out": ["Switch-Out"],
        },
    )
    write_franklin_xlsx(OUT_DIR / "franklin_transactions_sample.xlsx", franklin_rows)


if __name__ == "__main__":
    main()
