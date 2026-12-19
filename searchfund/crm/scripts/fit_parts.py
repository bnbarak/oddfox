"""Points per fit factor for one firm row (JSON in argv[1]), using project-audit's fit.py so the numbers always
match fit_score. Each factor is scored alone, at 1000x weight, to read its share without rounding."""
import json, sys
from pathlib import Path
sys.path.insert(0, str(Path.home() / "project-audit" / "scripts"))
import fit  # noqa: E402

r = json.loads(sys.argv[1])
w = fit.load()
keys = [k for k, _ in fit.FACTORS]
out = []
for k, label in fit.FACTORS:
    solo = {**w, **{x: 0 for x in keys}, k: w[k] * 1000}
    s = fit.score(r, solo)
    out.append({"key": k, "label": label, "max": w[k], "points": None if s is None else round(s / 1000, 1)})
gate = ""
if (r.get("independent_yn") or "").upper() == "N": gate = "Not independent"
elif (r.get("red_flag_level") or "").lower() == "serious": gate = "Serious red flag"
print(json.dumps({"score": fit.score(r, w), "gate": gate, "factors": out,
                  "w": {k: w[k] for k in ("target_plans", "full_year", "partial_year", "staff_full", "staff_partial", "fee_full")}}))
