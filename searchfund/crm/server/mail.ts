import { resendKey } from "./gcloud.ts";

// Every mailbox sends and receives through Resend, so one list of sent + received mail is the whole inbox.
const OURS = /@(oddfox\.ai|seaworth\.io|seaworthhq\.com|tryseaworth\.com|theseaworth\.com|seaworth\.ai)$/i;

export type Msg = {
  id: string;
  kind: "sent" | "received";
  at: string;
  from: string;
  to: string;
  subject: string;
  status?: string;
};
export type Thread = { with: string; name: string; mailbox: string; subject: string; last: string; replied: boolean; msgs: Msg[] };

async function resend(path: string) {
  const res = await fetch(`https://api.resend.com${path}`, {
    headers: { Authorization: `Bearer ${await resendKey()}`, "User-Agent": "oddfox-crm" },
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

async function all(path: string) {
  const out: any[] = [];
  let after = "";
  for (let page = 0; page < 20; page++) {
    const { data = [], has_more } = await resend(`${path}?limit=100${after ? `&after=${after}` : ""}`);
    out.push(...data);
    if (!has_more || !data.length) break;
    after = data[data.length - 1].id;
  }
  return out;
}

const addr = (s: string) => (s.match(/<([^>]+)>/)?.[1] ?? s).trim().toLowerCase();
const display = (s: string) => s.match(/^\s*"?([^"<]+?)"?\s*</)?.[1] ?? "";
const first = (v: unknown) => String(Array.isArray(v) ? v[0] ?? "" : v ?? "");

let cache: { at: number; threads: Thread[] } | undefined;

export async function threads(fresh = false) {
  if (!fresh && cache && Date.now() - cache.at < 60_000) return cache.threads;
  const [sent, received] = await Promise.all([all("/emails"), all("/emails/receiving")]);
  const msgs: Msg[] = [
    ...sent.map((e) => ({ id: e.id, kind: "sent" as const, at: e.created_at, from: e.from, to: first(e.to), subject: e.subject ?? "", status: e.last_event })),
    ...received.map((e) => ({ id: e.id, kind: "received" as const, at: e.created_at, from: e.from, to: first(e.to), subject: e.subject ?? "" })),
  ];
  const byWith = new Map<string, Thread>();
  for (const m of msgs.sort((a, b) => a.at.localeCompare(b.at))) {
    const other = m.kind === "sent" ? m.to : m.from;
    const ours = m.kind === "sent" ? m.from : m.to;
    if (OURS.test(addr(other))) continue; // our own tests between mailboxes
    if (/@seaworth\.ai$|^leads@/i.test(addr(ours))) continue; // the archived Seaworth project and site lead alerts
    const key = addr(other);
    const t = byWith.get(key) ?? { with: key, name: "", mailbox: addr(ours), subject: m.subject, last: m.at, replied: false, msgs: [] };
    t.msgs.push(m);
    t.last = m.at;
    if (m.kind === "received") { t.replied = true; t.name ||= display(m.from); }
    byWith.set(key, t);
  }
  cache = { at: Date.now(), threads: [...byWith.values()].sort((a, b) => b.last.localeCompare(a.last)) };
  return cache.threads;
}

export async function body(kind: string, id: string) {
  const e = await resend(kind === "received" ? `/emails/receiving/${id}` : `/emails/${id}`);
  return { html: e.html ?? "", text: e.text ?? "" };
}
