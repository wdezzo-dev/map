import csv
import json
import pathlib
import subprocess
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
BUFF = pathlib.Path(r"C:\Users\wdezzo\Desktop\dashboard report\Report\full_dashboard - buff")
DIRECTORY = BUFF / "data" / "csv" / "monthly" / "agent network directory.csv"
TRANSACTIONS = BUFF / "data" / "csv" / "monthly" / "Transactions.csv"
GEOJSON = ROOT / "data" / "sudan-states.geojson"


def run_prep(out_path):
    result = subprocess.run(
        [sys.executable, str(ROOT / "tools" / "prepare_data.py"),
         "--directory", str(DIRECTORY), "--transactions", str(TRANSACTIONS),
         "--geojson", str(GEOJSON), "--out", str(out_path)],
        capture_output=True, text=True)
    assert result.returncode == 0, result.stderr
    return json.loads(pathlib.Path(out_path).read_text(encoding="utf-8"))


class TestPrepareData(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp()
        cls.data = run_prep(pathlib.Path(cls.tmp) / "agents.json")

    def test_sample_csv_generates_50_agents(self):
        self.assertEqual(len(self.data["agents"]), 50)
        self.assertEqual(len(self.data["daily"]), 50)
        dir_codes = set()
        with open(DIRECTORY, encoding="utf-8-sig") as f:
            for row in csv.DictReader(f):
                if row["shortcode"].strip():
                    dir_codes.add(row["shortcode"].strip())
        self.assertEqual({a["code"] for a in self.data["agents"]}, dir_codes)
        self.assertEqual({d["agentCode"] for d in self.data["daily"]}, dir_codes)

    def test_no_personal_fields(self):
        raw = pathlib.Path(self.tmp, "agents.json").read_text(encoding="utf-8")
        with open(DIRECTORY, encoding="utf-8-sig") as f:
            for row in csv.DictReader(f):
                owner = (row.get("Owner Full Name") or "").strip()
                phone = (row.get("Phone / WhatsApp Number") or "").strip()
                if owner:
                    self.assertNotIn(owner, raw)
                if phone:
                    self.assertNotIn(phone, raw)
        for forbidden in ("Owner Full Name", "Phone", "GPS Altitude",
                          "GPS Precision", "Detailed Shop Address", "Shop GPS Location"):
            self.assertNotIn(forbidden, raw)

    def test_arabic_states_canonicalized(self):
        geo = json.loads(GEOJSON.read_text(encoding="utf-8"))
        shape_names = {f["properties"]["shapeName"] for f in geo["features"]}
        by_code = {a["code"]: a for a in self.data["agents"]}
        with open(DIRECTORY, encoding="utf-8-sig") as f:
            for row in csv.DictReader(f):
                code = row["shortcode"].strip()
                self.assertIn(by_code[code]["state"], shape_names, code)
        # Spot-check two known Arabic states by locality-independent lookup:
        with open(DIRECTORY, encoding="utf-8-sig") as f:
            rows = list(csv.DictReader(f))
        khartoum = [r for r in rows if r["State"].strip() == "ولاية الخرطوم"]
        self.assertTrue(khartoum)
        for r in khartoum:
            self.assertEqual(by_code[r["shortcode"].strip()]["state"], "Khartoum")
        gezira = [r for r in rows if r["State"].strip() == "ولاية الجزيرة"]
        for r in gezira:
            self.assertEqual(by_code[r["shortcode"].strip()]["state"], "Gezira")

    def test_coordinates_sane(self):
        for a in self.data["agents"]:
            self.assertTrue(8 <= a["latitude"] <= 23, a)
            self.assertTrue(21 <= a["longitude"] <= 40, a)
            self.assertNotEqual((a["latitude"], a["longitude"]), (0, 0), a)

    def test_daily_aggregation(self):
        daily = {d["agentCode"]: d for d in self.data["daily"]}
        # Independent recomputation for every code
        totals = {}
        with open(TRANSACTIONS, encoding="utf-8-sig") as f:
            for row in csv.DictReader(f):
                code = (row.get("shortcode") or "").strip()
                date = (row.get("event_dt") or "").strip()[:10]
                if not code or not date:
                    continue
                t = totals.setdefault(code, {"count": 0.0, "value": 0.0, "date": ""})
                t["count"] += float(row.get("Transactions Count") or 0)
                t["value"] += float(row.get("Transactions Amount") or 0)
                t["date"] = max(t["date"], date)
        for code, t in totals.items():
            self.assertIn(code, daily, code)
            self.assertAlmostEqual(daily[code]["count"], t["count"], places=6)
            self.assertAlmostEqual(daily[code]["value"], t["value"], places=2)
            self.assertEqual(daily[code]["date"], t["date"])


if __name__ == "__main__":
    unittest.main()
