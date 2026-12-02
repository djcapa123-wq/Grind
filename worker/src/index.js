// Grind API + reminder engine (Cloudflare Worker, free plan).
// Storage: D1 table of JSON docs. Cron: every 5 min checks reminders and the food inbox.
// Rest timer: a Durable Object alarm fires the "rest's over" push at the exact second.
import { DurableObject } from 'cloudflare:workers';
import { reminders, remTitle, fillSettings, clone, addD, hm, MEALTAGS, BASEFOODS } from '../../web/plan.js';

const PATH_RE = /^(settings|days|foods|inbox)\/[A-Za-z0-9_.\-]{1,64}$/;
const enc = new TextEncoder();
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, PUT, POST, DELETE, OPTIONS', 'access-control-max-age': '86400' };
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', ...CORS } });

/* ---------- storage ---------- */
let schemaReady = false;
async function ensureSchema(env) {
  if (schemaReady) return;
  await env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS docs (path TEXT PRIMARY KEY, data TEXT, updated INTEGER NOT NULL)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS docs_updated ON docs(updated)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)')
  ]);
  schemaReady = true;
}
async function getDoc(env, path) { const r = await env.DB.prepare('SELECT data, updated FROM docs WHERE path = ?').bind(path).first(); return r && r.data != null ? { data: JSON.parse(r.data), updated: r.updated } : null; }
async function putDoc(env, path, data) { const now = Date.now(); await env.DB.prepare('INSERT INTO docs (path, data, updated) VALUES (?, ?, ?) ON CONFLICT(path) DO UPDATE SET data = excluded.data, updated = excluded.updated').bind(path, data == null ? null : JSON.stringify(data), now).run(); return now; }
async function getMeta(env, k) { const r = await env.DB.prepare('SELECT v FROM meta WHERE k = ?').bind(k).first(); return r ? r.v : null; }
async function setMeta(env, k, v) { await env.DB.prepare('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').bind(k, v).run(); }

// Food and water entries are merged by id so a cron write and a phone write never wipe each other.
export function mergeDay(server, client) {
  if (!server) return client;
  const out = clone(client);
  const del = [...new Set([...(server.del || []), ...(client.del || [])])].slice(-300);
  for (const k of ['food', 'water']) {
    const have = new Set((out[k] || []).map(x => x.id));
    const extra = (server[k] || []).filter(x => !have.has(x.id));
    const list = [...(out[k] || []), ...extra].filter(x => !del.includes(x.id)).sort((a, b) => (a.t || 0) - (b.t || 0));
    if (list.length || out[k]) out[k] = list;
  }
  if (del.length) out.del = del;
  return out;
}

/* ---------- auth ---------- */
async function sha(s) { return new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s))); }
async function authed(req, env) {
  const h = req.headers.get('authorization') || ''; const tok = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!tok || !env.APP_PASSWORD) return false;
  const [a, b] = await Promise.all([sha(tok), sha(env.APP_PASSWORD)]); let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return d === 0;
}

/* ---------- web push (RFC 8291 + VAPID RFC 8292) ---------- */
export const b64u = {
  enc(buf) { const b = new Uint8Array(buf); let s = ''; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); },
  dec(str) { str = str.replace(/-/g, '+').replace(/_/g, '/'); while (str.length % 4) str += '='; const s = atob(str); const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; }
};
const concat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };
async function hmac(key, data) { const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); return new Uint8Array(await crypto.subtle.sign('HMAC', k, data)); }
export async function encryptPayload(sub, payload) {
  const uaPub = b64u.dec(sub.keys.p256dh), auth = b64u.dec(sub.keys.auth);
  const as = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', as.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, as.privateKey, 256));
  const prkKey = await hmac(auth, ecdh);
  const ikm = await hmac(prkKey, concat(enc.encode('WebPush: info\0'), uaPub, asPub, new Uint8Array([1])));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, concat(enc.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, concat(enc.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(enc.encode(payload), new Uint8Array([2]))));
  return concat(salt, new Uint8Array([0, 0, 16, 0]), new Uint8Array([65]), asPub, ct);
}
async function vapidKeys(env) {
  let v = await getMeta(env, 'vapid'); if (v) return JSON.parse(v);
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const fresh = { jwk: await crypto.subtle.exportKey('jwk', kp.privateKey), pub: b64u.enc(await crypto.subtle.exportKey('raw', kp.publicKey)) };
  await env.DB.prepare('INSERT OR IGNORE INTO meta (k, v) VALUES (?, ?)').bind('vapid', JSON.stringify(fresh)).run();
  return JSON.parse(await getMeta(env, 'vapid'));
}
export async function vapidHeader(endpoint, v, subject) {
  const h = b64u.enc(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const c = b64u.enc(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })));
  const key = await crypto.subtle.importKey('jwk', v.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(h + '.' + c));
  return `vapid t=${h}.${c}.${b64u.enc(sig)}, k=${v.pub}`;
}
async function subs(env) { return JSON.parse((await getMeta(env, 'subs')) || '[]'); }
async function pushAll(env, msg, ttl = 3600) {
  const list = await subs(env); if (!list.length) return [];
  const v = await vapidKeys(env); const subject = env.APP_URL || 'mailto:grind-app@users.noreply.github.com';
  const keep = [], results = [];
  for (const s of list) {
    try {
      const r = await fetch(s.endpoint, { method: 'POST', headers: { TTL: String(ttl), Urgency: 'high', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', Authorization: await vapidHeader(s.endpoint, v, subject) }, body: await encryptPayload(s, JSON.stringify(msg)) });
      results.push(r.status); if (r.status !== 404 && r.status !== 410) keep.push(s);
    } catch (e) { results.push('error'); keep.push(s); }
  }
  if (keep.length !== list.length) await setMeta(env, 'subs', JSON.stringify(keep));
  return results;
}

/* ---------- rest timer: the app goes to sleep when you leave it, so the server sends the "go" push ---------- */
export class RestTimer extends DurableObject {
  async start(t) { await this.ctx.storage.put('t', t); await this.ctx.storage.setAlarm(t.end); }
  async stop() { await this.ctx.storage.deleteAlarm(); await this.ctx.storage.delete('t'); }
  async alarm() {
    const t = await this.ctx.storage.get('t'); await this.ctx.storage.delete('t');
    if (!t || Date.now() - t.end > 60000) return; // a stale alarm is useless; skip it
    await ensureSchema(this.env);
    await pushAll(this.env, { title: "Rest's over.", body: t.ex ? `Next set of ${t.ex}. Get up.` : 'Next set. Get up.', tag: 'rest', kind: 'rest', url: './' }, 60);
  }
}
const restTimer = env => env.REST.get(env.REST.idFromName('rest'));

/* ---------- Gemini ---------- */
async function gemini(env, { prompt, image, json: asJson, model }) {
  if (!env.GEMINI_API_KEY) throw Object.assign(new Error('No Gemini key set up yet.'), { status: 503 });
  const m = /^[a-z0-9.\-]{3,60}$/.test(model || '') ? model : (env.GEMINI_MODEL || 'gemini-flash-lite-latest');
  const parts = [{ text: String(prompt).slice(0, 60000) }];
  if (image) parts.push({ inline_data: { mime_type: 'image/jpeg', data: image } });
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
    body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: asJson ? { responseMimeType: 'application/json', temperature: 0.3 } : { temperature: 0.9 } })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error?.message || 'Gemini error ' + r.status), { status: r.status === 429 ? 429 : r.status === 404 ? 404 : 502 });
  const text = (j.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
  if (!text) throw Object.assign(new Error('Gemini gave an empty answer.'), { status: 502 });
  return text;
}
const parseJson = t => { try { return JSON.parse(t); } catch (e) { const m = t.match(/[\[{][\s\S]*[\]}]/); return m ? JSON.parse(m[0]) : null; } };

/* ---------- inbox: AI logs photos/notes into the day ---------- */
async function library(env) {
  const r = await env.DB.prepare("SELECT data FROM docs WHERE path LIKE 'foods/%' AND data IS NOT NULL").all();
  const m = {}; for (const f of BASEFOODS) m[f.id] = f; for (const row of r.results) { const f = JSON.parse(row.data); m[f.id] = f; }
  return Object.values(m).map(f => `${f.name} | per ${f.base} ${f.unit}: ${f.kcal} kcal, P ${f.p}, C ${f.c}, F ${f.f}`).join('\n');
}
async function processInbox(env, onlyId) {
  const q = onlyId ? env.DB.prepare('SELECT path, data FROM docs WHERE path = ? AND data IS NOT NULL').bind('inbox/' + onlyId)
    : env.DB.prepare("SELECT path, data FROM docs WHERE path LIKE 'inbox/%' AND data IS NOT NULL ORDER BY updated LIMIT 3");
  const rows = (await q.all()).results; let done = 0;
  if (!rows.length) return 0;
  const setDoc = await getDoc(env, 'settings/main'); const set = fillSettings(setDoc?.data); const lib = await library(env);
  for (const row of rows) {
    const it = JSON.parse(row.data); if (it.status !== 'pending') continue;
    const prompt = `You log food for a fitness app. From the ${it.photo ? 'photo and ' : ''}note below, list what was eaten with realistic portion estimates.
Note: """${it.note || '(none)'}""" Meal: ${it.meal || 'other'}.
Prefer these saved foods' numbers when they match:
${lib}
Reply with ONLY JSON: {"ok": boolean, "reason": string, "foods": [{"name": string, "amt": number, "unit": string, "kcal": number, "p": number, "c": number, "f": number, "fib": number|null}]}
Numbers are totals for the amount eaten. Set ok=false with a short reason (under 15 words, e.g. "Can't tell what the sauce is, add a note") if you genuinely can't identify the food or the photo isn't food. Never invent foods that aren't there.`;
    try {
      const r = parseJson(await gemini(env, { prompt, image: it.photo, json: true, model: set.model }));
      if (!r || !r.ok || !Array.isArray(r.foods) || !r.foods.length) { it.status = 'error'; it.err = (r && r.reason) || "Couldn't read it."; await putDoc(env, row.path, it); continue; }
      const dpath = 'days/' + (it.date || new Date().toISOString().slice(0, 10)); const cur = await getDoc(env, dpath); const day = cur ? cur.data : { date: it.date };
      const meal = MEALTAGS.some(m => m[0] === it.meal) ? it.meal : 'other'; let n = 0;
      for (const f of r.foods) { const kcal = Number(f.kcal); if (!f.name || !isFinite(kcal)) continue; const amt = Number(f.amt) || 1; (day.food = day.food || []).push({ id: 'ai' + Math.random().toString(36).slice(2, 9) + (n++), t: it.t || Date.now(), meal, name: String(f.name).slice(0, 80), amt, unit: String(f.unit || 'serving').slice(0, 12), base: amt, per: { kcal, p: num(f.p), c: num(f.c), f: num(f.f), fib: num(f.fib) }, src: it.photo ? 'AI from photo' : 'AI from note' }); }
      await putDoc(env, dpath, day); await putDoc(env, row.path, null); done++;
    } catch (e) { if (e.status === 429) break; it.status = 'error'; it.err = e.status === 404 ? 'AI model not found. Check the model name in Settings.' : e.status === 503 ? 'No Gemini key on the server yet.' : 'AI hiccup. Hit Retry.'; await putDoc(env, row.path, it); }
  }
  return done;
}
const num = v => { const n = Number(v); return v == null || v === '' || !isFinite(n) ? null : n; };

/* ---------- reminders cron ---------- */
function localNow(tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, min: (+p.hour % 24) * 60 + (+p.minute) };
}
export async function dueReminders(ctx, date, nowMin, fired, window = 12) {
  const out = [];
  for (const r of reminders(ctx, date)) {
    if (!ctx.set.rem[r.kind]) continue; const t = hm(r.time);
    if (nowMin >= t && nowMin < t + window && !fired[r.id]) { fired[r.id] = 1; if (r.cond()) out.push({ title: remTitle(r), body: r.body(), tag: r.kind + '-' + r.time, kind: r.kind }); }
  }
  return out;
}
async function runCron(env) {
  await ensureSchema(env);
  const setDoc = await getDoc(env, 'settings/main'); const set = fillSettings(setDoc?.data);
  const now = localNow(set.tz || 'America/New_York');
  const days = {}; for (const d of [now.date, addD(now.date, 1)]) { const x = await getDoc(env, 'days/' + d); if (x) days[d] = x.data; }
  const firedKey = 'fired:' + now.date; const fired = JSON.parse((await getMeta(env, firedKey)) || '{}'); const before = JSON.stringify(fired);
  const msgs = await dueReminders({ set, days }, now.date, now.min, fired);
  if (JSON.stringify(fired) !== before) await setMeta(env, firedKey, JSON.stringify(fired));
  for (const m of msgs) await pushAll(env, { ...m, url: './' });
  if (set.autoInbox) { try { await processInbox(env); } catch (e) { } }
  if (now.min < 10) await env.DB.prepare("DELETE FROM meta WHERE k LIKE 'fired:%' AND k < ?").bind('fired:' + addD(now.date, -3)).run();
}

/* ---------- HTTP ---------- */
async function handle(req, env) {
  const url = new URL(req.url); const p = url.pathname;
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (p === '/' || p === '/api/ping') return json({ ok: true, app: 'grind' });
  if (!(await authed(req, env))) return json({ error: 'Wrong password' }, 401);
  await ensureSchema(env);
  if (p === '/api/state' && req.method === 'GET') {
    const since = new Date(Date.now() - 150 * 864e5).toISOString().slice(0, 10);
    const r = await env.DB.prepare("SELECT path, data, updated FROM docs WHERE data IS NOT NULL AND (path NOT LIKE 'days/%' OR path >= ?)").bind('days/' + since).all();
    return json({ now: Date.now(), docs: r.results.map(x => ({ path: x.path, data: JSON.parse(x.data), updated: x.updated })) });
  }
  if (p === '/api/changes' && req.method === 'GET') {
    const since = Number(url.searchParams.get('since')) || 0;
    const r = await env.DB.prepare('SELECT path, data, updated FROM docs WHERE updated > ? ORDER BY updated LIMIT 500').bind(since).all();
    return json({ now: Date.now(), docs: r.results.map(x => ({ path: x.path, data: x.data == null ? null : JSON.parse(x.data), updated: x.updated })) });
  }
  if (p.startsWith('/api/doc/')) {
    const path = decodeURIComponent(p.slice(9)); if (!PATH_RE.test(path)) return json({ error: 'Bad path' }, 400);
    if (req.method === 'DELETE') { const updated = await putDoc(env, path, null); return json({ updated }); }
    if (req.method === 'PUT') {
      const body = await req.text(); if (body.length > 1_500_000) return json({ error: 'Too big' }, 413);
      let { data } = JSON.parse(body); if (!data || typeof data !== 'object') return json({ error: 'Bad body' }, 400);
      if (path.startsWith('days/')) { const cur = await getDoc(env, path); data = mergeDay(cur && cur.data, data); }
      const updated = await putDoc(env, path, data); return json({ updated, data });
    }
  }
  if (p === '/api/ai' && req.method === 'POST') {
    const b = await req.json().catch(() => ({}));
    try { return json({ text: await gemini(env, b) }); } catch (e) { return json({ error: e.message }, e.status || 502); }
  }
  if (p === '/api/inbox/run' && req.method === 'POST') { const b = await req.json().catch(() => ({})); return json({ done: await processInbox(env, b.id) }); }
  if (p === '/api/vapid') return json({ publicKey: (await vapidKeys(env)).pub });
  if (p === '/api/subscribe' && req.method === 'POST') {
    const { sub } = await req.json(); if (!sub || !sub.endpoint || !sub.keys) return json({ error: 'Bad subscription' }, 400);
    const list = (await subs(env)).filter(s => s.endpoint !== sub.endpoint); list.push({ endpoint: sub.endpoint, keys: sub.keys, at: Date.now() });
    await setMeta(env, 'subs', JSON.stringify(list.slice(-5))); return json({ ok: true, devices: list.length });
  }
  if (p === '/api/timer' && req.method === 'POST') {
    const b = await req.json().catch(() => ({})); const ms = Number(b.ms);
    if (!(ms > 0 && ms <= 30 * 60000)) return json({ error: 'Bad time' }, 400);
    await restTimer(env).start({ end: Date.now() + ms, ex: String(b.ex || '').slice(0, 60) }); return json({ ok: true });
  }
  if (p === '/api/timer' && req.method === 'DELETE') { await restTimer(env).stop(); return json({ ok: true }); }
  if (p === '/api/test-push'&& req.method === 'POST') return json({ results: await pushAll(env, { title: 'Grind is live.', body: "Notifications work. Now there's no excuse.", tag: 'test', url: './' }) });
  return json({ error: 'Not found' }, 404);
}

export default {
  async fetch(req, env) { try { return await handle(req, env); } catch (e) { return json({ error: 'Server error: ' + e.message }, 500); } },
  async scheduled(event, env, ctx) { ctx.waitUntil(runCron(env)); }
};
