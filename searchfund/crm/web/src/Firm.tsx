import { useEffect, useState } from "react";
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
  return <span className={`field ${state}`}>{area ? <textarea rows={5} {...props} /> : <input {...props} />}</span>;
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
        {f.fit_score && <span className="pill">Fit {f.fit_score}</span>}
        {f.website && <a href={f.website.startsWith("http") ? f.website : `https://${f.website}`} target="_blank">{domain(f.website)}</a>}
      </header>

      <dl className="facts">
        {FACTS.filter(([k]) => f[k]).map(([k, h]) => <div key={k}><dt>{h}</dt><dd>{f[k]}</dd></div>)}
      </dl>

      <div className="cols">
        <section>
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
                {p.linkedin && <> · <a href={p.linkedin} target="_blank">LinkedIn</a></>}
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
