import { execFile } from "node:child_process";
import { promisify } from "node:util";
import express from "express";
import { createServer } from "vite";
import { body, threads } from "./mail.ts";
import { readTab, setCell, setCells, setCellWhere } from "./sheets.ts";

const PORT = Number(process.env.PORT ?? 5180);
// Columns the app may change. Everything else in the sheet is research data, edited in the sheet itself.
const EDITABLE = new Set(["status", "next_step", "notes", "reply", "staff_est", "owner_since", "independent_yn", "red_flag_level"]);

const app = express();
app.use(express.json());
const api = (fn: (req: express.Request) => Promise<unknown>) => async (req: express.Request, res: express.Response) => {
  try { res.json(await fn(req)); } catch (e) { console.error(e); res.status(500).json({ error: String((e as Error).message) }); }
};

app.get("/api/firms", api(async () => (await readTab("Firms")).rows));
app.get("/api/people", api(async () => (await readTab("People")).rows));
app.get("/api/outreach", api(async () => (await readTab("Outreach")).rows));
app.patch("/api/firms", api(async (req) => {
  const { firm, field, value } = req.body as { firm: string; field: string; value: string };
  if (!EDITABLE.has(field)) throw new Error(`${field} is not editable here`);
  await setCell("Firms", "firm", firm, field, String(value ?? ""));
  return { ok: true };
}));
// Only the LinkedIn URL is editable on a person; it must be a linkedin.com address or blank.
app.patch("/api/people", api(async (req) => {
  const { firm, name, linkedin } = req.body as { firm: string; name: string; linkedin: string };
  const v = String(linkedin ?? "").trim();
  if (v && !/^https:\/\/([a-z]+\.)?linkedin\.com\//.test(v)) throw new Error("Not a linkedin.com URL");
  await setCellWhere("People", { firm, name }, "linkedin", v);
  return { ok: true };
}));
// Points per fit factor, computed by project-audit's fit.py so they always add up to fit_score.
app.get("/api/fit/:firm", api(async (req) => {
  const f = (await readTab("Firms")).rows.find((r) => r.firm === req.params.firm);
  if (!f) throw new Error("No such firm");
  const { stdout } = await promisify(execFile)("python3", ["scripts/fit_parts.py", JSON.stringify(f)], { cwd: new URL("..", import.meta.url).pathname });
  return JSON.parse(stdout);
}));
app.get("/api/queue", api(async (req) => (await readTab("Queue", req.query.fresh === "1")).rows));
app.get("/api/senders", api(async () => (await readTab("Senders")).rows));
app.patch("/api/senders", api(async (req) => {
  const { address, daily_quota } = req.body as { address: string; daily_quota: string };
  if (!/^\d{1,3}$/.test(String(daily_quota))) throw new Error("Quota must be a whole number");
  await setCell("Senders", "address", address, "daily_quota", String(daily_quota));
  return { ok: true };
}));
// Rebuilds the plan only. Scheduling in Resend stays a deliberate step: python3 scripts/week.py schedule --go
app.post("/api/queue/plan", api(async () => {
  const { stdout } = await promisify(execFile)("python3", ["scripts/week.py", "plan"], { cwd: new URL("..", import.meta.url).pathname });
  await readTab("Queue", true);
  return { ok: true, out: stdout };
}));
// Approve (or un-approve) exact emails. Only approved rows are ever scheduled.
app.patch("/api/queue", api(async (req) => {
  const { keys, approved } = req.body as { keys: string[]; approved: boolean };
  await setCells("Queue", "key", keys, "approved", approved ? "yes" : "");
  return { ok: true };
}));
// Schedules approved, planned emails in Resend. Runs the same script, with its do-not-contact checks, as the command line.
app.post("/api/queue/schedule", api(async (req) => {
  const keys = (req.body as { keys?: string[] }).keys ?? [];
  const args = ["scripts/week.py", "schedule", "--go", ...(keys.length ? [`--keys=${keys.join("||")}`] : [])];
  const { stdout } = await promisify(execFile)("python3", args, { cwd: new URL("..", import.meta.url).pathname, timeout: 600_000 });
  await readTab("Queue", true);
  return { ok: true, out: stdout };
}));
app.get("/api/mail", api(async (req) => threads(req.query.fresh === "1")));
app.get("/api/mail/:kind/:id", api(async (req) => body(String(req.params.kind), String(req.params.id))));

const vite = await createServer({ root: "web", server: { middlewareMode: true }, appType: "spa" });
app.use(vite.middlewares);
app.listen(PORT, "127.0.0.1", () => console.log(`CRM on http://localhost:${PORT}`));
