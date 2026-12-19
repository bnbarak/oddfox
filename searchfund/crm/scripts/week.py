"""Email sequences: a first email, then three follow-ups, each 5 business days (one work week) after the last, as replies in the same
thread. Each sender address has a daily quota (Senders tab). The plan lives in the Queue tab of the sheet.

    python3 scripts/week.py plan            # (re)build the Queue: every firm's next touches, within quotas. Sends nothing.
    python3 scripts/week.py schedule        # dry run of what would be scheduled in Resend
    python3 scripts/week.py schedule --go   # schedule the planned Resend emails
    python3 scripts/week.py retime [--go]   # spread already-scheduled emails over 8:30-16:30 ET (send_time)
    python3 scripts/week.py stop            # cancel scheduled follow-ups for firms that replied, bounced or are out

Follow-ups stop on any reply from the firm's domain, a bounce, a firm status of replied/meeting/loi/out, or a
do_not_contact match. Every message is checked against do_not_contact twice, the second time right before its API
call. Every scheduled or cancelled email is appended to sent_log.csv and the Outreach tab; nothing is rewritten.
"""
import hashlib, csv, datetime as dt, html, io, json, re, subprocess, sys, time, urllib.error, urllib.request
from pathlib import Path
from zoneinfo import ZoneInfo
import gsheet

ROOT = Path.home() / "project-audit"
sys.path.insert(0, str(ROOT / "scripts"))
import do_not_contact, outreach_log  # noqa: E402

ET = ZoneInfo("America/New_York")
GAP = 5                                    # business days between touches: one email per firm per work week
STEPS = {1: "email v2", 2: "followup 1 v2", 3: "followup 2 v3", 4: "followup 3 v2"}
HOLIDAYS = {dt.date(2026, 12, 24), dt.date(2026, 12, 25), dt.date(2026, 12, 31), dt.date(2027, 1, 1), dt.date(2027, 1, 18)}
DEFAULT_QUOTA = {"bn@oddfox.ai": 8, "owner@oddfox.ai": 8, "barak@seaworthhq.com": 4, "barak@tryseaworth.com": 4,
                 "barak@theseaworth.com": 4, "barak@seaworth.io": 4}
DONE = {"replied", "meeting", "loi", "out"}
QUEUE = ["key", "firm", "step", "channel", "sender", "to", "cc", "greeting", "short", "subject", "send_at", "status",
         "approved", "message_id", "note", "fit", "body"]
# status: planned → scheduled (in Resend) → cancelled; "gmail" = first email went from Gmail, reply from there by hand.
# approved: "yes" once Barak approved this exact email in the CRM. schedule only sends approved rows. A replan keeps the
# approval only while recipient and body are unchanged.
EAST = {"NY", "NJ", "CT", "PA", "MA", "MD", "DE", "RI", "NH", "VT", "ME", "VA", "DC", "NC", "SC", "GA", "FL"}
NOW = dt.datetime.now(dt.timezone.utc)


def workday(d):
    return d.weekday() < 5 and d not in HOLIDAYS


def add_workdays(d, n):
    while n:
        d += dt.timedelta(days=1)
        n -= workday(d)
    return d


def first_workday_after(d):
    return add_workdays(d, 1)


def possessive(s): return s + ("'" if s.endswith("s") else "'s")


def short_from(subject, firm):
    m = re.match(r"Confidential question about (.+)", subject) or re.match(r"(.+?)'s? .*audit practice", subject)
    return m.group(1) if m else firm


def domain(a): return do_not_contact.domain(a)


def resend(path, body=None, method=None):
    global KEY
    if "KEY" not in globals():
        KEY = subprocess.run(["gcloud", "secrets", "versions", "access", "latest", "--secret=RESEND_API_KEY",
                              "--project", "maine-507401"], capture_output=True, text=True, check=True).stdout.strip()
    req = urllib.request.Request("https://api.resend.com" + path, method=method or ("POST" if body is not None else "GET"),
                                 data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Authorization": f"Bearer {KEY}", "Content-Type": "application/json", "User-Agent": "oddfox-crm"})
    return json.loads(urllib.request.urlopen(req).read() or b"{}")


def resend_all(path):
    out, after = [], ""
    for _ in range(20):
        page = resend(f"{path}?limit=100" + (f"&after={after}" if after else ""))
        out += page.get("data", [])
        if not page.get("has_more") or not page.get("data"): break
        after = page["data"][-1]["id"]
    return out


def stopped_firms(firms, log):
    """firm -> reason its sequence stops."""
    out = {}
    for f in firms:
        if f.get("status") in DONE: out[f["firm"]] = f["status"]
    for r in log:
        if r.get("reply"): out.setdefault(r["firm"], "replied")
        if "bounce" in (r.get("delivery") or "").lower(): out.setdefault(r["firm"], "bounced")
    try:
        received = {domain(e.get("from", "")) for e in resend_all("/emails/receiving")}
        bounced = {domain((e.get("to") or [""])[0]) for e in resend_all("/emails") if e.get("last_event") in ("bounced", "complained")}
    except Exception as e:
        raise SystemExit(f"Could not read Resend to check replies, so nothing changes: {e}")
    for r in log:
        d = domain(r.get("to", ""))
        if not d: continue
        if d in received: out.setdefault(r["firm"], "replied")
        if d in bounced: out.setdefault(r["firm"], "bounced")
    return out


def blocked(firm, to, cc):
    try: do_not_contact.check(firm, [to, cc]); return ""
    except do_not_contact.Blocked as e: return f"do not contact: {e}"


def quotas():
    rows = gsheet.read("Senders") if "Senders" in gsheet.tabs() else []
    if not rows:
        rows = [{"address": a, "daily_quota": q} for a, q in DEFAULT_QUOTA.items()]
        gsheet.write("Senders", ["address", "daily_quota"], rows)
    return {r["address"].strip().lower(): int(r["daily_quota"] or 0) for r in rows if r.get("address")}


def region(state):
    return "in NY/NJ/CT" if state in ("NY", "NJ", "CT") else "on the East Coast" if state in EAST else "in the US"


def texts(): return {x["version"]: x for x in csv.DictReader(open(ROOT / "texts.csv"))}


def first_body(d, firm_row):
    t = texts()[d.get("text_version") or "email v3"]
    return t["body"].format(greeting=d["greeting"], firm=d["short"], n=d["n"], fact=d.get("fact", ""),
                            region=region((firm_row or {}).get("location_state", ""))).replace("  ", " ").replace(" \n", "\n")


def followup_body(step, s):
    return texts()[STEPS[step]]["body"].format(greeting=s["greeting"] or "Hi,", firm=s["short"])


def send_time(sender, day, n, quota):
    """The n-th send of the day for this address, spread over 8:30-16:30 ET with a few minutes of jitter,
    and the addresses staggered so no two go out at the same minute."""
    q = max(quota.get(sender, 1), 1)
    gap = 480 / q
    i = sorted(quota).index(sender) if sender in quota else 0
    jitter = int(hashlib.md5(f"{sender}|{day}|{n}".encode()).hexdigest(), 16) % 13 - 6
    minutes = (n - 1) * gap + (i + 0.5) * gap / (len(quota) or 1) + jitter
    at = dt.datetime.combine(day, dt.time(8, 30), ET) + dt.timedelta(minutes=max(0, min(479, round(minutes))))
    return at.astimezone(dt.timezone.utc).replace(microsecond=0)


def retime(go):
    """Move already-scheduled emails onto send_time() slots, keeping each one's day and sender."""
    rows = gsheet.read("Queue")
    quota = quotas()
    groups = {}
    for r in rows:
        if r["status"] != "scheduled" or not r["message_id"]: continue
        at = dt.datetime.fromisoformat(r["send_at"])
        if at < NOW + dt.timedelta(minutes=15): continue
        groups.setdefault((r["sender"], at.astimezone(ET).date()), []).append(r)
    changes = []
    for (sender, day), rs in sorted(groups.items()):
        for n, r in enumerate(sorted(rs, key=lambda r: r["send_at"]), start=1):
            new = send_time(sender, day, n, quota).isoformat()
            if new != dt.datetime.fromisoformat(r["send_at"]).isoformat(): changes.append((r, new))
    for r, new in changes:
        print(f"{r['send_at'][:16]} -> {new[:16]}  {r['sender']:22} {r['firm'][:34]} step {r['step']}")
    if not go:
        print(f"\nDry run: {len(changes)} emails would move. Add --go."); return
    done = {}
    for r, new in changes:
        try: resend(f"/emails/{r['message_id']}", {"scheduled_at": new}, method="PATCH"); done[r["key"]] = dict(send_at=new)
        except urllib.error.HTTPError as e: print("could not move", r["firm"], r["step"], e.code, e.read().decode()[:200])
        time.sleep(0.25)
    gsheet_set_many(done)
    print(f"{len(done)} moved")


def plan():
    firms = gsheet.read("Firms")
    by_name = {f["firm"]: f for f in firms}
    log = outreach_log.read()
    stop = stopped_firms(firms, log)
    quota = quotas()
    senders = [a for a, q in quota.items() if q > 0]
    old = {r["key"]: r for r in (gsheet.read("Queue") if "Queue" in gsheet.tabs() else [])}
    keep = {k: r for k, r in old.items() if r["status"] in ("scheduled", "cancelled", "sent")}

    def fit(name):
        try: return float(by_name.get(name, {}).get("fit_score") or 0)
        except ValueError: return 0

    # Every firm's sequence: the first email from sent_log, or a draft from any batch file not yet sent.
    seq = {}
    for r in log:
        if r["channel"] == "email" and r["status"].startswith("sent") and r["firm"] not in seq:
            seq[r["firm"]] = dict(firm=r["firm"], sender=r["sender"], to=r["to"], cc=r.get("cc", ""), greeting=r.get("greeting", ""),
                                  subject=r["subject"], short=short_from(r["subject"], r["firm"]), first=dt.date.fromisoformat(r["date"]),
                                  channel="gmail" if r["sender"] == "Gmail" else "resend")
    for path in sorted((ROOT / "emails").glob("batch_*.json")):
        for b in json.load(open(path)):
            if b["firm"] in seq or (b.get("status") == "dropped"): continue
            seq[b["firm"]] = dict(firm=b["firm"], sender=b.get("sender") or "", to=b["to"], cc=b.get("cc", ""), greeting=b["greeting"],
                                  subject=f"{possessive(b['short'])} {b['kind']}", short=b["short"], first=None, channel="resend",
                                  draft=b)

    load = {}                                # (sender, date) -> sends, starting from what is already scheduled
    for r in keep.values():
        if r["status"] == "scheduled" and r["send_at"]:
            k = (r["sender"], dt.datetime.fromisoformat(r["send_at"]).astimezone(ET).date()); load[k] = load.get(k, 0) + 1
    tomorrow = first_workday_after(NOW.astimezone(ET).date())

    def free_day(sender, day):
        while load.get((sender, day), 0) >= quota.get(sender, 0):
            day = first_workday_after(day)
        return day

    def slot(sender, day):
        day = free_day(sender, day)
        n = load[(sender, day)] = load.get((sender, day), 0) + 1
        return send_time(sender, day, n, quota)

    def pick_sender():
        """The address with the earliest open slot; on a tie, the one with the most room left that day."""
        best = min(senders, key=lambda a: (free_day(a, tomorrow), load.get((a, free_day(a, tomorrow)), 0) - quota[a]))
        return best

    out = dict(keep)
    # Firms already emailed first (their follow-ups are due), then new firms by fit score.
    order = sorted(seq.values(), key=lambda s: (s["first"] is None, s["first"] or dt.date.min, -fit(s["firm"]), s["firm"]))
    for s in order:
        prev = s["first"]
        why = stop.get(s["firm"]) or blocked(s["firm"], s["to"], s["cc"])
        if not why and s["channel"] == "resend" and not s["first"] and not s["sender"]:
            s["sender"] = pick_sender()
        if not why and s["channel"] == "resend" and s["sender"] not in quota: why = f"{s['sender']} has no quota in Senders"
        for step in sorted(STEPS):
            key = f"{s['firm']}|{step}"
            if step == 1 and s["first"]: continue
            if key in keep:
                if keep[key]["send_at"]: prev = dt.datetime.fromisoformat(keep[key]["send_at"]).astimezone(ET).date()
                continue
            body = first_body(s["draft"], by_name.get(s["firm"])) if step == 1 else followup_body(step, s)
            row = dict(key=key, firm=s["firm"], step=step, channel=s["channel"], sender=s["sender"], to=s["to"], cc=s["cc"],
                       greeting=s["greeting"], short=s["short"], subject=s["subject"] if step == 1 else f"Re: {s['subject']}",
                       fit=by_name.get(s["firm"], {}).get("fit_score", ""), body=body)
            o = old.get(key, {})
            if o.get("approved") == "yes" and o.get("body") == body and o.get("to") == s["to"] and o.get("sender") == s["sender"]:
                row["approved"] = "yes"
            if why:
                out[key] = dict(row, status="skipped", note=why); continue
            due = max(add_workdays(prev, GAP) if prev else tomorrow, tomorrow)
            if s["channel"] == "gmail":
                out[key] = dict(row, status="gmail", send_at=dt.datetime.combine(due, dt.time(9), ET).astimezone(dt.timezone.utc).isoformat(),
                                note="first email went from Gmail: reply there")
                prev = due; continue
            at = slot(s["sender"], due)
            out[key] = dict(row, status="planned", send_at=at.isoformat())
            prev = at.astimezone(ET).date()

    rows = sorted(out.values(), key=lambda r: (r.get("send_at") or "9", r["sender"]))
    gsheet.write("Queue", QUEUE, rows)
    show(rows, quota)


def show(rows, quota):
    days = {}
    for r in rows:
        if r["status"] in ("planned", "scheduled", "gmail"):
            d = dt.datetime.fromisoformat(r["send_at"]).astimezone(ET).date()
            days.setdefault(d, []).append(r)
    for d in sorted(days):
        print(f"\n{d:%a %b %d}")
        per = {}
        for r in days[d]: per.setdefault(r["sender"], []).append(r)
        for sender, rs in sorted(per.items()):
            q = quota.get(sender)
            print(f"  {sender:24} {len(rs)}{f'/{q}' if q else ''}  " + ", ".join(f"{r['short']} ({r['step']})" for r in rs))
    skipped = [r for r in rows if r["status"] == "skipped"]
    if skipped:
        print("\nNot sending:")
        for r in skipped: print(f"  {r['firm']} step {r['step']}: {r['note']}")


def render(r, first_text=None):
    text = r["body"]
    if int(r["step"]) > 1 and first_text:
        text += "\n\n> " + first_text.strip().replace("\n", "\n> ")
    return text


def to_html(text):
    return '<div style="font-family:Arial,sans-serif;font-size:14px;color:#222">' + "".join(
        "<p>" + html.escape(p).replace("\n", "<br>").replace("oddfox.ai", "oddfox&#8203;.ai") + "</p>" for p in text.split("\n\n")) + "</div>"


def thread_id(firm, sender): return f"<{re.sub(r'[^a-z0-9]+', '-', firm.lower()).strip('-')}.1@{sender.split('@')[1]}>"


def log_row(r, status, rid, note):
    row = dict(date=NOW.astimezone(ET).date().isoformat(), firm=r["firm"], channel="email", sender=r["sender"], to=r["to"],
               cc=r.get("cc", ""), text_version=STEPS[int(r["step"])], subject=r["subject"], greeting=r["greeting"],
               status=status, message_id=rid, notes=note)
    path = outreach_log.PATH
    if path.read_bytes()[-1:] != b"\n":
        with open(path, "a") as f: f.write("\n")
    buf = io.StringIO(); csv.DictWriter(buf, outreach_log.COLS, extrasaction="ignore", restval="").writerow(row)
    with open(path, "a", newline="") as f: f.write(buf.getvalue())
    gsheet.append("Outreach", [row])


def schedule(go):
    rows = gsheet.read("Queue")
    todo = [r for r in rows if r["status"] == "planned" and r.get("approved") == "yes"]
    horizon = NOW + dt.timedelta(days=29)                       # Resend rejects scheduled_at more than 30 days out
    later = [r for r in todo if dt.datetime.fromisoformat(r["send_at"]) > horizon]
    todo = [r for r in todo if r not in later]
    if later: print(f"{len(later)} planned emails are more than 29 days out; they stay planned for a later run.")
    if only := [a.split("=", 1)[1] for a in sys.argv if a.startswith("--keys=")]:
        todo = [r for r in todo if r["key"] in only[0].split("||")]
    problems = []
    for r in todo:
        if why := blocked(r["firm"], r["to"], r["cc"]): problems.append(f"{r['firm']}: {why}")
        if dt.datetime.fromisoformat(r["send_at"]) < NOW + dt.timedelta(minutes=5): problems.append(f"{r['firm']} step {r['step']} is due in the past")
    first_texts = {}
    for r in todo:
        if int(r["step"]) > 1 and r["firm"] not in first_texts:
            first = next((x for x in outreach_log.read() if x["firm"] == r["firm"] and x["channel"] == "email" and x["message_id"]), None)
            try: first_texts[r["firm"]] = resend(f"/emails/{first['message_id']}").get("text", "") if first else None
            except urllib.error.HTTPError: first_texts[r["firm"]] = None
            if first_texts[r["firm"]] is None:
                first_texts[r["firm"]] = next((x["body"] for x in rows if x["firm"] == r["firm"] and x["step"] == "1"), "")
    for r in todo:
        print(f"{dt.datetime.fromisoformat(r['send_at']).astimezone(ET):%a %b %d %H:%M} ET | {r['sender']:22} | {r['firm'][:34]:34} | step {r['step']} | {r['to']}")
    if problems:
        print("\nStopping, nothing scheduled:"); [print(" -", p) for p in problems]; sys.exit(1)
    if not go:
        print(f"\nDry run: {len(todo)} emails pass the do-not-contact check. Add --go to schedule them."); return
    for r in todo:
        if why := blocked(r["firm"], r["to"], r["cc"]):            # second check, right before the call
            print("BLOCKED", r["firm"], why); continue
        step = int(r["step"])
        text = render(r, first_texts.get(r["firm"]))
        body = {"from": f"Barak Ben Noon <{r['sender']}>", "reply_to": r["sender"], "to": [r["to"]], "subject": r["subject"],
                "text": text, "html": to_html(text), "scheduled_at": r["send_at"]}
        if r["cc"]: body["cc"] = [r["cc"]]
        tid = thread_id(r["firm"], r["sender"])
        body["headers"] = {"Message-ID": tid} if step == 1 else {"In-Reply-To": tid, "References": tid}
        try:
            rid, status = resend("/emails", body)["id"], "scheduled"
        except urllib.error.HTTPError as e:
            rid, status = "", f"error: {e.code} {e.read().decode()[:200]}"
        gsheet_set(r["key"], status=status, message_id=rid)
        log_row(r, status, rid, f"scheduled_at {r['send_at']}")
        print(r["firm"], step, status)
        time.sleep(0.3)


def gsheet_set_many(updates):
    """updates: key -> {column: value}, written in one batch."""
    if not updates: return
    v = gsheet.call("/values/Queue").get("values", [])
    h = v[0]
    data = [{"range": f"Queue!{chr(65 + h.index(k))}{i}", "values": [[val]]}
            for i, row in enumerate(v[1:], start=2) if row and row[0] in updates for k, val in updates[row[0]].items()]
    gsheet.call("/values:batchUpdate", "POST", {"valueInputOption": "RAW", "data": data})


def gsheet_set(key, **vals):
    v = gsheet.call(f"/values/Queue").get("values", [])
    h = v[0]
    for i, row in enumerate(v[1:], start=2):
        if row and row[0] == key:
            for k, val in vals.items():
                c = h.index(k)
                gsheet.call(f"/values/Queue!{chr(65 + c)}{i}", "PUT", {"values": [[val]]}, valueInputOption="RAW")
            return


def stop():
    rows = gsheet.read("Queue")
    halted = stopped_firms(gsheet.read("Firms"), outreach_log.read())
    n = 0
    for r in rows:
        if r["status"] != "scheduled" or r["firm"] not in halted: continue
        if dt.datetime.fromisoformat(r["send_at"]) <= NOW: continue
        try:
            resend(f"/emails/{r['message_id']}/cancel", {})
        except urllib.error.HTTPError as e:
            print("could not cancel", r["firm"], r["step"], e.code, e.read().decode()[:200]); continue
        gsheet_set(r["key"], status="cancelled", note=halted[r["firm"]])
        log_row(r, "cancelled", r["message_id"], f"follow-up cancelled: {halted[r['firm']]}")
        print("cancelled", r["firm"], "step", r["step"], "-", halted[r["firm"]]); n += 1
    print(f"{n} cancelled")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "plan": plan()
    elif cmd == "schedule": schedule("--go" in sys.argv)
    elif cmd == "stop": stop()
    elif cmd == "retime": retime("--go" in sys.argv)
    else: print(__doc__)
