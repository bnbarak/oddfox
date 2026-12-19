import { useState } from "react";
import { Link } from "react-router";
import { firmPath, label, num, saveFirm, STAGES, useApi, type Row } from "./api.ts";

export default function Pipeline() {
  const { data: firms, error, set } = useApi<Row[]>("/api/firms");
  const [drag, setDrag] = useState<string>();
  const [over, setOver] = useState<string>();
  if (error) return <p className="error">{error}</p>;
  if (!firms) return <p className="muted">Loading…</p>;

  const move = async (firm: string, status: string) => {
    const prev = firms;
    set(firms.map((f) => (f.firm === firm ? { ...f, status } : f)));
    try { await saveFirm(firm, "status", status); } catch (e) { set(prev); alert((e as Error).message); }
  };

  return (
    <div className="board">
      {STAGES.map((stage) => {
        const cards = firms.filter((f) => f.status === stage).sort((a, b) => (num(b.fit_score) ?? 0) - (num(a.fit_score) ?? 0));
        return (
          <section
            key={stage}
            className={over === stage ? "column over" : "column"}
            onDragOver={(e) => { e.preventDefault(); setOver(stage); }}
            onDragLeave={() => setOver(undefined)}
            onDrop={() => { setOver(undefined); if (drag) move(drag, stage); }}
          >
            <h2>{label(stage)} <span className="muted">{cards.length}</span></h2>
            {cards.map((f) => (
              <Link key={f.firm} to={firmPath(f.firm)} className="card" draggable onDragStart={() => setDrag(f.firm)}>
                <strong>{f.firm}</strong>
                <span className="muted">
                  {[f.location_state, f.dol_plans_total && `${f.dol_plans_total} plans`, f.fit_score && `fit ${f.fit_score}`]
                    .filter(Boolean).join(" · ")}
                </span>
                {f.next_step && <span className="next">{f.next_step}</span>}
              </Link>
            ))}
          </section>
        );
      })}
    </div>
  );
}
