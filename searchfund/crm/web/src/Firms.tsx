import { useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { firmPath, label, num, STATUSES, useApi, type Row } from "./api.ts";

const COLS: [string, string][] = [
  ["firm", "Firm"], ["status", "Status"], ["fit_score", "Fit"], ["dol_plans_total", "Plans"],
  ["location_state", "State"], ["staff_est", "Staff"], ["next_step", "Next step"],
];

export default function Firms() {
  const { data: firms, error } = useApi<Row[]>("/api/firms");
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const q = params.get("q") ?? "";
  const status = params.get("status") ?? "";
  const sort = params.get("sort") ?? "fit_score";
  const put = (k: string, v: string) => { const p = new URLSearchParams(params); v ? p.set(k, v) : p.delete(k); setParams(p, { replace: true }); };

  const rows = useMemo(() => {
    const needle = q.toLowerCase();
    return (firms ?? [])
      .filter((f) => (!status || f.status === status) && (!needle || `${f.firm} ${f.hq} ${f.location_state}`.toLowerCase().includes(needle)))
      .sort((a, b) => {
        const x = num(a[sort]), y = num(b[sort]);
        return x !== undefined || y !== undefined ? (y ?? -1) - (x ?? -1) : (a[sort] ?? "").localeCompare(b[sort] ?? "");
      });
  }, [firms, q, status, sort]);

  if (error) return <p className="error">{error}</p>;
  if (!firms) return <p className="muted">Loading…</p>;
  const counts = Object.fromEntries(STATUSES.map((s) => [s, firms.filter((f) => f.status === s).length]));

  return (
    <>
      <div className="toolbar">
        <input placeholder="Search" value={q} onChange={(e) => put("q", e.target.value)} autoFocus />
        <div className="chips">
          <button className={!status ? "on" : ""} onClick={() => put("status", "")}>All {firms.length}</button>
          {STATUSES.filter((s) => counts[s]).map((s) => (
            <button key={s} className={status === s ? "on" : ""} onClick={() => put("status", s)}>{label(s)} {counts[s]}</button>
          ))}
        </div>
      </div>
      <table>
        <thead>
          <tr>{COLS.map(([k, h]) => <th key={k} className={sort === k ? "sorted" : ""} onClick={() => put("sort", k === "fit_score" ? "" : k)}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((f) => (
            <tr key={f.firm} onClick={() => navigate(firmPath(f.firm))}>
              {COLS.map(([k]) => <td key={k} className={k === "firm" ? "strong" : ""}>{k === "status" ? label(f[k]) : f[k]}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
