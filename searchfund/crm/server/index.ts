import express from "express";
import { createServer } from "vite";
import { body, threads } from "./mail.ts";
import { readTab, setCell } from "./sheets.ts";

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
app.get("/api/mail", api(async (req) => threads(req.query.fresh === "1")));
app.get("/api/mail/:kind/:id", api(async (req) => body(String(req.params.kind), String(req.params.id))));

const vite = await createServer({ root: "web", server: { middlewareMode: true }, appType: "spa" });
app.use(vite.middlewares);
app.listen(PORT, "127.0.0.1", () => console.log(`CRM on http://localhost:${PORT}`));
