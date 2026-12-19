import { useCallback, useEffect, useState } from "react";

export type Row = Record<string, string>;
export type Msg = { id: string; kind: "sent" | "received"; at: string; from: string; to: string; subject: string; status?: string };
export type Thread = { with: string; name: string; mailbox: string; subject: string; last: string; replied: boolean; msgs: Msg[] };

export const STATUSES = ["not researched", "to contact", "emailed", "replied", "meeting", "loi", "out"] as const;
export const STAGES = ["to contact", "emailed", "replied", "meeting", "loi"] as const;
export const label = (s: string) => (s === "loi" ? "LOI" : s.charAt(0).toUpperCase() + s.slice(1));

const cache = new Map<string, unknown>();

export function useApi<T>(url: string) {
  const [data, setData] = useState<T | undefined>(cache.get(url) as T | undefined);
  const [error, setError] = useState<string>();
  const load = useCallback(async (fresh = false) => {
    const res = await fetch(url + (fresh ? (url.includes("?") ? "&" : "?") + "fresh=1" : ""));
    const json = await res.json();
    if (!res.ok) return setError(json.error);
    cache.set(url, json);
    setData(json);
  }, [url]);
  useEffect(() => { load(); }, [load]);
  return { data, error, reload: load, set: (d: T) => { cache.set(url, d); setData(d); } };
}

export async function saveFirm(firm: string, field: string, value: string) {
  const res = await fetch("/api/firms", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ firm, field, value }),
  });
  if (!res.ok) throw new Error((await res.json()).error);
}

export const domain = (s = "") => s.toLowerCase().replace(/^.*@/, "").replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0];
export const num = (s = "") => (s === "" || isNaN(Number(s)) ? undefined : Number(s));
export const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
export const time = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
export const firmPath = (name: string) => `/firms/${encodeURIComponent(name)}`;

export const STEP = ["", "First email", "Follow-up 1", "Follow-up 2"];
export const etDay = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric" });
export const etTime = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
