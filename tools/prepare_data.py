"""Prepare data/agents.json from the sample agent CSVs (local prep only).

Reads an "agent network directory" CSV and a "Transactions" CSV, strips all
personal/operational columns (owner name, phone, GPS precision/altitude,
detailed address, wallet balances), canonicalizes Arabic/English state
names to geoBoundaries shapeNames, aggregates transactions to one row per
agent, and writes {agents, daily} JSON consumed by js/main.js.

The canonical_state() rules here are mirrored in js/main.js — keep the
alias tables and normalization identical (parity is covered by tests).
"""
import argparse
import csv
import json
import re
import sys
from pathlib import Path

# Arabic remainder (after stripping the ولاية/الولاية prefix) -> shapeName.
ARABIC_STATE_ALIASES = {
    "الخرطوم": "Khartoum",
    "الجزيرة": "Gezira",
    "البحر الأحمر": "Red Sea",
    "كسلا": "Kassala",
    "القضارف": "Gedaref",
    "نهر النيل": "River Nile",
    "الشمالية": "Northern",
    "سنار": "Sennar",
    "النيل الأبيض": "White Nile",
    "النيل الأزرق": "Blue Nile",
    "جنوب كردفان": "South Kordofan",
    "شمال كردفان": "North Kordofan",
    "غرب كردفان": "West Kordofan",
    "جنوب دارفور": "South Darfur",
    "شمال دارفور": "North Darfur",
    "شرق دارفور": "East Darfur",
    "وسط دارفور": "Central Darfur",
    "غرب دارفور": "West Darfur",
}

# Normalized English key (lowercase, [a-z0-9] only) -> shapeName.
ENGLISH_STATE_ALIASES = {
    "ajjazirah": "Gezira", "aljazirah": "Gezira", "gezira": "Gezira",
    "gedaref": "Gedaref", "alqadarif": "Gedaref",
    "bluenile": "Blue Nile",
    "centraldarfur": "Central Darfur", "eastdarfur": "East Darfur",
    "kassala": "Kassala", "khartoum": "Khartoum",
    "northdarfur": "North Darfur",
    "northkordofan": "North Kordofan", "northkurdufan": "North Kordofan",
    "northern": "Northern", "redsea": "Red Sea",
    "rivenile": "River Nile", "rivernile": "River Nile",
    "sennar": "Sennar", "southdarfur": "South Darfur",
    "southkordofan": "South Kordofan", "southkurdufan": "South Kordofan",
    "westdarfur": "West Darfur",
    "westkordofan": "West Kordofan", "westkurdufan": "West Kordofan",
    "whitenile": "White Nile",
}


def _norm_key(value):
    return re.sub(r"[^a-z0-9]", "", str(value or "").lower())


def _norm_arabic(value):
    text = str(value or "")
    text = text.replace("ـ", "")  # tatweel
    for src, dst in (("أ", "ا"), ("إ", "ا"), ("آ", "ا"), ("ى", "ي"), ("ة", "ه")):
        text = text.replace(src, dst)
    return re.sub(r"\s+", " ", text).strip()


ARABIC_NORMALIZED = {_norm_arabic(k): v for k, v in ARABIC_STATE_ALIASES.items()}


def canonical_state(raw, shape_names=()):
    text = str(raw or "").strip()
    if not text:
        return ""
    shape_by_key = {_norm_key(name): name for name in shape_names}
    key = _norm_key(text)
    if key in shape_by_key:
        return shape_by_key[key]
    remainder = re.sub(r"^(ولاية|الولاية)\s*", "", text)
    alias = ARABIC_NORMALIZED.get(_norm_arabic(remainder))
    if alias:
        return alias
    if key in ENGLISH_STATE_ALIASES:
        return ENGLISH_STATE_ALIASES[key]
    return text


def pick(row, names):
    lowered = {str(k).strip().lower(): v for k, v in row.items()}
    for name in names:
        value = lowered.get(name.strip().lower())
        if value is not None and str(value).strip() != "":
            return str(value).strip()
    return ""


def to_float(value):
    try:
        return float(str(value).strip().replace(",", ""))
    except (TypeError, ValueError):
        return None


def load_agents(directory_csv, shape_names):
    agents = []
    skipped = 0
    with open(directory_csv, encoding="utf-8-sig", newline="") as handle:
        for row in csv.DictReader(handle):
            code = pick(row, ["code", "Agent Code", "shortcode", "Short Code"])
            name = pick(row, ["name", "Agent / Office Name", "Shop Name (Arabic)"])
            if not code and not name:
                continue
            lat = to_float(pick(row, ["latitude", "Latitude"]))
            lng = to_float(pick(row, ["longitude", "Longitude"]))
            if lat is None or lng is None or (lat == 0 and lng == 0) or abs(lat) > 90 or abs(lng) > 180:
                skipped += 1
                continue
            agents.append({
                "code": code,
                "name": name,
                "entityType": pick(row, ["entityType", "Entity Type"]),
                "parentDealer": pick(row, ["parentDealer", "Parent Dealer Code", "Parent Dealer"]),
                "parentFranchise": pick(row, ["parentFranchise", "Parent Franchise"]),
                "networkStatus": pick(row, ["networkStatus", "Network Status"]),
                "state": canonical_state(pick(row, ["state", "State"]), shape_names),
                "locality": pick(row, ["locality", "Locality / Nearby Settlement", "Nearest Town / City"]),
                "latitude": lat,
                "longitude": lng,
                "txnWallet": {"id": "", "status": "", "balance": 0},
            })
    return agents, skipped


def aggregate_transactions(transactions_csv):
    totals = {}
    with open(transactions_csv, encoding="utf-8-sig", newline="") as handle:
        for row in csv.DictReader(handle):
            code = pick(row, ["shortcode", "Agent Code", "code"])
            date = pick(row, ["event_dt", "event date", "date", "transaction date"])[:10]
            if not code or not date:
                continue
            entry = totals.setdefault(code, {"agentCode": code, "date": "", "count": 0.0, "value": 0.0})
            entry["count"] += to_float(pick(row, ["Transactions Count", "Transaction Count", "Count"])) or 0.0
            entry["value"] += to_float(pick(row, ["Transactions Amount", "Transaction Amount", "Amount"])) or 0.0
            entry["date"] = max(entry["date"], date)
    return [totals[code] for code in sorted(totals)]


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--directory", required=True)
    parser.add_argument("--transactions", required=True)
    parser.add_argument("--geojson", required=True)
    parser.add_argument("--out", required=True)
    args = parser.parse_args(argv)

    geo = json.loads(Path(args.geojson).read_text(encoding="utf-8"))
    shape_names = [f["properties"]["shapeName"] for f in geo["features"]]
    agents, skipped = load_agents(args.directory, shape_names)
    daily = aggregate_transactions(args.transactions)
    known = {a["code"].lower() for a in agents}
    daily = [d for d in daily if d["agentCode"].lower() in known]

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"agents": agents, "daily": daily}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"Wrote {out}: {len(agents)} agents ({skipped} skipped), {len(daily)} daily rows")
    return 0


if __name__ == "__main__":
    sys.exit(main())
