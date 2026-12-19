import { googleToken } from "./gcloud.ts";

const SHEET_ID = process.env.CRM_SHEET_ID ?? "1ivWSmO6QMfGFIoZljjWI1H3JXL5L_2pp8ON8dplNEKA";
const API = `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}`;

export type Row = Record<string, string>;
type Tab = { header: string[]; rows: Row[] };

async function call(path: string, init: RequestInit = {}) {
  const res = await fetch(API + path, {
    ...init,
    headers: {
      Authorization: `Bearer ${await googleToken()}`,
      "Content-Type": "application/json",
    },
  });
  if (!res.ok) throw new Error(`Sheets ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

const cache = new Map<string, { at: number; tab: Tab }>();

export async function readTab(name: string, fresh = false): Promise<Tab> {
  const hit = cache.get(name);
  if (!fresh && hit && Date.now() - hit.at < 15_000) return hit.tab;
  const { values = [] } = await call(`/values/${encodeURIComponent(name)}`);
  const [header = [], ...body] = values as string[][];
  const rows = body.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ""])));
  const tab = { header, rows };
  cache.set(name, { at: Date.now(), tab });
  return tab;
}

const col = (i: number): string => (i < 26 ? "" : col(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));

/** Set one cell, finding the row by a key column at write time so a sorted sheet is safe. */
export async function setCell(tab: string, key: string, keyValue: string, field: string, value: string) {
  const { header, rows } = await readTab(tab, true);
  const r = rows.findIndex((row) => row[key] === keyValue);
  const c = header.indexOf(field);
  if (r < 0 || c < 0) throw new Error(`No ${tab} row ${keyValue} / column ${field}`);
  await call(`/values/${encodeURIComponent(`${tab}!${col(c)}${r + 2}`)}?valueInputOption=RAW`, {
    method: "PUT",
    body: JSON.stringify({ values: [[value]] }),
  });
  rows[r][field] = value;
}

/** Set one field on many rows in a single request, finding each row by its key at write time. */
export async function setCells(tab: string, key: string, keyValues: string[], field: string, value: string) {
  const { header, rows } = await readTab(tab, true);
  const c = header.indexOf(field);
  if (c < 0) throw new Error(`No ${tab} column ${field}`);
  const data = keyValues.map((k) => {
    const r = rows.findIndex((row) => row[key] === k);
    if (r < 0) throw new Error(`No ${tab} row ${k}`);
    rows[r][field] = value;
    return { range: `${tab}!${col(c)}${r + 2}`, values: [[value]] };
  });
  await call(`/values:batchUpdate`, { method: "POST", body: JSON.stringify({ valueInputOption: "RAW", data }) });
}

/** Set one cell on the row whose columns match every value in `where` (for tabs without a single key column). */
export async function setCellWhere(tab: string, where: Row, field: string, value: string) {
  const { header, rows } = await readTab(tab, true);
  const hits = rows.flatMap((row, i) => (Object.entries(where).every(([k, v]) => row[k] === v) ? [i] : []));
  const c = header.indexOf(field);
  if (hits.length !== 1 || c < 0) throw new Error(`Expected one ${tab} row for ${JSON.stringify(where)}, found ${hits.length}`);
  await call(`/values/${encodeURIComponent(`${tab}!${col(c)}${hits[0] + 2}`)}?valueInputOption=RAW`, {
    method: "PUT",
    body: JSON.stringify({ values: [[value]] }),
  });
  rows[hits[0]][field] = value;
}
