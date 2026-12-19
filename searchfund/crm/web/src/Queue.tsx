import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { etDay, etTime, STEP, useApi, type Row } from "./api.ts";

const post = async (url: string, method: string, body: unknown) => {
  const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error ?? r.statusText);
  return j;
};

/** Where a row is in the workflow. A scheduled email whose time has passed has been sent. */
export function stage(r: Row): string {
  if (r.status === "scheduled") return r.send_at && new Date(r.send_at) < new Date() ? "sent" : "scheduled";
  if (r.status === "planned") return r.approved === "yes" ? "approved" : "draft";
  return r.status; // gmail, skipped, cancelled
}
const STAGES: [string, string][] = [
  ["draft", "To review"], ["approved", "Approved"], ["scheduled", "Scheduled"], ["sent", "Sent"], ["gmail", "Reply from Gmail"], ["stopped", "Stopped"],
];

export default function Queue() {
  const queue = useApi<Row[]>("/api/queue");
  const senders = useApi<Row[]>("/api/senders");
  const [params, setParams] = useSearchParams();
  const view = params.get("view") ?? "calendar";
  const [busy, setBusy] = useState("");
  const [log, setLog] = useState("");
  if (queue.error) return <p className="error">{queue.error}</p>;
  if (!queue.data || !senders.data) return <p className="muted">Loading…</p>;

  const rows = queue.data;
  const count = (s: string) => rows.filter((r) => (s === "stopped" ? ["skipped", "cancelled"].includes(r.status) : stage(r) === s)).length;
  const run = async (label: string, fn: () => Promise<{ out?: string } | void>) => {
    setBusy(label);
    try {
      const res = await fn();
      if (res && res.out) setLog(res.out);
      queue.set(await (await fetch("/api/queue?fresh=1")).json());
      setBusy("");
    } catch (e) { setBusy(""); setLog(String(e)); }
  };
  const approve = (keys: string[], approved: boolean) => run("Saving…", async () => {
    queue.set(rows.map((r) => (keys.includes(r.key) ? { ...r, approved: approved ? "yes" : "" } : r)));
    await post("/api/queue", "PATCH", { keys, approved });
  });
  const approvedKeys = rows.filter((r) => stage(r) === "approved").map((r) => r.key);

  return (
    <div className="queue">
      <div className="toolbar">
        <h1>Outreach</h1>
        <div className="legend">
          <button onClick={() => run("Replanning…", () => post("/api/queue/plan", "POST", {}))} disabled={!!busy}>Replan</button>
          <button className="primary" disabled={!!busy || !approvedKeys.length}
            onClick={() => confirm(`Schedule ${approvedKeys.length} approved emails in Resend?`) && run("Scheduling…", () => post("/api/queue/schedule", "POST", { keys: approvedKeys }))}>
            Schedule {approvedKeys.length} approved
          </button>
        </div>
      </div>

      <nav className="stages">
        {STAGES.map(([s, label]) => (
          <button key={s} className={`stage ${s} ${view === s ? "on" : ""}`} onClick={() => setParams({ view: s === "draft" || s === "approved" ? "review" : "calendar" })}>
            <strong>{count(s)}</strong><span>{label}</span>
          </button>
        ))}
      </nav>
      {busy && <p className="muted">{busy}</p>}
      {log && <pre className="log" onClick={() => setLog("")}>{log}</pre>}

      <div className="chips">
        <button className={view === "calendar" ? "on" : ""} onClick={() => setParams({ view: "calendar" })}>Calendar</button>
        <button className={view === "review" ? "on" : ""} onClick={() => setParams({ view: "review" })}>Review emails</button>
        <button className={view === "senders" ? "on" : ""} onClick={() => setParams({ view: "senders" })}>Senders & quotas</button>
      </div>

      {view === "calendar" && <Calendar rows={rows} quota={Object.fromEntries(senders.data.map((s) => [s.address, Number(s.daily_quota)]))} />}
      {view === "review" && <Review rows={rows} approve={approve} />}
      {view === "senders" && <Senders senders={senders} rows={rows} />}
    </div>
  );
}

function Calendar({ rows, quota }: { rows: Row[]; quota: Record<string, number> }) {
  const days = new Map<string, Map<string, Row[]>>();
  for (const r of rows.filter((r) => ["planned", "scheduled", "gmail"].includes(r.status) && r.send_at).sort((a, b) => a.send_at.localeCompare(b.send_at))) {
    const d = etDay(r.send_at);
    if (!days.has(d)) days.set(d, new Map());
    days.get(d)!.set(r.sender, [...(days.get(d)!.get(r.sender) ?? []), r]);
  }
  const stopped = rows.filter((r) => ["skipped", "cancelled"].includes(r.status));
  return <>
    {[...days].map(([d, per]) => (
      <section key={d}>
        <h2>{d}</h2>
        {[...per].sort().map(([sender, rs]) => {
          const q = quota[sender];
          return (
            <div key={sender} className="day">
              <span>{sender === "Gmail" ? "Gmail (by hand)" : sender}</span>
              <span className={`count ${q && rs.length >= q ? "full" : ""}`}>{rs.length}{q ? ` / ${q}` : ""}</span>
              <span className="tags">
                {rs.map((r) => (
                  <Link key={r.key} to={`/firms/${encodeURIComponent(r.firm)}`} className={`tag ${stage(r)}`} title={`${STEP[+r.step]} · ${etTime(r.send_at)} ET · ${r.to} · ${stage(r)}`}>
                    <b>{r.step}</b>{r.short || r.firm}
                  </Link>
                ))}
              </span>
            </div>
          );
        })}
      </section>
    ))}
    {stopped.length > 0 && <section>
      <h2>Stopped</h2>
      {stopped.map((r) => (
        <div key={r.key} className="row">
          <Link to={`/firms/${encodeURIComponent(r.firm)}`}>{r.firm} · {STEP[+r.step]}</Link>
          <span className="muted">{r.note}</span>
        </div>
      ))}
    </section>}
  </>;
}

function Review({ rows, approve }: { rows: Row[]; approve: (keys: string[], ok: boolean) => void }) {
  const [filter, setFilter] = useState<"draft" | "approved" | "all">("draft");
  const [step, setStep] = useState("all");
  const shown = rows
    .filter((r) => r.status === "planned" && (filter === "all" || stage(r) === filter) && (step === "all" || r.step === step))
    .sort((a, b) => a.send_at.localeCompare(b.send_at));
  return <>
    <div className="toolbar">
      <div className="chips">
        {(["draft", "approved", "all"] as const).map((f) => <button key={f} className={filter === f ? "on" : ""} onClick={() => setFilter(f)}>{f === "draft" ? "To review" : f === "approved" ? "Approved" : "All"}</button>)}
      </div>
      <div className="chips">
        {["all", "1", "2", "3"].map((s) => <button key={s} className={step === s ? "on" : ""} onClick={() => setStep(s)}>{s === "all" ? "Every step" : STEP[+s]}</button>)}
      </div>
      {shown.some((r) => stage(r) === "draft") &&
        <button onClick={() => approve(shown.filter((r) => stage(r) === "draft").map((r) => r.key), true)}>Approve all {shown.filter((r) => stage(r) === "draft").length} shown</button>}
    </div>
    {!shown.length && <p className="muted">Nothing here.</p>}
    {shown.map((r) => (
      <article key={r.key} className={`email ${stage(r)}`}>
        <header>
          <div>
            <Link to={`/firms/${encodeURIComponent(r.firm)}`}><strong>{r.firm}</strong></Link>
            {r.fit && <span className="pill">Fit {r.fit}</span>}
            <span className="muted"> · {STEP[+r.step]} · {etDay(r.send_at)} {etTime(r.send_at)} ET</span>
          </div>
          <label className="approve">
            <input type="checkbox" checked={r.approved === "yes"} onChange={(e) => approve([r.key], e.target.checked)} /> Approved
          </label>
        </header>
        <div className="meta muted">From {r.sender} · To {r.to}{r.cc && ` · Cc ${r.cc}`}</div>
        <div className="meta"><strong>{r.subject}</strong></div>
        <pre>{r.body}{+r.step > 1 && "\n\n> (the first email is quoted below)"}</pre>
      </article>
    ))}
  </>;
}

function Senders({ senders, rows }: { senders: ReturnType<typeof useApi<Row[]>>; rows: Row[] }) {
  const save = async (address: string, daily_quota: string) => {
    await post("/api/senders", "PATCH", { address, daily_quota });
    senders.set(senders.data!.map((x) => (x.address === address ? { ...x, daily_quota } : x)));
  };
  return <>
    <p className="muted">Each address sends at most its quota per business day, follow-ups included. Change a number, then Replan.</p>
    {senders.data!.map((s) => {
      const mine = rows.filter((r) => r.sender === s.address);
      return (
        <div key={s.address} className="day">
          <span>{s.address}</span>
          <input type="number" min={0} max={50} defaultValue={s.daily_quota} onBlur={(e) => e.target.value !== s.daily_quota && save(s.address, e.target.value)} />
          <span className="muted">{mine.filter((r) => stage(r) === "sent").length} sent · {mine.filter((r) => stage(r) === "scheduled").length} scheduled · {mine.filter((r) => r.status === "planned").length} planned</span>
        </div>
      );
    })}
  </>;
}
