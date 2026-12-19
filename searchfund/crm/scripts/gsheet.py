"""Google Sheet access for the CRM: the sheet is the database. Acts as the CRM's service account through the
normal gcloud login (see README)."""
import time, json, os, subprocess, urllib.error, urllib.parse, urllib.request

SHEET_ID = os.environ.get("CRM_SHEET_ID", "1ivWSmO6QMfGFIoZljjWI1H3JXL5L_2pp8ON8dplNEKA")
# Settings that name a person (the gcloud account) live in .env.local, which git ignores.
_env = os.path.join(os.path.dirname(__file__), "..", ".env.local")
if os.path.exists(_env):
    for line in open(_env):
        k, sep, v = line.strip().partition("=")
        if sep and not k.startswith("#"): os.environ.setdefault(k.strip(), v.strip().strip('"'))
SERVICE_ACCOUNT = os.environ.get("CRM_SERVICE_ACCOUNT", "oddfox-crm@oddfox-crm-101123.iam.gserviceaccount.com")
ACCOUNT = [f"--account={os.environ['CRM_GCLOUD_ACCOUNT']}"] if os.environ.get("CRM_GCLOUD_ACCOUNT") else []
API = f"https://sheets.googleapis.com/v4/spreadsheets/{SHEET_ID}"
_token = None


def token():
    """Sheets token for the service account, minted with the normal `gcloud auth print-access-token`."""
    global _token
    if not _token:
        me = subprocess.run(["gcloud", "auth", "print-access-token", *ACCOUNT], check=True, text=True,
                            capture_output=True).stdout.strip()
        req = urllib.request.Request(
            f"https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/{SERVICE_ACCOUNT}:generateAccessToken",
            data=json.dumps({"scope": ["https://www.googleapis.com/auth/spreadsheets"]}).encode(),
            headers={"Authorization": f"Bearer {me}", "Content-Type": "application/json"})
        try: _token = json.loads(urllib.request.urlopen(req).read())["accessToken"]
        except urllib.error.HTTPError as e: raise SystemExit(f"Could not act as {SERVICE_ACCOUNT}: {e.code} {e.read().decode()[:300]}")
    return _token


def call(path="", method="GET", body=None, **q):
    url = API + path + ("?" + urllib.parse.urlencode(q, doseq=True) if q else "")
    req = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Authorization": f"Bearer {token()}", "Content-Type": "application/json"})
    for wait in (15, 30, 60, 60, 60, 0):          # Sheets allows 60 writes a minute; wait out a 429
        try: return json.loads(urllib.request.urlopen(req).read() or b"{}")
        except urllib.error.HTTPError as e:
            if e.code == 429 and wait: time.sleep(wait); continue
            raise SystemExit(f"Sheets API {e.code}: {e.read().decode()[:400]}")


def tabs(): return {s["properties"]["title"]: s["properties"] for s in call(fields="sheets.properties")["sheets"]}


def read(tab):
    """Rows of a tab as dicts keyed by the header row."""
    v = call(f"/values/{urllib.parse.quote(tab)}").get("values", [])
    if not v: return []
    h = v[0]
    return [dict(zip(h, r + [""] * (len(h) - len(r)))) for r in v[1:]]


def append(tab, rows):
    """Append dicts to a tab, in its header's column order. Never touches existing rows."""
    h = call(f"/values/{urllib.parse.quote(tab)}!1:1").get("values", [[]])[0]
    vals = [[str(r.get(c, "")) for c in h] for r in rows]
    if vals: call(f"/values/{urllib.parse.quote(tab)}!A1:append", "POST", {"values": vals},
                  valueInputOption="RAW", insertDataOption="INSERT_ROWS")


def write(tab, header, rows):
    """Replace a whole tab (creating it if needed) with a header row and dicts. Only for tabs a script owns."""
    if tab not in tabs():
        call(":batchUpdate", "POST", {"requests": [{"addSheet": {"properties": {"title": tab, "gridProperties": {"frozenRowCount": 1}}}}]})
    call(f"/values/{urllib.parse.quote(tab)}:clear", "POST", {})
    call(f"/values/{urllib.parse.quote(tab)}!A1", "PUT", {"values": [header] + [[str(r.get(c, "")) for c in header] for r in rows]},
         valueInputOption="RAW")
