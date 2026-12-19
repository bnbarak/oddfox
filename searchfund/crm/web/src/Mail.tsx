import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { domain, time, useApi, type Msg, type Row, type Thread } from "./api.ts";

function Body({ m }: { m: Msg }) {
  const [b, setB] = useState<{ html: string; text: string }>();
  useEffect(() => { fetch(`/api/mail/${m.kind}/${m.id}`).then((r) => r.json()).then(setB); }, [m.id, m.kind]);
  if (!b) return <p className="muted">Loading…</p>;
  if (b.text) return <pre>{b.text}</pre>;
  return <iframe sandbox="" srcDoc={b.html} title={m.subject} />;
}

export default function Mail() {
  const sel = decodeURIComponent(useParams().with ?? "");
  const { data, error, reload } = useApi<Thread[]>("/api/mail");
  const firms = useApi<Row[]>("/api/firms").data ?? [];
  const people = useApi<Row[]>("/api/people").data ?? [];
  const [replies, setReplies] = useState(false);
  if (error) return <p className="error">{error}</p>;
  if (!data) return <p className="muted">Loading…</p>;

  const firmOf = new Map<string, string>();
  for (const f of firms) if (f.website) firmOf.set(domain(f.website), f.firm);
  for (const p of people) if (p.email) firmOf.set(domain(p.email), p.firm);
  const list = data.filter((t) => !replies || t.replied);
  const t = data.find((x) => x.with === sel);

  return (
    <div className="mail">
      <aside>
        <div className="chips">
          <button className={!replies ? "on" : ""} onClick={() => setReplies(false)}>All {data.length}</button>
          <button className={replies ? "on" : ""} onClick={() => setReplies(true)}>Replies {data.filter((x) => x.replied).length}</button>
          <button onClick={() => reload(true)} title="Refresh">↻</button>
        </div>
        {list.map((x) => (
          <Link key={x.with} to={`/mail/${encodeURIComponent(x.with)}`} className={x.with === sel ? "thread on" : "thread"}>
            <span className="top">
              <strong>{firmOf.get(domain(x.with)) || x.name || x.with}</strong>
              <span className="muted">{time(x.last)}</span>
            </span>
            <span className="muted">{x.replied && <b className="dot" />}{x.subject}</span>
          </Link>
        ))}
      </aside>
      <section className="reader">
        {t ? (
          <>
            <h1>{t.subject}</h1>
            <p className="muted">{t.with} · via {t.mailbox}</p>
            {t.msgs.map((m) => (
              <div key={m.id} className={`msg ${m.kind}`}>
                <div className="meta">
                  <strong>{m.kind === "sent" ? m.from.replace(/<.*>/, "").trim() || m.from : m.from}</strong>
                  <span className="muted">{time(m.at)}{m.status ? ` · ${m.status}` : ""}</span>
                </div>
                <Body m={m} />
              </div>
            ))}
            {firmOf.get(domain(t.with)) && (
              <Link to={`/firms/${encodeURIComponent(firmOf.get(domain(t.with))!)}`}>Open {firmOf.get(domain(t.with))}</Link>
            )}
          </>
        ) : <p className="muted empty">Select a conversation</p>}
      </section>
    </div>
  );
}
