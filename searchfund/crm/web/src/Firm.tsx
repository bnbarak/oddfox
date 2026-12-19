import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { day, domain, etDay, etTime, label, STEP, saveFirm, STATUSES, useApi, type Row, type Thread } from "./api.ts";

const FACTS: [string, string][] = [
  ["dol_plans_total", "Plans"], ["dol_401k", "401(k)"], ["dol_403b", "403(b)"], ["dol_db", "DB"],
  ["dol_audit_fee_median", "Median fee"], ["dol_participants_total", "Participants"], ["dol_plans_2021", "Plans 2021"],
  ["staff_est", "Staff"], ["owner_since", "Owner since"], ["founded", "Founded"], ["location_state", "State"], ["hq", "HQ"],
];

function Field({ firm, field, value, area }: { firm: string; field: string; value: string; area?: boolean }) {
  const [v, setV] = useState(value);
  const [state, setState] = useState<"" | "saving" | "saved" | "error">("");
  useEffect(() => setV(value), [value]);
  const save = async () => {
    if (v === value) return;
    setState("saving");
    try { await saveFirm(firm, field, v); setState("saved"); } catch { setState("error"); }
  };
  const props = { value: v, onChange: (e: { target: { value: string } }) => setV(e.target.value), onBlur: save };
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => { // grow with the text so long notes are never cut off
    const t = ref.current; if (!t) return;
    t.style.height = "auto"; t.style.height = `${t.scrollHeight + 2}px`;
  }, [v]);
  return <span className={`field ${state}`}>{area ? <textarea ref={ref} rows={3} {...props} /> : <input {...props} />}</span>;
}

type Fit = { score: number | null; gate: string; factors: { key: string; label: string; max: number; points: number | null }[]; w: Record<string, number> };
const money = (v: string) => { const n = Number(v); return !v || isNaN(n) ? "" : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${Math.round(n / 1e3)}k`; };
export const grade = (s: number): [string, string] => (s >= 85 ? ["strong", "Strong fit"] : s >= 70 ? ["good", "Good fit"] : s >= 50 ? ["possible", "Possible fit"] : ["weak", "Weak fit"]);

/** Why a factor scored what it did, from the same fields fit.py reads. "" means the data is missing. */
function why(k: string, f: Row, w: Record<string, number>): string {
  const n = (x: string) => Number(f[x] || 0);
  switch (k) {
    case "w_plans": return f.dol_plans_total && `${f.dol_plans_total} plans audited · full points at ${w.target_plans}`;
    case "w_ready": return f.owner_since && `Owner since ${f.owner_since} · full points if by ${w.full_year}`;
    case "w_focus": return f.est_revenue && `~${money(f.est_ebp_revenue)} of ~${money(f.est_revenue)} revenue from plan audits`;
    case "w_size": return f.staff_est && `${f.staff_est} staff · full points up to ${w.staff_full}`;
    case "w_quality": return f.dol_plans_total && `${f.dol_audit_fee_median ? `Median fee ${money(f.dol_audit_fee_median)}` : "No fee reported"} · ${n("dol_401k") + n("dol_403b")} of ${f.dol_plans_total} plans are 401(k)/403(b)`;
    case "w_health": return f.dol_plans_2021 && `${f.dol_plans_2021} plans in 2021 → ${f.dol_plans_total} now`;
    case "w_ebpaqc": return f.ebpaqc_member ? (f.ebpaqc_member.toLowerCase().startsWith("yes") ? "Member" : "Not a member") : "";
    case "w_location": return f.location_state && `Most plan clients in ${f.location_state}`;
  }
  return "";
}

function FitCard({ f }: { f: Row }) {
  const fit = useApi<Fit>(`/api/fit/${encodeURIComponent(f.firm)}`);
  if (!fit.data) return null;
  const { score, gate, factors, w } = fit.data;
  const total = factors.reduce((a, x) => a + x.max, 0);
  const [cls, word] = gate ? ["out", `Ruled out: ${gate}`] : grade(score ?? 0);
  const unknown = factors.filter((x) => !why(x.key, f, w));
  return (
    <section className={`fitcard ${cls}`}>
      <div className="fithead">
        <div className="fitscore"><strong>{score ?? "–"}</strong><span>of {total}</span></div>
        <div>
          <div className="fitword">{word}</div>
          {unknown.length > 0 && <div className="muted">Unknown: {unknown.map((x) => x.label.toLowerCase()).join(", ")}. Research can move the score.</div>}
        </div>
      </div>
      {factors.map((x) => {
        const share = x.points == null ? 0 : x.points / x.max;
        const text = why(x.key, f, w);
        return (
          <div key={x.key} className="factor" title={`${x.points ?? 0} of ${x.max} points`}>
            <span className="flabel">{x.label}</span>
            <span className="bar"><i style={{ width: `${share * 100}%` }} className={share >= 0.99 ? "full" : share >= 0.5 ? "half" : "low"} /></span>
            <span className="fpts">{x.points == null ? "–" : +x.points.toFixed(1)}<small>/{x.max}</small></span>
            <span className={`fwhy ${text ? "" : "unknown"}`}>{text || "unknown"}</span>
          </div>
        );
      })}
      {f.red_flags && <p className={`flags ${f.red_flag_level}`}><strong>Red flags{f.red_flag_level && ` (${f.red_flag_level})`}:</strong> {f.red_flags}</p>}
    </section>
  );
}

const SUFFIX = /,? (LLP|LLC|PLLC|P\.?C\.?|P\.?A\.?|CPAS?)\b.*$/i;

function LinkedIn({ p, onSave }: { p: Row; onSave: (url: string) => Promise<void> }) {
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(p.linkedin);
  const [err, setErr] = useState("");
  const search = `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${p.name.replace(/,.*$/, "")} ${p.firm.replace(SUFFIX, "")}`)}`;
  const save = async () => {
    try { await onSave(v.trim()); setEdit(false); setErr(""); } catch (e) { setErr(String((e as Error).message)); }
  };
  if (p.name.startsWith("(")) return null; // shared inboxes have no profile
  if (edit) return (
    <div className="liedit">
      <input autoFocus placeholder="https://www.linkedin.com/in/…" value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} />
      <button onClick={save}>Save</button> <button className="link" onClick={() => setEdit(false)}>cancel</button>
      {err && <span className="error"> {err}</span>}
    </div>
  );
  return p.linkedin
    ? <> · <a href={p.linkedin} target="_blank" className="li">LinkedIn</a> <button className="link" onClick={() => setEdit(true)}>edit</button></>
    : <> · <a className="li find" target="_blank" href={search}>Find on LinkedIn</a> <button className="link" onClick={() => setEdit(true)}>add URL</button></>;
}

export default function Firm() {
  const name = decodeURIComponent(useParams().name ?? "");
  const firms = useApi<Row[]>("/api/firms");
  const people = useApi<Row[]>("/api/people");
  const outreach = useApi<Row[]>("/api/outreach");
  const mail = useApi<Thread[]>("/api/mail");
  const queue = useApi<Row[]>("/api/queue");
  const f = firms.data?.find((x) => x.firm === name);
  if (firms.error) return <p className="error">{firms.error}</p>;
  if (!firms.data) return <p className="muted">Loading…</p>;
  if (!f) return <p className="muted">No firm named {name}.</p>;

  const team = (people.data ?? []).filter((p) => p.firm === name);
  const touches = (outreach.data ?? []).filter((o) => o.firm === name);
  const domains = new Set([domain(f.website), ...team.map((p) => domain(p.email))].filter(Boolean));
  const threads = (mail.data ?? []).filter((t) => domains.has(domain(t.with)));
  const firstSent = touches.find((o) => o.channel === "email" && o.status.startsWith("sent"));
  const steps = (queue.data ?? []).filter((q) => q.firm === name).sort((a, b) => +a.step - +b.step);
  const seq = [
    ...(firstSent ? [{ key: "sent", step: "1", status: firstSent.delivery || "sent", when: firstSent.date, sender: firstSent.sender, note: firstSent.subject }] : []),
    ...steps.map((q) => ({ key: q.key, step: q.step, status: q.status, when: q.send_at ? `${etDay(q.send_at)} · ${etTime(q.send_at)}` : "", sender: q.sender, note: q.note || q.subject })),
  ];
  const setStatus = async (status: string) => {
    firms.set(firms.data!.map((x) => (x.firm === name ? { ...x, status } : x)));
    await saveFirm(name, "status", status);
  };

  return (
    <article className="firm">
      <header>
        <h1>{f.firm}</h1>
        <select value={f.status} onChange={(e) => setStatus(e.target.value)}>
          {STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
        </select>
        {f.fit_score && <span className={`pill fit ${grade(+f.fit_score)[0]}`}>Fit {f.fit_score}</span>}
        {f.website && <a href={f.website.startsWith("http") ? f.website : `https://${f.website}`} target="_blank">{domain(f.website)}</a>}
      </header>

      <dl className="facts">
        {FACTS.filter(([k]) => f[k]).map(([k, h]) => <div key={k}><dt>{h}</dt><dd>{f[k]}</dd></div>)}
      </dl>

      <div className="cols">
        <section>
          <FitCard f={f} />
          <h2>Next step</h2>
          <Field firm={name} field="next_step" value={f.next_step} />
          <h2>Notes</h2>
          <Field firm={name} field="notes" value={f.notes} area />
          {f.hook && <><h2>Hook</h2><p>{f.hook}</p></>}
        </section>
        <section>
          <h2>People</h2>
          {team.length ? team.map((p) => (
            <div key={p.name + p.email} className="person">
              <strong>{p.name}</strong> <span className="muted">{p.title}</span>
              <div className="muted">
                {p.email && <a href={`mailto:${p.email}`}>{p.email}</a>}
                <LinkedIn p={p} onSave={async (linkedin) => {
                  const r = await fetch("/api/people", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ firm: p.firm, name: p.name, linkedin }) });
                  if (!r.ok) throw new Error((await r.json()).error);
                  people.set(people.data!.map((x) => (x === p ? { ...x, linkedin } : x)));
                }} />
              </div>
            </div>
          )) : <p className="muted">None yet</p>}
          <h2>Email sequence</h2>
          <div className="seq">
            {seq.length ? seq.map((e) => (
              <div key={e.key} className="row">
                <span><strong>{STEP[+e.step]}</strong><span className={`tag ${e.status}`}>{e.status === "gmail" ? "reply from Gmail" : e.status}</span><span className="muted">{e.sender}</span></span>
                <span className="muted" title={e.note}>{e.when}</span>
              </div>
            )) : <p className="muted">Not in the queue</p>}
          </div>
          <h2>Activity</h2>
          {threads.map((t) => (
            <Link key={t.with} to={`/mail/${encodeURIComponent(t.with)}`} className="row">
              <span>{t.replied ? "↩ " : ""}{t.subject}</span><span className="muted">{day(t.last)}</span>
            </Link>
          ))}
          {touches.filter((o) => o.channel !== "email" || !threads.length).map((o, i) => (
            <div key={i} className="row">
              <span>{o.channel} · {o.to_person || o.to}{o.reply && <> · <em>{o.reply}</em></>}</span>
              <span className="muted">{o.date}</span>
            </div>
          ))}
          {!threads.length && !touches.length && <p className="muted">None yet</p>}
        </section>
      </div>
    </article>
  );
}
