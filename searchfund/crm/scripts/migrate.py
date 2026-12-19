"""One-time move of the outreach tracker into the Google Sheet.

Runs build_tracker.py first, which pulls everything typed in outreach_tracker.xlsx back into the CSVs, then
writes each CSV to its own tab. Refuses to run while Excel has the workbook open, and refuses to write into
a tab that already has data, so it can never overwrite the sheet."""
import csv, subprocess, sys
from pathlib import Path
import gsheet

ROOT = Path.home() / "project-audit"
sys.path.insert(0, str(ROOT / "scripts"))
import fit  # noqa: E402

# Project Audit's CONVENTIONS.md keeps every path in scripts/paths.py. Before that file exists, the CSVs sit at the root.
try:
    import paths  # noqa: E402
    CSV = {n: Path(getattr(paths, n.upper())) for n in ("firms", "people", "sent_log", "texts", "do_not_contact")}
    TRACKER = Path(paths.TRACKER)
except (ImportError, AttributeError):
    CSV = {n: ROOT / f"{n}.csv" for n in ("firms", "people", "sent_log", "texts", "do_not_contact")}
    TRACKER = ROOT / "outreach_tracker.xlsx"

if (TRACKER.parent / f"~${TRACKER.name}").exists():
    raise SystemExit(f"{TRACKER.name} is open in Excel. Save it, close it, and run again.")
subprocess.run([sys.executable, str(ROOT / "scripts/build_tracker.py")], cwd=ROOT, check=True)

def rows(name): return list(csv.DictReader(open(CSV[name])))

firms = rows("firms")
w = fit.load()
for r in firms:
    sc = fit.score(r, w)
    r["fit_score"] = "" if sc is None else sc
TABS = {
    "Firms": firms,
    "People": rows("people"),
    "Outreach": rows("sent_log"),
    "Texts": rows("texts"),
    "DoNotContact": rows("do_not_contact"),
    "Weights": [{"key": k, "value": w[k], "label": lbl, "note": note} for k, lbl, _, note in fit.SETTINGS],
}

have = gsheet.tabs()
for t in TABS:
    if t in have and gsheet.call(f"/values/{t}!A1:A2").get("values"):
        raise SystemExit(f"Tab {t} already has data. Nothing was written.")
new = [{"addSheet": {"properties": {"title": t, "gridProperties": {"frozenRowCount": 1}}}} for t in TABS if t not in have]
if new: gsheet.call(":batchUpdate", "POST", {"requests": new})
for t, data in TABS.items():
    hdr = list(data[0].keys())
    gsheet.call(f"/values/{t}!A1", "PUT", {"values": [hdr] + [[str(r.get(c, "")) for c in hdr] for r in data]},
                valueInputOption="RAW")
    print(f"{t}: {len(data)} rows")
