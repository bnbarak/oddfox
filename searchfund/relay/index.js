// Contact-form relay: takes the site's form post, appends it to the Google
// Sheet through its Apps Script, and (optionally) emails a lead note via Resend.
// The Apps Script URL never reaches the browser.
import http from 'node:http';

const SHEET_URL = process.env.SHEET_SCRIPT_URL;
const RESEND_KEY = process.env.RESEND_API_KEY;
const NOTIFY_TO = process.env.NOTIFY_TO;
const NOTIFY_FROM = process.env.NOTIFY_FROM;
const ORIGINS = (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
const FIELDS = { name: 200, firm: 200, email: 200, msg: 5000 };
const MAX_BODY = 16 * 1024;

const readBody = req => new Promise((resolve, reject) => {
  let size = 0;
  const chunks = [];
  req.on('data', c => {
    size += c.length;
    if (size > MAX_BODY) { reject(new Error('too large')); req.destroy(); }
    else chunks.push(c);
  });
  req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  req.on('error', reject);
});

const parseForm = (raw, type) => {
  const data = (type || '').includes('application/json')
    ? JSON.parse(raw || '{}')
    : Object.fromEntries(new URLSearchParams(raw));
  const out = {};
  for (const [k, max] of Object.entries(FIELDS)) out[k] = String(data[k] ?? '').trim().slice(0, max);
  out.website = String(data.website ?? '');
  return out;
};

const appendToSheet = async form => {
  const body = new URLSearchParams({ name: form.name, firm: form.firm, email: form.email, msg: form.msg });
  const res = await fetch(SHEET_URL, { method: 'POST', body, redirect: 'follow' });
  const text = await res.text();
  if (!res.ok || text.trim() !== 'ok') throw new Error(`sheet replied ${res.status}`);
};

const notify = async form => {
  if (!RESEND_KEY || !NOTIFY_TO || !NOTIFY_FROM) return;
  const text = `Name: ${form.name}\nFirm: ${form.firm}\nEmail: ${form.email}\n\n${form.msg}`;
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${RESEND_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: NOTIFY_FROM,
      to: NOTIFY_TO.split(','),
      reply_to: form.email,
      subject: `New lead: ${form.firm || form.name}`,
      text,
    }),
  });
  if (!res.ok) console.error('resend failed', res.status, await res.text());
};

const send = (res, status, payload, origin) => {
  const headers = { 'Content-Type': 'application/json' };
  if (origin) Object.assign(headers, {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    Vary: 'Origin',
  });
  res.writeHead(status, headers);
  res.end(payload ? JSON.stringify(payload) : '');
};

http.createServer(async (req, res) => {
  const origin = ORIGINS.includes(req.headers.origin) ? req.headers.origin : null;
  if (req.method === 'OPTIONS') return send(res, origin ? 204 : 403, null, origin);
  if (req.method !== 'POST') return send(res, 405, { ok: false }, origin);
  if (req.headers.origin && !origin) return send(res, 403, { ok: false }, null);

  let form;
  try { form = parseForm(await readBody(req), req.headers['content-type']); }
  catch { return send(res, 400, { ok: false, error: 'bad request' }, origin); }

  if (form.website) return send(res, 200, { ok: true }, origin); // spam trap: pretend success
  if (!form.name || !/^\S+@\S+\.\S+$/.test(form.email)) {
    return send(res, 400, { ok: false, error: 'name and email required' }, origin);
  }

  try {
    await appendToSheet(form);
  } catch (e) {
    console.error('sheet append failed', e.message);
    return send(res, 502, { ok: false, error: 'could not save' }, origin);
  }
  await notify(form).catch(e => console.error('notify failed', e.message));
  send(res, 200, { ok: true }, origin);
}).listen(process.env.PORT || 8080);
