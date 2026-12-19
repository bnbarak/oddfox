import { useState } from "react";
import { Link } from "react-router";
import { etDay, etTime, STEP, useApi, type Row } from "./api.ts";

async function setQuota(address: string, daily_quota: string) {
  const r = await fetch("/api/senders", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ address, daily_quota }) });
  if (!r.ok) throw new Error((await r.json()).error ?? r.statusText);
}

export default function Queue() {
  const queue = useApi<Row[]>("/api/queue");
  const senders = useApi<Row[]>("/api/senders");
  const [busy, setBusy] = useState("");
  if (queue.error) return <p className="error">{queue.error}</p>;
  if (!queue.data || !senders.data) return <p className="muted">Loading…</p>;

  const quota = Object.fromEntries(senders.data.map((s) => [s.address, Number(s.daily_quota)]));
  const live = queue.data.filter((r) => ["planned", "scheduled", "gmail"].includes(r.status) && r.send_at);
  const days = new Map<string, Map<string, Row[]>>();
  for (const r of live.sort((a, b) => a.send_at.localeCompare(b.send_at))) {
    const d = etDay(r.send_at);
    if (!days.has(d)) days.set(d, new Map());
    const m = days.get(d)!;
    m.set(r.sender, [...(m.get(r.sender) ?? []), r]);
  }
  const skipped = queue.data.filter((r) => r.status === "skipped" || r.status === "cancelled");
  const count = (s: string) => queue.data!.filter((r) => r.status === s).length;

  const replan = async () => {
    setBusy("Replanning…");
    try {
      const r = await fetch("/api/queue/plan", { method: "POST" });
      if (!r.ok) throw new Error((await r.json()).error);
      queue.set(await (await fetch("/api/queue?fresh=1")).json());
      setBusy("");
    } catch (e) { setBusy(String(e)); }
  };

  return (
    <div className="queue">
      <div className="toolbar">
        <h1>Queue</h1>
        <div className="legend">
          <span className="tag">planned {count("planned")}</span>
          <span className="tag scheduled">scheduled {count("scheduled")}</span>
          <span className="tag gmail">reply from Gmail {count("gmail")}</span>
          <button onClick={replan} disabled={!!busy}>{busy || "Replan"}</button>
        </div>
      </div>
      <p className="muted">First email, then two follow-ups 2 business days apart, in the same thread. A reply or bounce cancels the rest. Daily quota per address:</p>
      <div className="senders">
        {senders.data.map((s) => (
          <label key={s.address}>{s.address}
            <input type="number" min={0} max={50} defaultValue={s.daily_quota}
              onBlur={(e) => e.target.value !== s.daily_quota && setQuota(s.address, e.target.value).then(() => senders.set(senders.data!.map((x) => x.address === s.address ? { ...x, daily_quota: e.target.value } : x)))} />
          </label>
        ))}
      </div>
      <p className="muted">Changing a quota takes effect on Replan. Scheduling in Resend is a separate step: <code>python3 scripts/week.py schedule --go</code></p>

      {[...days].map(([d, per]) => (
        <section key={d}>
          <h2>{d}</h2>
          {[...per].sort().map(([sender, rows]) => {
            const q = quota[sender];
            return (
              <div key={sender} className="day">
                <span>{sender === "Gmail" ? "Gmail (by hand)" : sender}</span>
                <span className={`count ${q && rows.length >= q ? "full" : ""}`}>{rows.length}{q ? ` / ${q}` : ""}</span>
                <span className="tags">
                  {rows.map((r) => (
                    <Link key={r.key} to={`/firms/${encodeURIComponent(r.firm)}`} className={`tag ${r.status}`} title={`${STEP[+r.step]} · ${etTime(r.send_at)} ET · ${r.to}`}>
                      <b>{r.step}</b>{r.short || r.firm}
                    </Link>
                  ))}
                </span>
              </div>
            );
          })}
        </section>
      ))}

      {skipped.length > 0 && <section>
        <h2>Stopped</h2>
        {skipped.map((r) => (
          <div key={r.key} className="row">
            <Link to={`/firms/${encodeURIComponent(r.firm)}`}>{r.firm} · {STEP[+r.step]}</Link>
            <span className="muted">{r.note}</span>
          </div>
        ))}
      </section>}
    </div>
  );
}
