import * as P from './plan.js';
import * as SUP from './setup.js';
const { pad, ymd, pd, addD, hm, t12, num, f0, f1, DOW, fmtDate, clone, CTYPES, BASEFOODS, MEALS, MEALTAGS, NUT, ev, sleepHrs, FE_TOPICS } = P;

/* ---------- helpers ---------- */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => ymd(new Date());
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const LS = { get(k) { try { return JSON.parse(localStorage.getItem('grind.' + k)); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem('grind.' + k, JSON.stringify(v)); } catch (e) { } } };
const CFG = window.GRIND_CONFIG || {};
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/* ---------- state ---------- */
const S = { set: P.fillSettings({}), days: {}, foods: {}, inbox: {}, cur: today(), tab: LS.get('tab') || 'today', range: 7, ai: null, busy: false, dirtyRender: false, since: 0, online: true, me: LS.get('me'), su: null, showCode: LS.get('showCode') || '' };
const planFor = d => P.planFor(S, d), sesStatus = (d, s) => P.sesStatus(S, d, s), totals = d => P.totals(S, d), water = d => P.water(S, d), reminders = d => P.reminders(S, d), roastLine = (d, sid) => P.roastLine(S, d, sid);
const settings = () => P.fillSettings(S.set);
const tracks = k => P.tracks(S, k);
const hasStudy = () => (S.set.study || []).length > 0 || !!S.set.feDate;
// Codes look like GRIND-7K4P-2XQM; anything else in the token slot is the owner's original app password.
const ABC = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const normCode = v => { const t = String(v || '').toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/^GRIND/, ''); return t.length === 8 && [...t].every(c => ABC.includes(c)) ? 'GRIND-' + t.slice(0, 4) + '-' + t.slice(4) : ''; };
const myMeals = () => S.set.prog ? (S.set.meals || []) : MEALS;
const needsSetup = () => !!(S.me && !S.me.owner && !S.set.setupDone);
const GOALTXT = { lose: 'losing fat', muscle: 'building muscle', recomp: 'recomping (lose fat, build muscle)', strength: 'getting stronger', health: 'general health' };
// Who the AI is talking to. The owner's original account has no profile, so it keeps the original description.
function aboutMe() {
  const pr = S.set.prof, T = S.set.tg; if (!pr) return `David (24, male, ~175 lb, cutting on ${T.kcal} kcal / ${T.p} g protein, lifts 6 days a week)`;
  return `${pr.name} (${pr.age}, ${pr.sex === 'f' ? 'female' : 'male'}, ~${Math.round(pr.lb)} lb, goal: ${GOALTXT[pr.goal] || 'general fitness'}${tracks('food') ? `, eating ${T.kcal} kcal / ${T.p} g protein` : ''})`;
}
const gymTxt = () => { const e = S.set.prof ? S.set.prof.equip : 'crunch'; return e === 'db' ? 'with dumbbells only' : e === 'bw' ? 'with no equipment (bodyweight, bands, furniture)' : e === 'crunch' ? 'in a commercial gym (Crunch Fitness)' : 'in a commercial gym'; };
function day(d) { return S.days[d] || (S.days[d] = { date: d }); }
function lib() { const m = {}; for (const f of BASEFOODS) m[f.id] = f; for (const id in S.foods) m[id] = S.foods[id]; return m; }

/* ---------- server sync ---------- */
const API = { url: (LS.get('api') || CFG.api || '').replace(/\/$/, ''), tok: LS.get('tok') || '' };
const pend = LS.get('pend') || {};
let flushing = false, retryT = null, cacheT;
function cache() { clearTimeout(cacheT); cacheT = setTimeout(() => LS.set('cache', { set: S.set, days: S.days, foods: S.foods, inbox: S.inbox, since: S.since }), 250); }
async function api(path, opts = {}) {
  let r; try { r = await fetch(API.url + path, { ...opts, headers: { authorization: 'Bearer ' + API.tok, 'content-type': 'application/json' } }); } catch (e) { throw { code: 'offline' }; }
  const j = await r.json().catch(() => null);
  if (r.status === 401) throw { code: 'auth' };
  if (!r.ok) throw { code: 'http', status: r.status, msg: j && j.error };
  return j;
}
function queue(path, data) { pend[path] = data == null ? null : clone(data); LS.set('pend', pend); status(); flush(); }
async function flush() {
  if (flushing || !API.tok) return; flushing = true; clearTimeout(retryT); retryT = null; let failed = false;
  try {
    while (Object.keys(pend).length && !failed) {
      for (const path of Object.keys(pend)) {
        const data = pend[path]; const sent = JSON.stringify(data);
        try {
          const r = data == null ? await api('/api/doc/' + path, { method: 'DELETE' }) : await api('/api/doc/' + path, { method: 'PUT', body: JSON.stringify({ data }) });
          if (JSON.stringify(pend[path]) === sent) { delete pend[path]; if (r && r.data && path.startsWith('days/')) { const id = path.slice(5); if (JSON.stringify(r.data) !== JSON.stringify(S.days[id])) { S.days[id] = r.data; cache(); render(); } } }
          S.online = true;
        } catch (e) { if (e.code === 'auth') { logout("That safe code doesn't work anymore. Restore with your current one.", true); return; } if (e.code === 'http' && e.status === 400) { delete pend[path]; continue; } failed = true; S.online = e.code !== 'offline' ? S.online : false; break; }
      }
    }
  } finally { flushing = false; LS.set('pend', pend); status(); if (failed) retryT = setTimeout(flush, 15000); }
}
function apply(docs, full) {
  if (full) { const keepF = {}, keepI = {}; for (const id in S.foods) if (('foods/' + id) in pend) keepF[id] = S.foods[id]; for (const id in S.inbox) if (('inbox/' + id) in pend) keepI[id] = S.inbox[id]; S.foods = keepF; S.inbox = keepI; }
  for (const x of docs) {
    if (x.path in pend) continue; const [kind, id] = x.path.split('/');
    if (kind === 'settings') { if (x.data) S.set = P.fillSettings(x.data); }
    else if (kind === 'days') { if (x.data) S.days[id] = x.data; else delete S.days[id]; }
    else if (kind === 'foods') { if (x.data) S.foods[id] = x.data; else delete S.foods[id]; }
    else if (kind === 'inbox') { if (x.data) S.inbox[id] = x.data; else delete S.inbox[id]; }
  }
  cache(); render();
}
async function loadAll() { const r = await api('/api/state'); apply(r.docs, true); S.since = r.now; S.online = true; status(); }
async function pull() { if (!API.tok || document.hidden) return; try { const r = await api('/api/changes?since=' + (S.since || 0)); if (r.docs.length) apply(r.docs, false); S.since = r.now; S.online = true; } catch (e) { if (e.code === 'auth') logout("That safe code doesn't work anymore.", true); else S.online = false; } status(); }
function status() { const n = Object.keys(pend).length; const el = $('#sync'); if (!el) return; el.textContent = !API.tok ? 'Not signed in.' : !S.online ? `Offline. ${n ? n + ' change' + (n === 1 ? '' : 's') + ' waiting to sync.' : 'Showing saved data.'}` : n ? 'Saving…' : 'Synced.'; }
function saveDay(d) { const o = day(d); o.u = Date.now(); cache(); queue('days/' + d, o); }
function saveSet() { cache(); queue('settings/main', S.set); }
function saveFood(f) { S.foods[f.id] = f; cache(); queue('foods/' + f.id, f); }
function delFood(id) { delete S.foods[id]; cache(); queue('foods/' + id, null); }
function markDel(d, id) { const o = day(d); o.del = [...(o.del || []), id].slice(-300); }
// Signing out wipes this phone's copy (the server keeps everything; the safe code brings it back).
async function logout(msg, keepPush) {
  if (!keepPush && API.tok) { try { const reg = await navigator.serviceWorker.getRegistration(); const sub = reg && await reg.pushManager.getSubscription(); if (sub) await api('/api/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint: sub.endpoint }) }); } catch (e) { } }
  API.tok = ''; for (const k of ['tok', 'cache', 'pend', 'me', 'push', 'timer', 'sudraft', 'showCode']) LS.set(k, null); for (const k in pend) delete pend[k];
  S.set = P.fillSettings({}); S.days = {}; S.foods = {}; S.inbox = {}; S.since = 0; S.me = null; S.su = null; S.showCode = ''; S.confirmOut = false; tEnd = 0;
  S.loginMsg = msg || ''; forceRender();
}

/* ---------- AI (free Gemini via your worker) ---------- */
// Chat asks for the stronger free model first and drops to the lite one if that's busy or missing.
async function ai(prompt, { json, image, model } = {}) {
  let r;
  try { r = await api('/api/ai', { method: 'POST', body: JSON.stringify({ prompt, json: !!json, image, model: model || S.set.model }) }); }
  catch (e) { if (!model || model === S.set.model || e.code === 'offline' || e.code === 'auth') throw e; r = await api('/api/ai', { method: 'POST', body: JSON.stringify({ prompt, json: !!json, image, model: S.set.model }) }); }
  if (!json) return r.text;
  try { return JSON.parse(r.text); } catch (e) { const m = r.text.match(/[\[{][\s\S]*[\]}]/); if (m) try { return JSON.parse(m[0]); } catch (e2) { } throw { code: 'invalid_json' }; }
}
function errMsg(e) { const c = e && e.code, st = e && e.status; return c === 'offline' ? "You're offline. Log by hand; it syncs later." : st === 429 ? 'Hit the free AI limit. Try again in a minute, or log by hand.' : st === 404 ? 'AI model not found. Check the model name in Settings.' : st === 503 ? 'The AI key isn\'t set up on your server yet.' : c === 'invalid_json' ? 'The AI answer came back garbled. Try again.' : 'Couldn\'t reach the AI. Try again.'; }
async function shrink(file, max = 1024) { try { const bmp = await createImageBitmap(file); const sc = Math.min(1, max / Math.max(bmp.width, bmp.height)); const c = document.createElement('canvas'); c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.8).split(',')[1]; } catch (e) { return null; } }

/* ---------- push notifications ---------- */
const pushOn = () => !!LS.get('push') && typeof Notification !== 'undefined' && Notification.permission === 'granted';
function b64uDec(str) { str = str.replace(/-/g, '+').replace(/_/g, '/'); while (str.length % 4) str += '='; const s = atob(str); const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; }
async function enablePush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) { toast('Not here.', isIOS() ? 'Add Grind to your Home Screen first, then open it from the icon.' : 'This browser can\'t do push notifications.', ''); return; }
  const perm = await Notification.requestPermission(); if (perm !== 'granted') { toast('Blocked.', 'Notifications are off for Grind. Turn them on in your phone\'s Settings → Notifications.', ''); return; }
  try {
    const reg = await navigator.serviceWorker.ready; const { publicKey } = await api('/api/vapid');
    let sub = await reg.pushManager.getSubscription(); if (sub) { const cur = new Uint8Array(sub.options.applicationServerKey || []); const want = b64uDec(publicKey); if (cur.length && cur.join() !== want.join()) { await sub.unsubscribe(); sub = null; } }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uDec(publicKey) });
    await api('/api/subscribe', { method: 'POST', body: JSON.stringify({ sub: sub.toJSON() }) }); LS.set('push', 1); toast('Notifications on.', 'Hit "Send a test" to make sure they land.', ''); forceRender();
  } catch (e) { toast('Didn\'t work.', errMsg(e), ''); }
}
async function testPush() { try { const r = await api('/api/test-push', { method: 'POST' }); toast('Sent.', r.results.length ? 'Should buzz in a few seconds. Lock your phone to see it.' : 'No phone registered yet. Turn notifications on first.', ''); } catch (e) { toast('Test failed.', errMsg(e), ''); } }

/* ---------- in-app reminders (only when push is off) ---------- */
function tick() {
  const d = today(); if (S.cur !== d && S.lastToday && S.lastToday !== d) { S.cur = d; render(); } S.lastToday = d;
  if (pushOn() || !API.tok || needsSetup() || S.su) return; const now = nowMin(); const fired = LS.get('fired.' + d) || {}; let ch = false;
  for (const r of reminders(d)) { if (!S.set.rem[r.kind]) continue; const t = hm(r.time); if (now >= t && now < t + 40 && !fired[r.id]) { fired[r.id] = 1; ch = true; if (r.cond()) toast(P.remTitle(r), r.body(), r.kind); } }
  if (ch) LS.set('fired.' + d, fired);
}
function toast(title, body, kind) { const el = document.createElement('div'); el.className = 'toast' + (kind === 'roast' ? ' roast' : ''); el.innerHTML = `<div><b></b><span></span></div><button class="x" aria-label="Dismiss">×</button>`; el.querySelector('b').textContent = title; el.querySelector('span').textContent = body; el.querySelector('.x').onclick = () => el.remove(); $('#toasts').prepend(el); setTimeout(() => el.remove(), 9000); }

/* ---------- rest timer ---------- */
let tEnd = LS.get('timer') || 0, tEx = '', tInt;
const restFor = e => { const R = S.set.rest || {}; return (e.sec ? R.s : e.c ? R.c : R.o) || (e.sec ? 45 : e.c ? 150 : 75); };
const mmss = sec => sec < 60 ? sec + ' s' : Math.floor(sec / 60) + ':' + pad(sec % 60);
function startTimer(sec, ex) { tEnd = Date.now() + sec * 1000; tEx = ex || ''; LS.set('timer', tEnd); runTimer(); syncTimer(); }
// The countdown only ticks while the app is open, so the server also gets the time left and pushes "Rest's over" when it hits zero.
function syncTimer() { if (!pushOn() || !API.tok) return; const ms = tEnd - Date.now(); (ms > 0 ? api('/api/timer', { method: 'POST', body: JSON.stringify({ ms, ex: tEx }) }) : api('/api/timer', { method: 'DELETE' })).catch(() => {}); }
function runTimer() { clearInterval(tInt); const el = $('#timer'); if (!tEnd) { el.style.display = 'none'; return; } el.style.display = 'block'; const up = () => { const left = Math.round((tEnd - Date.now()) / 1000); if (left <= 0) { el.classList.add('done'); $('#clk').textContent = 'Go'; if (left < -1 && left > -3) { try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch (e) { } } if (left < -60) { tEnd = 0; LS.set('timer', 0); el.style.display = 'none'; el.classList.remove('done'); clearInterval(tInt); } } else { el.classList.remove('done'); $('#clk').textContent = Math.floor(left / 60) + ':' + pad(left % 60); } }; up(); tInt = setInterval(up, 500); }

/* ---------- replace-an-exercise sheet ---------- */
function renderEdit() {
  const el = $('#sheet'); const E = S.ed; const u = E.sec ? 'Seconds' : 'Reps';
  el.innerHTML = `<div class="sh-in" role="dialog" aria-modal="true" aria-labelledby="shT"><div class="row"><h3 id="shT" style="margin:0">Edit ${esc(E.name)}</h3><button class="x sp" data-a="edclose" aria-label="Close">×</button></div>
  <label class="f" style="margin-top:12px">Sets</label><div class="row step"><button class="btn" data-a="edstep" data-v="-1" aria-label="One less set">−</button><input type="number" inputmode="numeric" id="edSets" value="${E.sets}" min="${E.min}" max="12" style="text-align:center;flex:1"><button class="btn" data-a="edstep" data-v="1" aria-label="One more set">+</button></div>
  ${E.min > 1 ? `<p class="tiny mute" style="margin:4px 0 0">You've finished ${E.min}, so it can't go lower than that.</p>` : ''}
  <div class="grid2" style="margin-top:10px"><label class="f">${u} from<input type="number" inputmode="numeric" id="edLo" value="${esc(E.lo ?? '')}" placeholder="e.g. 8"></label><label class="f">${u} to<input type="number" inputmode="numeric" id="edHi" value="${esc(E.hi ?? '')}" placeholder="e.g. 10"></label></div>
  ${E.key ? `<label class="row small" style="margin-top:14px"><input type="checkbox" id="edPerm" ${E.perm ? 'checked' : ''} style="width:22px;height:22px;min-height:0"> Keep it for future workouts too</label>
  <p class="tiny mute" style="margin:4px 0 0">Off: just today. On: every time ${esc(E.key)} comes up (deload weeks still trim the sets). Undo in Settings.</p>` : ''}
  <button class="btn pri" style="width:100%;margin-top:14px" data-a="edgo">Save</button></div>`;
  el.hidden = false; document.body.style.overflow = 'hidden';
}
function doEdit() {
  const E = S.ed; if (!E) return; const n = v => { const x = parseInt(v, 10); return Number.isFinite(x) && x > 0 ? x : null; };
  const N = Math.min(12, Math.max(E.min, 1, n($('#edSets').value) || E.sets)); let lo = n($('#edLo').value), hi = n($('#edHi').value);
  if (lo == null) lo = hi; if (hi == null) hi = lo; if (lo != null && lo > hi) [lo, hi] = [hi, lo];
  const perm = !!($('#edPerm') && $('#edPerm').checked);
  const L = liftMut(S.cur, E.s); const e = L.ex[E.i]; const mine = x => e.x ? true : !x.x;
  const lw = [...e.sets].reverse().find(x => x.w !== '' && x.w != null)?.w ?? '';
  let cnt = e.sets.filter(mine).length;
  while (cnt < N) { const k = e.x ? e.sets.length : (e.sets.findIndex(x => x.x) + 1 || e.sets.length + 1) - 1; e.sets.splice(k, 0, { w: e.sec ? '' : lw, r: '', rir: '', done: false, ...(e.x ? { x: 1 } : {}) }); cnt++; }
  while (cnt > N) { let k = -1; e.sets.forEach((x, j) => { if (mine(x) && !x.done) k = j; }); if (k < 0) break; e.sets.splice(k, 1); cnt--; }
  e.lo = lo; e.hi = hi;
  if (perm && E.key) { S.set.scheme = S.set.scheme || {}; S.set.scheme[E.key] = { s: N, lo, hi }; saveSet(); }
  saveDay(S.cur); S.ed = null; renderSheet(); forceRender();
  toast('Updated.', `${e.n}: ${N} × ${lo != null ? lo + (hi !== lo ? '–' + hi : '') + (e.sec ? ' s' : ' reps') : '—'}${perm && E.key ? ', from now on.' : ', just today.'}`, '');
}
function renderSheet() {
  if (!S.rep && !S.ed && S.ax) { renderAx(); return; }
  if (!S.rep && S.ed) { renderEdit(); return; }
  const el = $('#sheet'); const R = S.rep; if (!R) { el.hidden = true; el.innerHTML = ''; document.body.style.overflow = ''; return; }
  el.innerHTML = `<div class="sh-in" role="dialog" aria-modal="true" aria-labelledby="shT"><div class="row"><h3 id="shT" style="margin:0">Replace ${esc(R.name)}</h3><button class="x sp" data-a="repclose" aria-label="Close">×</button></div>
  <label class="f" style="margin-top:12px">Type your replacement<input type="text" id="repTxt" value="${esc(R.txt)}" placeholder="e.g. Machine row" autocomplete="off"></label>
  <button class="btn pri" style="width:100%;margin-top:8px" data-a="repgo">Use this</button>
  <div class="tiny mute" style="text-align:center;margin:12px 0">or</div>
  <button class="btn" style="width:100%" data-a="repai" ${R.busy ? 'disabled' : ''}>${R.busy ? 'Thinking…' : R.sug.length ? 'Get 3 more ideas' : '✦ AI suggest'}</button>
  ${R.err ? `<p class="small" style="color:var(--bad);margin:8px 0 0">${esc(R.err)}</p>` : ''}
  ${R.sug.map((x, k) => `<button class="sug" data-a="repgo" data-k="${k}"><b>${esc(x.n)}</b><span>${esc(x.why || '')}</span></button>`).join('')}
  <label class="row small" style="margin-top:14px"><input type="checkbox" id="repPerm" ${R.perm ? 'checked' : ''} style="width:22px;height:22px;min-height:0"> Swap it in future workouts too</label>
  <p class="tiny mute" style="margin:4px 0 0">Off: just today. On: every time ${esc(R.orig)} comes up. Undo in Settings.</p></div>`;
  el.hidden = false; document.body.style.overflow = 'hidden';
}
/* ---------- AI-suggested extra exercise sheet ---------- */
function renderAx() {
  const el = $('#sheet'); const X = S.ax; const sn = (planFor(S.cur).ses.find(x => x.id === X.s) || {}).name || 'this';
  el.innerHTML = `<div class="sh-in" role="dialog" aria-modal="true" aria-labelledby="shT"><div class="row"><h3 id="shT" style="margin:0">Add to ${esc(sn)} day</h3><button class="x sp" data-a="repclose" aria-label="Close">×</button></div>
  <label class="f" style="margin-top:12px">Anything specific? (optional)<input type="text" id="axTxt" value="${esc(X.txt)}" placeholder="e.g. more arms · abs · 5-min finisher · bad shoulder" autocomplete="off"></label>
  <button class="btn pri" style="width:100%;margin-top:8px" data-a="axai" ${X.busy ? 'disabled' : ''}>${X.busy ? 'Thinking…' : X.sug.length ? 'Get 3 more ideas' : '✦ Get ideas'}</button>
  ${X.err ? `<p class="small" style="color:var(--bad);margin:8px 0 0">${esc(X.err)}</p>` : ''}
  ${X.sug.map((x, k) => `<button class="sug" data-a="axgo" data-k="${k}"><b>${esc(x.n)}</b><span>${x.sets} × ${x.lo}${x.hi !== x.lo ? '–' + x.hi : ''} ${x.sec ? 's' : 'reps'} · ${esc(x.why || '')}</span></button>`).join('')}
  ${X.sug.length ? '<p class="tiny mute" style="margin:10px 0 0">Tap one to add it to today as extra. Edit sets and reps after with the ✎ chip.</p>' : ''}</div>`;
  el.hidden = false; document.body.style.overflow = 'hidden';
}
// What's already been hit this week, so the AI can fill a gap instead of piling on.
function weekLifts(d) {
  const out = [];
  for (const k of weekOf(d)) { if (k === d) continue; const L = S.days[k]?.lift; if (!L) continue; for (const sid in L) { const ex = (L[sid].ex || []).filter(e => e.sets.some(x => x.done)).map(e => e.n); if (ex.length) out.push(`${DOW[pd(k).getDay()]}: ${ex.join(', ')}`); } }
  return out.join('; ');
}
function doAddEx(x) {
  const X = S.ax; if (!X || !x) return; const L = liftMut(S.cur, X.s);
  if (L.ex.some(e => e.n.toLowerCase() === x.n.toLowerCase())) { toast('Already in.', `${x.n} is already in today's session.`, ''); return; }
  const last = lastFor(x.n, S.cur); const lw = x.sec ? '' : last ? (last.e.sets.filter(y => y.done).map(y => y.w).find(w => w !== '' && w != null) ?? '') : '';
  L.ex.push({ n: x.n, lo: x.lo, hi: x.hi, ...(x.sec ? { sec: true } : {}), x: 1, ai: 1, sets: Array.from({ length: x.sets }, () => ({ w: lw, r: '', rir: '', done: false, x: 1 })) });
  saveDay(S.cur); S.ax = null; renderSheet(); forceRender(); toast('Added.', `${x.n}, ${x.sets} × ${x.lo}${x.hi !== x.lo ? '–' + x.hi : ''}${x.sec ? ' s' : ''}. Logged as extra.`, '');
}
function doReplace(name) {
  const R = S.rep; name = String(name || '').trim().slice(0, 80); if (!R || !name) return;
  const L = liftMut(S.cur, R.s); const e = L.ex[R.i]; const old = e.n; if (name === old) { S.rep = null; renderSheet(); return; }
  e.orig = e.orig || old; e.n = name;
  const last = lastFor(name, S.cur); const lw = last ? (last.e.sets.filter(x => x.done && !x.x).map(x => x.w).find(w => w !== '' && w != null) ?? '') : '';
  e.sets.forEach(x => { if (!x.done) x.w = e.sec ? '' : lw; });
  if (R.perm) { S.set.swap = S.set.swap || {}; if (name === e.orig) delete S.set.swap[e.orig]; else S.set.swap[e.orig] = name; saveSet(); }
  saveDay(S.cur); S.rep = null; renderSheet(); forceRender(); toast('Swapped.', `${old} → ${name}${R.perm ? ', from now on.' : ', just today.'}`, '');
}

/* ---------- lifting helpers ---------- */
function datesBefore(d) { return Object.keys(S.days).filter(k => k < d).sort().reverse(); }
function lastFor(name, d) { for (const k of datesBefore(d)) { const L = S.days[k].lift; if (!L) continue; for (const sid in L) { const e = (L[sid].ex || []).find(x => x.n === name); if (e && e.sets.some(s => s.done)) return { date: k, e }; } } return null; }
function liftSes(d, sid, create) {
  const D = S.days[d]; if (D && D.lift && D.lift[sid]) return D.lift[sid];
  const Pl = planFor(d); const dl = Pl.wi.deload;
  const SW = S.set.swap || {}; const SC = S.set.scheme || {};
  const L = { st: 'planned', ex: Pl.ex.map(([n0, s, lo, hi, o = {}]) => { const n = SW[n0] || n0; const sc = SC[n0]; if (sc) { s = sc.s || s; lo = sc.lo; hi = sc.hi; } const ps = dl ? Math.max(1, Math.round(s * 2 / 3)) : s; const last = lastFor(n, d); const lw = last ? (last.e.sets.filter(x => x.done && !x.x).map(x => x.w).find(w => w !== '' && w != null) ?? '') : ''; return { n, ...(n !== n0 ? { orig: n0 } : {}), lo, hi, c: !!o.c, side: !!o.side, sec: !!o.sec, sets: Array.from({ length: ps }, () => ({ w: o.sec ? '' : lw, r: '', rir: '', done: false })) }; }) };
  if (create) { const o = day(d); o.lift = o.lift || {}; o.lift[sid] = L; } return L;
}
const wr = (w, r, sec) => (w !== '' && w != null ? w + '×' : '') + r + (sec ? 's' : '');
function setsStr(e) { return e.sets.filter(s => s.done).map(s => wr(s.w, s.r, e.sec) + ((s.drops || []).filter(x => num(x.r) != null).map(x => ' ↓' + wr(x.w, x.r)).join(''))).join(', '); }
function suggest(e, d) {
  if (e.sec || e.x) return null; const last = lastFor(e.n, d); if (!last) return null; const le = last.e; const pl = le.sets.filter(s => !s.x); const w = num(pl.find(s => num(s.w) != null)?.w); const txt = 'Last (' + fmtDate(last.date) + '): ' + setsStr(le);
  if (!pl.length || !pl.every(s => s.done && num(s.r) != null)) return { k: 'hold', txt: txt + '. Finish all the sets before adding weight.' };
  if (!pl.every(s => num(s.r) >= le.hi)) return { k: 'hold', txt: txt + '. Same weight. Beat the reps.' };
  if (!pl.every(s => num(s.rir) != null)) return { k: 'ask', txt: txt + '. Top of the range. Log reps in reserve to unlock a weight bump.' };
  if (!pl.every(s => num(s.rir) >= 1)) return { k: 'hold', txt: txt + '. Top of the range but at failure. Hold the weight one more time.' };
  if (w == null) return null; return { k: 'up', w: w + S.set.inc, txt: txt + '. Clean and in range.' };
}
function e1rm(w, r) { w = num(w); r = num(r); if (!w || !r || r > 12) return null; return w * (1 + r / 30); }
const ST = { done: ['ok', 'Done'], started: ['warn', 'In progress'], skipped: ['bad', 'Skipped'], pending: ['', 'Planned'] };
function entryFrom(f, amt, meal) { return { id: uid(), t: Date.now(), meal, name: f.name, amt, unit: f.unit, base: f.base, per: { kcal: f.kcal, p: f.p, c: f.c, f: f.f, fib: f.fib ?? null }, src: f.src || '' }; }

/* ---------- render ---------- */
const ICON = { study: '<path d="M4 5.5C4 4.7 4.7 4 5.5 4H11v15H5.5A1.5 1.5 0 004 20.5zM20 5.5c0-.8-.7-1.5-1.5-1.5H13v15h5.5c.6 0 1.1.2 1.5.6zM4 20.5c0-.8.7-1.5 1.5-1.5H11v1H5.5zM13 19h5.5c.8 0 1.5.7 1.5 1.5V21h-7z"/>', today: '<path d="M4 12l8-7 8 7v8h-5v-5h-6v5H4z"/>', train: '<path d="M3 10h2v4H3zM19 10h2v4h-2zM6 7h3v10H6zM15 7h3v10h-3zM9 11h6v2H9z"/>', food: '<path d="M7 3v8a2 2 0 002 2v8h2v-8a2 2 0 002-2V3h-2v6h-1V3H9v6H8V3zM16 3c-1.5 0-2 2-2 5s1 4 2 4v9h2V3z"/>', prog: '<path d="M4 20V10h3v10zM10.5 20V4h3v16zM17 20v-7h3v7z"/>', set: '<path d="M12 8a4 4 0 100 8 4 4 0 000-8zm8.5 4l2-1.5-2-3.5-2.4.8a7 7 0 00-1.6-.9L16 4h-4l-.5 2.9a7 7 0 00-1.6.9L7.5 7 5.5 10.5l2 1.5-2 1.5 2 3.5 2.4-.8c.5.4 1 .7 1.6.9L12 20h4l.5-2.9c.6-.2 1.1-.5 1.6-.9l2.4.8 2-3.5z"/>' };
const TABS = [['today', 'Today'], ['train', 'Train'], ['food', 'Food'], ['study', 'Study'], ['prog', 'Progress'], ['set', 'Settings']];
const tabOn = k => k === 'train' ? (tracks('lift') || tracks('cardio')) : k === 'food' ? tracks('food') : k === 'study' ? hasStudy() : true;
function renderTabs() { const ni = Object.keys(S.inbox).length; $('#tabs').innerHTML = API.tok && !S.su && !S.showCode && !needsSetup() ? TABS.filter(([k]) => tabOn(k)).map(([k, l]) => `<button class="tab${S.tab === k ? ' on' : ''}" data-a="tab" data-v="${k}" aria-current="${S.tab === k ? 'page' : 'false'}"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${ICON[k]}</svg><span class="lb">${l}${k === 'food' && ni ? `<span class="badge">${ni}</span>` : ''}</span></button>`).join('') : ''; }
const inputFocused = () => { const a = document.activeElement; return !!(a && $('#main').contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && a.type !== 'checkbox'); };
function render() { if (S.ptr || inputFocused()) { S.dirtyRender = true; return; } forceRender(); }
function forceRender() {
  S.dirtyRender = false; settings(); const d = S.cur; $('#dlbl').textContent = d === today() ? 'Today' : fmtDate(d); renderTabs(); status();
  if (!API.tok || !API.url) { $('#main').innerHTML = vLogin(); $('.top .in').classList.add('solo'); return; }
  if (needsSetup() && !S.su) startSetup(false);
  if (S.su || S.showCode) { $('.top .in').classList.add('solo'); $('#main').innerHTML = S.showCode ? vCode() : SUP.vSetup(S.su, today()); return; }
  $('.top .in').classList.remove('solo');
  if (!tabOn(S.tab)) S.tab = 'today';
  const V = { today: vToday, train: vTrain, food: vFood, study: vStudy, prog: vProg, set: vSet }[S.tab] || vToday; $('#main').innerHTML = V(d); if (S.tab === 'prog') drawCharts();
}
function meter(label, val, tg, unit, mode) { const p = tg ? Math.min(100, val / tg * 100) : 0; const cls = mode === 'cap' ? (val > tg * 1.03 ? 'bad' : '') : (val >= tg ? 'ok' : ''); return `<div class="m"><div class="lab"><span>${label}</span><span>${f0(val)} / ${f0(tg)} ${unit}</span></div><div class="bar"><i class="${cls}" style="width:${p}%"></i></div></div>`; }

function vLogin() {
  const st = S.wel || {};
  return `<section class="hero" style="margin-top:22px"><div class="big" style="font-size:56px">GRIND<span style="color:var(--acc)">.</span></div><p class="small" style="margin:0">Workouts, food, water and sleep, with a coach that nags you to stay on it. No account, no password: answer a few questions and Grind builds your plan.</p></section>
  ${S.loginMsg ? `<p class="small" style="color:var(--bad);font-weight:600">${esc(S.loginMsg)}</p>` : ''}
  <section class="card"><h3>New here?</h3><label class="f">Invite code<input type="text" id="wInv" value="${esc(st.inv || '')}" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="From whoever sent you the link"></label>
  ${st.err1 ? `<p class="su-err">${esc(st.err1)}</p>` : ''}<button class="btn pri" style="margin-top:10px;width:100%" data-a="signup" ${st.busy ? 'disabled' : ''}>${st.busy === 1 ? 'Starting…' : 'Start my plan'}</button></section>
  <section class="card"><h3>Already have a safe code?</h3><p class="small mute" style="margin-top:0">It brings your plan and logs back on a new or reset phone.</p><label class="f">Safe code<input type="text" id="wCode" value="${esc(st.code || '')}" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="GRIND-XXXX-XXXX"></label>
  ${st.err2 ? `<p class="su-err">${esc(st.err2)}</p>` : ''}<button class="btn" style="margin-top:10px;width:100%" data-a="restore" ${st.busy ? 'disabled' : ''}>${st.busy === 2 ? 'Checking…' : 'Restore my plan'}</button>
  <details style="margin-top:12px"><summary class="small">App owner? Sign in with the app password</summary><input type="password" id="lgPw" autocomplete="current-password" placeholder="APP_PASSWORD" style="margin-top:6px"><button class="btn sm" style="margin-top:8px" data-a="login">Sign in</button></details>
  ${CFG.api ? '' : `<details style="margin-top:8px" open><summary class="small">Server address</summary><input type="text" id="lgApi" value="${esc(API.url || '')}" placeholder="https://grind-api.your-name.workers.dev"></details>`}</section>
  ${isIOS() && !standalone() ? `<section class="card small"><b>On iPhone:</b> tap Share → Add to Home Screen, then open Grind from the icon. Notifications only work from the icon.</section>` : ''}`;
}
function vCode() {
  return `<h2>Your safe code</h2><p class="small">Your plan is saved under this code. If you lose your phone or sign out, it's the only way back in. Screenshot it or put it in your notes.</p>
  <section class="hero" style="text-align:center"><div class="big" style="font-size:clamp(30px,9vw,54px);white-space:nowrap;letter-spacing:.02em">${esc(S.showCode)}</div><button class="btn sm" style="margin-top:10px" data-a="copycode">${S.copied ? 'Copied ✓' : 'Copy code'}</button></section>
  <p class="small" style="border-left:4px solid var(--warn);padding:6px 10px">Anyone with this code can open your plan, so keep it private. Nobody can look it up for you if it's lost.</p>
  <div class="su-foot"><button class="btn pri" data-a="codeok">I saved it. Show me today</button></div>`;
}
function startSetup(redo) { const saved = LS.get('sudraft'); S.su = { draft: redo && S.set.setup ? clone(S.set.setup) : (saved && saved.draft) || SUP.newDraft(), step: redo ? 0 : (saved && saved.step) || 0, err: '', canCancel: !!redo }; }
const saveDraft = () => { if (S.su && !S.su.canCancel) LS.set('sudraft', { draft: S.su.draft, step: S.su.step }); };

function pushCard(compact) {
  if (pushOn()) return compact ? '' : `<p class="small" style="margin-top:0;color:var(--ok);font-weight:700">Notifications are on.</p><button class="btn sm" data-a="testpush">Send a test</button>`;
  if (isIOS() && !standalone()) return `<section class="card"><h3>Get real notifications</h3><p class="small" style="margin:0">Tap Share → <b>Add to Home Screen</b>, then open Grind from the new icon and turn them on there. iPhone only allows notifications from the icon.</p></section>`;
  const inner = `<h3>Turn on notifications</h3><p class="small" style="margin:0 0 10px">Water, protein, bedtime, and a roast 30 minutes before every session. They're skipped when you're already on track.</p><button class="btn pri" data-a="push">Turn on notifications</button>`;
  return compact ? `<section class="card">${inner}</section>` : inner;
}

function vToday(d) {
  const Pl = planFor(d); const T = S.set.tg; const t = totals(d); const left = T.kcal - t.kcal; const D = S.days[d] || {}; const wtr = water(d);
  const wi = Pl.wi; const wk = wi.pre ? 'Program starts ' + fmtDate(S.set.start) : `Week ${wi.n} · ${wi.deload ? 'deload week' : 'cycle week ' + (wi.c + 1) + ' of 5'}`;
  let h = pushCard(true) + wheelCard(d) + (!tracks('food') ? `<p class="tiny mute" style="margin:2px 0 0">${esc(fmtDate(d))} · ${esc(Pl.title)} · ${esc(wk)}</p>` : `<section class="hero"><div class="ey">${esc(fmtDate(d))} · ${esc(Pl.title)} · ${esc(wk)}</div>
 <div class="big${left < 0 ? ' over' : ''}">${f0(Math.abs(left))}<small>${left < 0 ? 'kcal over' : 'kcal left'}</small></div>
 <div class="meters">${meter('Protein', t.p, T.p, 'g')}${meter('Carbs', t.c, T.c, 'g', 'cap')}${meter('Fat', t.f, T.f, 'g', 'cap')}${meter('Fiber', t.fib, T.fib, 'g')}</div>
 <div class="row" style="margin-top:12px"><button class="btn sm" data-a="tab" data-v="food">Log food</button><button class="btn sm" data-a="toinbox">Snap for later</button><span class="tiny mute">${f0(t.kcal)} eaten of ${f0(T.kcal)}</span></div></section>`);
  if (Pl.ses.length || tracks('lift') || tracks('cardio')) h += `<section class="card"><h3>Today's work</h3>` + (Pl.ses.length ? Pl.ses.map(s => { const st = sesStatus(d, s); const [c, l] = ST[st]; return `<div class="sess"><div class="t">${esc(t12(s.time).replace(' ', ''))}</div><div style="flex:1"><div class="n">${esc(s.kind === 'lift' ? s.name + ' lift' : s.name + ' · ' + s.min + ' min')}</div><span class="chip ${c}">${l}</span></div><button class="btn sm${st === 'done' ? '' : ' pri'}" data-a="open" data-v="${s.id}">${st === 'done' ? 'View' : 'Go'}</button></div>`; }).join('') : `<p class="empty">Rest day. Nothing scheduled. Recover, eat, drink your water.</p>`) + `</section>`;
  const nm = S.set.mil.find(([tm, oz]) => wtr < oz);
  if (tracks('habit') && (S.set.habits || []).length) { const hb = S.set.habits.filter(x => (x.days || [0, 1, 2, 3, 4, 5, 6]).includes(Pl.dow)); if (hb.length) h += `<section class="card"><h3>Habits</h3>${hb.map(x => { const on = !!(D.habits || {})[x.id]; return `<div class="sess"><div style="flex:1;font-weight:600">${esc(x.n)}</div><button class="btn sm${on ? ' ok' : ' pri'}" data-a="habit" data-v="${esc(x.id)}">${on ? 'Done ✓' : 'Done'}</button></div>`; }).join('')}</section>`; }
  if (tracks('water')) h += `<section class="card"><div class="row"><h3 style="margin:0">Water</h3><span class="sp" style="font:800 28px 'Barlow Condensed'">${f1(wtr)}<span class="tiny mute"> / ${T.water} oz</span></span></div>
 <div class="bar"><i class="${wtr >= T.water ? 'ok' : ''}" style="width:${Math.min(100, wtr / T.water * 100)}%"></i></div>
 <div class="tiny mute" style="margin-top:6px">${nm ? `Next: ${nm[1]} oz by ${t12(nm[0])} (${f1(nm[1] - wtr)} to go). These are running totals.` : 'Goal hit. Keep sipping with thirst.'}</div>
 <div class="qa">${[8, 12, 16, 16.9, 20, 24, 32].map(o => `<button class="btn" data-a="water" data-v="${o}">+${o}</button>`).join('')}<button class="btn ghost" data-a="wundo" ${D.water && D.water.length ? '' : 'disabled'}>Undo</button></div></section>`;
  const chat = (D.coach || []).slice(-12);
  h += `<section class="card"><div class="row"><h3 style="margin:0">Coach</h3>${chat.length ? '<button class="btn sm ghost sp" data-a="chatclear">Clear chat</button>' : ''}</div>
 ${chat.length ? `<div class="chat">${chat.map(m => `<div class="msg ${m.who === 'me' ? 'me' : 'ai'}">${m.img ? '<span class="tiny mute">📷 photo</span>\n' : ''}${esc(m.text)}</div>`).join('')}${S.ai && S.ai.wait ? '<div class="msg ai mute">Thinking…</div>' : ''}</div>` : `<p class="tiny mute" style="margin:6px 0 8px">Ask anything or tell it what you did. "What should I eat tonight to hit protein?" · "chicken bowl and a Coke for lunch" · "my shoulder hurts on bench, swap?" · "how am I doing this week?"</p>${S.ai && S.ai.wait ? '<p class="ai-out mute">Thinking…</p>' : ''}`}
 <div id="aiOut">${aiResult()}</div>
 <textarea id="aiTxt" placeholder="Ask the coach, or log food, water, weight, sleep…" style="margin-top:8px">${esc(S.aiDraft || '')}</textarea>
 <div class="row" style="margin-top:8px"><button class="btn pri" data-a="ai" ${S.busy ? 'disabled' : ''}>${S.busy ? 'Working…' : 'Send'}</button><label class="btn" style="display:inline-flex;align-items:center">Photo<input type="file" id="aiImg" accept="image/*" hidden></label><span class="tiny mute" id="imgName">${esc(S.aiImg ? S.aiImg.name || 'photo' : '')}</span></div></section>`;
  const sl = D.sleep || {}; const sh = sleepHrs(sl);
  if (tracks('weight') || tracks('steps') || tracks('sleep')) h += `<section class="card"><h3>Body</h3><div class="grid2">
 ${tracks('weight') ? `<label class="f">Morning weight (lb)<input type="number" inputmode="decimal" step="0.1" data-ch="dv" data-k="weight" value="${esc(D.weight ?? '')}" placeholder="lb"></label>` : ''}
 ${tracks('steps') ? `<label class="f">Steps<input type="number" inputmode="numeric" data-ch="dv" data-k="steps" value="${esc(D.steps ?? '')}" placeholder="${T.steps}"></label>` : ''}
 ${tracks('sleep') ? `<label class="f">Bed (last night)<input type="time" data-ch="sleep" data-k="bed" value="${esc(sl.bed || '')}"></label>
 <label class="f">Woke up<input type="time" data-ch="sleep" data-k="wake" value="${esc(sl.wake || '')}"></label>
 <label class="f">Awake in the night (min)<input type="number" inputmode="numeric" data-ch="sleep" data-k="awake" value="${esc(sl.awake ?? '')}" placeholder="0"></label>` : ''}
 ${tracks('weight') ? `<label class="f">Waist (in)${Pl.dow === 0 ? ' <span class="chip acc">Sunday</span>' : ''}<input type="number" inputmode="decimal" step="0.1" data-ch="dv" data-k="waist" value="${esc(D.waist ?? '')}" placeholder="at navel"></label>` : ''}</div>
 <div class="tiny mute" style="margin-top:8px">${tracks('sleep') ? (sh != null ? `Sleep: ${f1(sh)} h (goal ${T.sleep})` : 'Sleep counts toward the day you wake up.') : ''}${tracks('steps') && num(D.steps) != null ? ` · Steps ${Math.round(D.steps / T.steps * 100)}% of goal` : ''}</div></section>`;
  const on = S.set.supps.filter(s => s.on);
  if (on.length) h += `<section class="card"><h3>Supplements</h3>${on.map(s => { const v = (D.supps || {})[s.id]; return `<div class="sess"><div class="t">${esc(t12(s.time).replace(' ', ''))}</div><div style="flex:1;font-weight:600">${esc(s.name)}</div><button class="btn sm${v === 'taken' ? ' ok' : ''}" data-a="supp" data-v="${s.id}" data-s="taken">${v === 'taken' ? 'Taken' : 'Take'}</button><button class="btn sm ghost" data-a="supp" data-v="${s.id}" data-s="skipped">${v === 'skipped' ? 'Skipped' : 'Skip'}</button></div>`; }).join('')}</section>`;
  const ck = D.check || {};
  h += `<section class="card"><details${Object.keys(ck).length ? ' open' : ''}><summary>Quick check-in (optional, 1–5)</summary>${[['energy', 'Energy'], ['sore', 'Soreness'], ['stress', 'Stress'], ['sq', 'Sleep quality']].map(([k, l]) => `<div class="rate"><span class="small" style="font-weight:600">${l}</span>${[1, 2, 3, 4, 5].map(n => `<button class="${ck[k] === n ? 'on' : ''}" data-a="check" data-k="${k}" data-v="${n}">${n}</button>`).join('')}</div>`).join('')}</details></section>`;
  const rs = reminders(d).filter(r => S.set.rem[r.kind]); let up = d === today() ? rs.filter(r => hm(r.time) >= nowMin()) : rs; let seenW = false; up = up.filter(r => r.kind !== 'water' || (!seenW && (seenW = true)));
  h += `<section class="card"><h3>Coming up</h3>${up.length ? up.slice(0, 7).map(r => `<div class="rem"><span class="tm">${esc(t12(r.time).replace(' ', ''))}</span><span><b>${esc(r.kind === 'water' ? 'Water check' : P.remTitle(r))}</b> <span class="mute">${esc(r.kind === 'roast' ? 'Roast incoming' : r.kind === 'water' ? `Every ${S.set.waterEvery} min until you hit ${S.set.tg.water} oz` : r.kind === 'protein' ? "Only if you're short" : '')}</span></span></div>`).join('') : '<p class="empty">Nothing left today. Go to bed.</p>'}
 <p class="note">${pushOn() ? 'These come as phone notifications, even with the app closed.' : 'Turn on notifications to get these on your phone with the app closed.'}</p></section>`;
  return h;
}
function weekOf(d) { const mon = addD(d, -((pd(d).getDay() + 6) % 7)); return [0, 1, 2, 3, 4, 5, 6].map(i => addD(mon, i)); }
function wheelCard(d) {
  const day = P.checklist(S, d); const dd = day.filter(x => x.done).length, dt = day.length;
  let wd = 0, wt = 0; for (const k of weekOf(d)) { if (S.set.joined && k < S.set.joined) continue; const c = P.checklist(S, k); wt += c.length; wd += c.filter(x => x.done).length; }
  const dp = dt ? dd / dt : 0, wp = wt ? wd / wt : 0; const wk = weekOf(d);
  const ring = (r, p, cls) => { const C = 2 * Math.PI * r; return `<circle cx="100" cy="100" r="${r}" class="trk"/>` + (p > 0 ? `<circle cx="100" cy="100" r="${r}" class="${cls}" stroke-dasharray="${(C * p).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 100 100)"/>` : ''); };
  return `<section class="card wheel"><div class="wrow"><svg viewBox="0 0 200 200" class="rings" role="img" aria-label="Today ${Math.round(dp * 100)} percent, week ${Math.round(wp * 100)} percent">${ring(84, wp, 'wk')}${ring(58, dp, 'dy')}<text x="100" y="98" text-anchor="middle" class="pct">${Math.round(dp * 100)}%</text><text x="100" y="120" text-anchor="middle" class="pl">today</text></svg>
  <div class="wleg"><div><span class="dot2 dy"></span><b>Today</b> ${dd} of ${dt}</div><div><span class="dot2 wk"></span><b>Week</b> ${wd} of ${wt} · ${Math.round(wp * 100)}%</div><div class="tiny mute">${esc(fmtDate(wk[0]))} – ${esc(fmtDate(wk[6]))}</div></div></div>
  <div class="chk2">${day.map(x => `<span class="chip ${x.done ? 'ok' : ''}">${x.done ? '✓' : '○'} ${esc(x.label)}</span>`).join('')}</div></section>`;
}
function aiResult() {
  const A = S.ai; if (!A) return ''; if (A.err) return `<p class="ai-out" style="color:var(--bad)">${esc(A.err)} Your message is still in the box.</p>`; if (A.wait) return ''; const r = A.res; if (!r) return '';
  let h = '';
  if (A.saved) return h + `<p class="tiny" style="color:var(--ok);font-weight:700">Saved to your log.</p>`;
  const fs = r.foods || []; const ex = []; if (num(r.water_oz)) ex.push(['water', `+${f1(r.water_oz)} oz water`]); if (num(r.weight_lb)) ex.push(['weight', `Weight ${f1(r.weight_lb)} lb`]); if (num(r.steps)) ex.push(['steps', `${f0(r.steps)} steps`]); if (r.sleep && r.sleep.bed && r.sleep.wake) ex.push(['sleep', `Sleep ${t12(r.sleep.bed)} to ${t12(r.sleep.wake)}`]);
  if (!fs.length && !ex.length) return h;
  h += `<div class="confirm" style="margin-top:10px"><div class="tiny mute">Check it, fix anything off, then save. Nothing's logged until you do.</div>`;
  h += fs.map((f, i) => `<div class="crow"><input type="checkbox" data-ai="on" data-i="${i}" ${f.on !== false ? 'checked' : ''} aria-label="Include ${esc(f.name)}"><div class="nm"><input type="text" data-ai="name" data-i="${i}" value="${esc(f.name)}"><small>${esc(f1(f.amt))} ${esc(f.unit || '')} · ${esc(MEALTAGS.find(m => m[0] === f.meal)?.[1] || 'Other')}${f.conf === 'low' ? ' · rough guess' : ''}</small></div><span></span>${[['kcal', 'kcal'], ['p', 'Protein'], ['c', 'Carbs'], ['f', 'Fat']].map(([k, l]) => `<label>${l}<input type="number" inputmode="decimal" data-ai="${k}" data-i="${i}" value="${esc(f[k] == null ? '' : Math.round(f[k]))}"></label>`).join('')}</div>`).join('');
  h += ex.map(([k, l]) => `<label class="row" style="padding:6px 0;border-top:1px solid var(--line)"><input type="checkbox" data-ai="x" data-k="${k}" checked style="width:22px;height:22px;min-height:0"> ${esc(l)}</label>`).join('');
  return h + `<div class="row" style="margin-top:10px"><button class="btn ok" data-a="aisave">Save to log</button><button class="btn ghost" data-a="aiclear">Discard</button></div></div>`;
}

function vTrain(d) {
  const Pl = planFor(d); const wi = Pl.wi; const mon = addD(d, -((Pl.dow + 6) % 7));
  let h = `<div class="week">${[0, 1, 2, 3, 4, 5, 6].map(i => { const k = addD(mon, i); const p = planFor(k); let st = ''; if (p.ses.length && !p.wi.pre) { const ss = p.ses.map(s => sesStatus(k, s)); st = ss.every(x => x === 'done') ? 'ok' : ss.some(x => x === 'done' || x === 'started') ? 'part' : (k < today() ? 'miss' : ''); } return `<button class="wd${k === d ? ' cur' : ''}" data-a="goto" data-v="${k}"><b>${DOW[pd(k).getDay()]}</b><span>${esc(p.title.replace(' day', ''))}</span><i class="dot ${st}"></i></button>`; }).join('')}</div>`;
  h += `<h2>${esc(Pl.title)}${wi.deload ? ' <span class="chip warn">Deload week</span>' : ''}</h2><p class="tiny mute" style="margin-top:-4px">${wi.pre ? 'Program starts ' + esc(fmtDate(S.set.start)) : 'Week ' + wi.n + ' · cycle week ' + (wi.c + 1) + ' of 5'}. Scheduled work loads as the plan. Anything you add is logged as extra.</p>`;
  if (!Pl.ses.length) h += `<section class="card"><p class="empty">Full rest. If you want to move, take a walk; it counts toward steps, not as a workout. Do your waist measurement and Sunday review.</p></section>`;
  for (const s of Pl.ses) h += s.kind === 'lift' ? liftCard(d, s) : s.kind === 'study' ? `<section class="card"><div class="row"><h3 style="margin:0">FE study · ${esc(t12(s.time))}</h3><button class="btn sm sp" data-a="tab" data-v="study">Open Study</button></div></section>` : cardioCard(d, s);
  const D = S.days[d] || {}; const xs = Object.entries(D.cardio || {}).filter(([k]) => k.startsWith('x'));
  h += `<section class="card"><h3>Extra cardio</h3>${xs.map(([k, c]) => extraCardio(k, c)).join('') || '<p class="empty">Want more? Add it here. It counts toward your weekly minutes.</p>'}<button class="btn" data-a="xcardio">+ Add extra cardio</button></section>
 <section class="card tiny mute">Rules: stop each working set with 1–2 reps left in the tank. Rest ${mmss(restFor({ c: 1 }))} on big lifts, ${mmss(restFor({}))} on the rest (change it in Settings). A 90-minute window is a limit, not a goal. Sharp, radiating pain or tingling = stop that exercise.</section>`;
  return h;
}
function liftCard(d, s) {
  const L = liftSes(d, s.id, false); const st = sesStatus(d, s); const [c, l] = ST[st]; let done = 0, all = 0; L.ex.forEach(e => e.sets.forEach(x => { all++; if (x.done) done++; }));
  let h = `<section class="card" id="s-${s.id}"><div class="row"><h3 style="margin:0">${esc(s.name)} lift · ${esc(t12(s.time))}</h3><span class="chip ${c} sp">${l}</span></div><div class="tiny mute" style="margin:4px 0">${done} of ${all} sets done${L.start ? ' · started ' + new Date(L.start).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : ''}${L.end && L.start ? ' · ' + Math.round((L.end - L.start) / 60000) + ' min' : ''}</div>`;
  h += warmBlock(L, s);
  L.ex.forEach((e, i) => {
    const sg = suggest(e, d); const rng = e.sec ? `${e.lo}–${e.hi} s` : `${e.lo}–${e.hi} reps`; const plan = e.sets.filter(x => !x.x).length;
    h += `<div class="ex"><div class="exh"><span class="nm">${esc(e.n)}</span><button class="chip edc${e.x ? ' acc' : ''}" data-a="edopen" data-s="${s.id}" data-i="${i}" aria-label="Edit sets and reps">${e.x ? 'Extra · ' + e.sets.length + ' × ' + (e.lo != null ? esc(rng) : '—') : `${plan} × ${e.lo != null ? esc(rng) : '—'}${e.side ? ' per side' : ''}`} ✎</button><span class="tiny mute">rest ${mmss(restFor(e))}</span></div>`;
    if (sg) h += `<div class="tiny" style="margin-top:4px;color:${sg.k === 'up' ? 'var(--ok)' : 'var(--mute)'}">${esc(sg.txt)}${sg.k === 'up' ? ` <button class="btn sm ok" data-a="bump" data-s="${s.id}" data-i="${i}" data-v="${sg.w}">Use ${f1(sg.w)} lb</button>` : ''}</div>`;
    h += `<div class="sets"><div class="set hd"><span>Set</span><span>${e.sec ? 'Load' : 'lb'}${/DB/.test(e.n) ? ' each' : ''}</span><span>${e.sec ? 'Seconds' : 'Reps'}</span><span>RIR</span><span></span></div>`;
    const open = e.sets.findIndex(y => !y.done);
    e.sets.forEach((x, j) => { h += `<div class="set${x.done ? ' done' : ''}"><span class="no${x.x ? ' x' : ''}">${x.x ? '+' : j + 1}</span>
   <input type="number" inputmode="decimal" step="any" aria-label="Weight" data-ch="set" data-s="${s.id}" data-i="${i}" data-j="${j}" data-k="w" value="${esc(x.w)}" placeholder="${e.sec ? 'BW' : '—'}">
   <input type="number" inputmode="numeric" aria-label="Reps" data-ch="set" data-s="${s.id}" data-i="${i}" data-j="${j}" data-k="r" value="${esc(x.r)}" placeholder="${esc(e.lo != null ? e.lo + '–' + e.hi : '')}">
   <input type="number" inputmode="numeric" aria-label="Reps in reserve" data-ch="set" data-s="${s.id}" data-i="${i}" data-j="${j}" data-k="rir" value="${esc(x.rir)}" placeholder="—">
   <button class="chk${x.done ? ' on' : ''}" data-a="setdone" data-s="${s.id}" data-i="${i}" data-j="${j}" aria-label="Mark set done" aria-pressed="${x.done}">✓</button></div>`;
     const at = `data-s="${s.id}" data-i="${i}" data-j="${j}"`;
     (x.drops || []).forEach((dr, k) => { h += `<div class="set drop"><span class="no">↓</span>
   <input type="number" inputmode="decimal" step="any" aria-label="Drop set weight" data-ch="drop" ${at} data-d="${k}" data-k="w" value="${esc(dr.w)}" placeholder="—">
   <input type="number" inputmode="numeric" aria-label="Drop set reps" data-ch="drop" ${at} data-d="${k}" data-k="r" value="${esc(dr.r)}" placeholder="reps">
   <span class="tiny mute">drop</span><button class="dx" data-a="droprm" ${at} data-d="${k}" aria-label="Remove drop set">×</button></div>`; });
     if (!e.sec && (x.done || j === open)) h += `<button class="dropadd" data-a="dropadd" ${at}>+ drop set</button>`; });
    h += `</div><div class="row" style="margin-top:6px"><button class="btn sm" data-a="addset" data-s="${s.id}" data-i="${i}">+ Set</button>${e.sets.some(x => x.x) ? `<button class="btn sm ghost" data-a="rmset" data-s="${s.id}" data-i="${i}">Remove extra set</button>` : ''}${e.x ? `<button class="btn sm ghost" data-a="rmex" data-s="${s.id}" data-i="${i}">Remove exercise</button>` : ''}<button class="btn sm ghost sp" data-a="repopen" data-s="${s.id}" data-i="${i}">⇄ Replace</button></div></div>`;
  });
  h += `<div class="ex"><div class="row"><input type="text" id="nx-${s.id}" placeholder="Add an exercise (e.g. Cable fly)" style="flex:1"><button class="btn" data-a="addex" data-s="${s.id}">+ Add</button></div><button class="btn" style="width:100%;margin-top:8px" data-a="axopen" data-s="${s.id}">✦ AI suggest an exercise</button></div>
 <div class="row" style="margin-top:4px">${L.st === 'done' ? `<button class="btn" data-a="reopen" data-s="${s.id}">Reopen</button>` : `<button class="btn pri" data-a="finish" data-s="${s.id}">Finish workout</button><button class="btn ghost" data-a="skip" data-s="${s.id}">Skip today</button>`}</div></section>`;
  return h;
}
// Stretch & warm-up checklist at the top of each lift. Open until it's all ticked (or the lift is finished).
function warmBlock(L, s) {
  const W = L.warm || {}, SL = P.stretchFor(s.name), n = SL.filter((_, k) => W[k]).length, all = n === SL.length;
  return `<details class="warm"${all || L.st === 'done' ? '' : ' open'}><summary><span class="nm">Stretch &amp; warm-up</span><span class="chip ${all ? 'ok' : ''}">${all ? 'Done' : n + ' of ' + SL.length}</span><span class="tiny mute">about 10 min</span></summary>`
    + SL.map(([nm, dose, tip], k) => `<div class="wu${W[k] ? ' done' : ''}"><div style="flex:1;min-width:0"><div class="small"><b>${esc(nm)}</b> <span class="mute">· ${esc(dose)}</span></div>${tip ? `<div class="tiny mute">${esc(tip)}</div>` : ''}</div><button class="chk${W[k] ? ' on' : ''}" data-a="warm" data-s="${s.id}" data-k="${k}" aria-label="Mark ${esc(nm)} done" aria-pressed="${!!W[k]}">✓</button></div>`).join('')
    + `<p class="tiny mute" style="margin:8px 0">Keep it moving, no long holds. Then do 1–2 light warm-up sets on your first big lift before the working sets.</p>`
    + (all ? '' : `<button class="btn sm" data-a="warmall" data-s="${s.id}">Mark all done</button>`) + `</details>`;
}
function studyCard(d, s) {
  const X = (S.days[d]?.study || {})[s.id] || {}; const st = sesStatus(d, s); const [c, l] = ST[st];
  return `<section class="card" id="s-${s.id}"><div class="row"><h3 style="margin:0">FE study · ${esc(t12(s.time))}</h3><span class="chip ${c} sp">${l}</span></div>
 <p class="small" style="margin:6px 0 10px">${s.min} minutes with Claude. Open your chat, say <b>"FE study"</b>, and we'll pick up where you left off.</p>
 <a class="btn pri" href="https://claude.ai/new" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;text-decoration:none">Open Claude</a>
 <div class="grid2" style="margin-top:12px"><label class="f">Topic<select data-ch="study" data-s="${s.id}" data-k="topic"><option value="">Pick one</option>${FE_TOPICS.map(t => `<option${X.topic === t ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
 <label class="f">Minutes<input type="number" inputmode="numeric" data-ch="study" data-s="${s.id}" data-k="min" value="${esc(X.min ?? '')}" placeholder="${s.min}"></label>
 <label class="f" style="grid-column:1/-1">Notes (what to hit next time)<input type="text" data-ch="study" data-s="${s.id}" data-k="notes" value="${esc(X.notes || '')}"></label></div>
 <div class="row" style="margin-top:10px">${X.done ? `<button class="btn" data-a="sundo" data-s="${s.id}">Mark not done</button>` : `<button class="btn ok" data-a="sdone" data-s="${s.id}" data-m="${s.min}">Done</button><button class="btn ghost" data-a="sskip" data-s="${s.id}">Skip</button>`}</div></section>`;
}
function studyLog() { const out = []; for (const k of Object.keys(S.days)) for (const [id, x] of Object.entries(S.days[k].study || {})) if (x.done) out.push({ date: k, id, ...x }); return out.sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0); }
function vStudy(d) {
  const log = studyLog(); const wk = weekOf(d); const T = S.set;
  let h = `<h2>FE study</h2>`;
  const days = T.feDate ? P.dayDiff(today(), T.feDate) : null;
  h += `<section class="hero"><div class="row" style="align-items:flex-end">${days != null && days >= 0 ? `<div class="big" style="font-size:72px">${days}<small>days to the FE</small></div>` : `<div class="small" style="flex:1">Set your exam date for a countdown.</div>`}</div><label class="f" style="margin-top:8px">Exam date<input type="date" data-ch="sv" data-k="feDate" value="${esc(T.feDate || '')}"></label></section>`;
  let wd = 0, wt = 0, wm = 0; const rows = [];
  for (const k of wk) for (const s of planFor(k).ses.filter(x => x.kind === 'study')) { wt++; const st = sesStatus(k, s); if (st === 'done') { wd++; wm += num((S.days[k]?.study || {})[s.id]?.min) || s.min; } rows.push({ k, s, st }); }
  for (const k of wk) for (const [id, x] of Object.entries(S.days[k]?.study || {})) if (id.startsWith('sx') && x.done) wm += num(x.min) || 0;
  h += `<section class="card"><div class="row"><h3 style="margin:0">This week</h3><span class="chip ${wd === wt && wt ? 'ok' : ''} sp">${wd} of ${wt} sessions · ${f0(wm)} min</span></div>${rows.map(({ k, s, st }) => { const [c, l] = st === 'pending' && k < today() ? ['bad', 'Missed'] : ST[st]; return `<div class="sess"><div class="t">${DOW[pd(k).getDay()]}</div><div style="flex:1"><div class="n">${esc(t12(s.time))} · ${s.min} min</div><span class="chip ${c}">${l}</span></div><button class="btn sm${st === 'done' ? '' : ' pri'}" data-a="goto" data-v="${k}">${k === d ? 'Here' : 'Open'}</button></div>`; }).join('') || '<p class="empty">No sessions scheduled. Add some below.</p>'}</section>`;
  const todays = planFor(d).ses.filter(x => x.kind === 'study');
  if (todays.length) for (const s of todays) h += studyCard(d, s);
  else { const nx = (() => { for (let i = 1; i <= 7; i++) { const k = addD(d, i); const s = planFor(k).ses.find(x => x.kind === 'study'); if (s) return { k, s }; } })(); h += `<section class="card"><p class="small" style="margin:0">No session ${d === today() ? 'today' : 'this day'}.${nx ? ` Next: <b>${esc(fmtDate(nx.k))} at ${esc(t12(nx.s.time))}</b>.` : ''} Want to get ahead? Log an extra one below.</p></section>`; }
  const xs = Object.entries(S.days[d]?.study || {}).filter(([k]) => k.startsWith('sx'));
  h += `<section class="card"><h3>Extra study</h3>${xs.map(([id, x]) => `<div class="ex"><div class="grid2"><label class="f">Topic<select data-ch="study" data-s="${id}" data-k="topic"><option value="">Pick one</option>${FE_TOPICS.map(t => `<option${x.topic === t ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label><label class="f">Minutes<input type="number" inputmode="numeric" data-ch="study" data-s="${id}" data-k="min" value="${esc(x.min ?? '')}"></label><label class="f" style="grid-column:1/-1">Notes<input type="text" data-ch="study" data-s="${id}" data-k="notes" value="${esc(x.notes || '')}"></label></div><button class="btn sm ghost" style="margin-top:6px" data-a="sxrm" data-s="${id}">Remove</button></div>`).join('')}<button class="btn" data-a="sxadd">+ Log extra study</button></section>`;
  const topics = {}; for (const x of log) if (x.topic) topics[x.topic] = (topics[x.topic] || 0) + (num(x.min) || 0); const mx = Math.max(60, ...Object.values(topics));
  h += `<section class="card"><h3>Topics covered</h3>${FE_TOPICS.map(t => `<div class="m"><div class="lab"><span>${esc(t)}</span><span>${topics[t] ? f0(topics[t]) + ' min' : 'Not yet'}</span></div><div class="bar"><i class="${topics[t] ? 'ok' : ''}" style="width:${(topics[t] || 0) / mx * 100}%"></i></div></div>`).join('')}<p class="note">All time, from the topic you pick when you finish a session. Gaps show what to hit next.</p></section>`;
  h += `<section class="card"><h3>Recent sessions</h3>${log.length ? log.slice(0, 12).map(x => `<div class="rem"><span class="tm" style="width:72px">${esc(fmtDate(x.date).replace(/^\w+, /, ''))}</span><span><b>${esc(x.topic || 'No topic')}</b> · ${f0(num(x.min))} min${x.notes ? `<br><span class="mute small">${esc(x.notes)}</span>` : ''}</span></div>`).join('') : '<p class="empty">Nothing yet. First one is coming up.</p>'}</section>`;
  h += `<section class="card small"><button class="btn sm" data-a="tab" data-v="set">Change study days and times</button></section>`;
  return h;
}
function cardioCard(d, s) {
  const C = (S.days[d]?.cardio || {})[s.id] || {}; const st = sesStatus(d, s); const [c, l] = ST[st]; const extra = num(C.min) != null ? Math.max(0, num(C.min) - s.min) : 0;
  return `<section class="card" id="s-${s.id}"><div class="row"><h3 style="margin:0">${esc(s.name)} · ${esc(t12(s.time))}</h3><span class="chip ${c} sp">${l}</span></div>
 <p class="small" style="margin:6px 0 10px">${esc(s.desc)} <span class="mute">${esc(s.equip)} · planned ${s.min} min${s.rounds ? ' · ' + s.rounds + ' rounds' : ''}</span></p>
 ${cardioFields(s.id, C, s.rounds)}
 <div class="tiny mute" style="margin-top:8px">${paceTxt(C)}${extra ? ` <span class="chip acc">+${extra} min extra</span>` : ''}</div>
 <div class="row" style="margin-top:10px">${C.done ? `<button class="btn" data-a="cundo" data-s="${s.id}">Mark not done</button>` : `<button class="btn ok" data-a="cplan" data-s="${s.id}" data-m="${s.min}" data-r="${s.rounds}">Done as planned</button><button class="btn pri" data-a="cdone" data-s="${s.id}">Save what I did</button><button class="btn ghost" data-a="cskip" data-s="${s.id}">Skip</button>`}</div></section>`;
}
function cardioFields(id, C, rounds) {
  return `<div class="grid3"><label class="f">Minutes<input type="number" inputmode="decimal" data-ch="cardio" data-s="${id}" data-k="min" value="${esc(C.min ?? '')}"></label>
 ${rounds || C.rounds ? `<label class="f">Rounds<input type="number" inputmode="numeric" data-ch="cardio" data-s="${id}" data-k="rounds" value="${esc(C.rounds ?? '')}"></label>` : `<label class="f">Distance (mi)<input type="number" inputmode="decimal" step="0.01" data-ch="cardio" data-s="${id}" data-k="dist" value="${esc(C.dist ?? '')}"></label>`}
 <label class="f">Effort (1–10)<input type="number" inputmode="numeric" min="1" max="10" data-ch="cardio" data-s="${id}" data-k="rpe" value="${esc(C.rpe ?? '')}"></label></div>`;
}
function paceTxt(C) { const m = num(C.min), di = num(C.dist); if (!m || !di) return ''; const mph = di / (m / 60); const pace = m / di; let mm = Math.floor(pace), ss = Math.round((pace - mm) * 60); if (ss === 60) { mm++; ss = 0; } return `${f1(di)} mi · ${f1(mph)} mph · ${mm}:${pad(ss)}/mi.`; }
function extraCardio(k, C) { return `<div class="ex"><div class="row"><select data-ch="cardio" data-s="${k}" data-k="type" style="flex:1">${CTYPES.map(t => `<option${C.type === t ? ' selected' : ''}>${t}</option>`).join('')}</select><button class="x" data-a="rmx" data-s="${k}" aria-label="Remove">×</button></div><div style="margin-top:8px">${cardioFields(k, C, 0)}</div><div class="tiny mute" style="margin-top:6px">${paceTxt(C)}</div></div>`; }

function inboxCard(d) {
  const items = Object.entries(S.inbox).map(([id, x]) => ({ id, ...x })).sort((a, b) => (b.t || 0) - (a.t || 0));
  let h = `<section class="card" id="inbox"><div class="row"><h3 style="margin:0">Food inbox</h3>${items.length ? `<span class="chip acc sp">${items.length} waiting</span>` : ''}</div>
 <p class="tiny mute" style="margin:6px 0 10px">Snap it or type it now. The free AI logs it for you within about 5 minutes (or hit "Log now"). If it can't tell what something is, it stays here with a note.</p>
 <div class="grid2"><label class="btn" style="grid-column:1/-1;display:flex;align-items:center;justify-content:center;gap:8px">${S.ibImg ? 'Change photo' : 'Take or pick a photo'}<input type="file" id="ibImg" accept="image/*" hidden></label>
 ${S.ibImg ? `<div class="tiny" style="grid-column:1/-1">Photo: ${esc(S.ibImg.name || 'from camera')} <button class="btn sm ghost" data-a="ibclear">Remove</button></div>` : ''}
 <label class="f" style="grid-column:1/-1">Note (optional with a photo)<textarea id="ibNote" rows="2" style="min-height:60px" placeholder="2 slices, extra cheese · half the plate · big Dunks iced coffee, oat milk">${esc(S.ibNote || '')}</textarea></label>
 <label class="f">Meal<select id="ibMeal">${MEALTAGS.map(([k, l]) => `<option value="${k}"${(S.ibMeal || guessMeal()) === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
 <label class="f">Day<input type="date" id="ibDate" value="${esc(d)}"></label></div>
 <div class="row" style="margin-top:8px"><button class="btn pri" data-a="ibadd" ${S.ibBusy ? 'disabled' : ''}>${S.ibBusy ? 'Saving…' : 'Add to inbox'}</button></div>`;
  h += items.map(x => `<div class="ib"><div class="th">${x.photo ? `<img src="data:image/jpeg;base64,${esc(x.photo)}" alt="Food photo">` : 'Note'}</div><div><div class="tx">${esc(x.note || (x.photo ? 'Photo only' : ''))}</div><div class="tiny mute">${esc(fmtDate(x.date || d))} · ${esc(MEALTAGS.find(m => m[0] === x.meal)?.[1] || 'Other')} · ${esc(new Date(x.t || Date.now()).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }))}</div>${x.status === 'error' ? `<div class="err">Couldn't log: ${esc(x.err || 'unclear')}</div>` : '<span class="chip" style="margin-top:4px">Waiting for the AI</span>'}</div><div style="display:grid;gap:6px">${x.status === 'error' ? `<button class="btn sm" data-a="ibretry" data-id="${esc(x.id)}">Retry</button>` : `<button class="btn sm" data-a="ibrun" data-id="${esc(x.id)}">Log now</button>`}<button class="x" data-a="ibdel" data-id="${esc(x.id)}" aria-label="Delete">×</button></div></div>`).join('');
  return h + `</section>`;
}
function guessMeal() { const m = nowMin(); return m < 14 * 60 ? 'lunch' : m < 17 * 60 + 30 ? 'pre' : m < 20 * 60 ? 'dinner' : 'snack'; }

function vFood(d) {
  const T = S.set.tg; const t = totals(d); const D = S.days[d] || {}; const F = D.food || []; const L = lib();
  let h = `<section class="hero"><div class="ey">${esc(fmtDate(d))} · food</div><div class="big${t.kcal > T.kcal ? ' over' : ''}">${f0(t.kcal)}<small>of ${f0(T.kcal)} kcal</small></div>
 <div class="meters">${meter('Protein', t.p, T.p, 'g')}${meter('Carbs', t.c, T.c, 'g', 'cap')}${meter('Fat', t.f, T.f, 'g', 'cap')}${meter('Fiber', t.fib, T.fib, 'g')}</div></section>`;
  h += inboxCard(d);
  if (myMeals().length) h += `<section class="card"><h3>Log a saved meal</h3><div class="grid2">${myMeals().map(m => { const n = F.filter(e => e.meal === m.id && e.tpl === m.id).length; const kc = m.items.reduce((a, [id, amt]) => a + (L[id] ? L[id].kcal * amt / L[id].base : 0), 0); return `<button class="btn" style="height:auto;padding:10px;text-align:left;display:block" data-a="meal" data-v="${m.id}"><b>${esc(m.name)}</b>${n ? ' <span class="chip ok">Logged</span>' : ''}<br><span class="tiny mute">${esc(t12(m.time))} · about ${f0(kc)} kcal</span></button>`; }).join('')}</div>
 <p class="note">One tap logs what you actually ate from that template. Change any amount below. Planned meals never log themselves.</p></section>`;
  h += `<section class="card"><h3>What you ate</h3>`;
  if (!F.length) h += `<p class="empty">Nothing logged ${d === today() ? 'yet. Skipping breakfast is fine.' : 'this day.'}</p>`;
  for (const [mk, ml] of MEALTAGS) {
    const es = F.filter(e => (e.meal || 'other') === mk); if (!es.length) continue; const mt = es.reduce((a, e) => { const v = ev(e); a.k += v.kcal || 0; a.p += v.p || 0; return a; }, { k: 0, p: 0 });
    h += `<div class="mealh"><b>${ml}</b><span class="tiny mute">${f0(mt.k)} kcal · ${f0(mt.p)} g protein</span></div>` + es.map(e => { const v = ev(e); return `<div class="food"><div class="nm">${esc(e.name)}<small>P ${f0(v.p)} · C ${f0(v.c)} · F ${f0(v.f)}${v.fib == null ? ' · fiber unknown' : ''}${/^AI/.test(e.src || '') ? ' · ' + esc(e.src) : ''}</small></div><div class="row" style="gap:4px;flex-wrap:nowrap"><input type="number" inputmode="decimal" step="any" data-ch="famt" data-id="${e.id}" value="${esc(e.amt)}" aria-label="Amount"><span class="tiny mute">${esc(e.unit)}</span></div><div class="kc">${f0(v.kcal)}</div><button class="x" data-a="fdel" data-id="${e.id}" aria-label="Delete">×</button></div>`; }).join('');
  }
  h += `<div class="row" style="margin-top:12px"><button class="btn sm" data-a="copyprev">Copy yesterday</button></div></section>`;
  const opts = Object.values(L).sort((a, b) => a.name.localeCompare(b.name));
  h += `<section class="card"><h3>Add food</h3><div class="grid2"><label class="f" style="grid-column:1/-1">Food<select id="afId">${opts.map(f => `<option value="${esc(f.id)}">${esc(f.name)} (${f.base} ${esc(f.unit)} = ${f0(f.kcal)} kcal)</option>`).join('')}</select></label>
 <label class="f">Amount<input type="number" inputmode="decimal" step="any" id="afAmt" placeholder="e.g. 150"></label><label class="f">Meal<select id="afMeal">${MEALTAGS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label></div>
 <div class="row" style="margin-top:8px"><button class="btn pri" data-a="addfood">Add</button><span class="tiny mute">Amount is in the food's unit (grams, slices, scoops…).</span></div>
 <details style="margin-top:10px"><summary>Quick entry (no database)</summary><div class="grid2"><label class="f" style="grid-column:1/-1">Name<input type="text" id="qN" placeholder="Wedding cake slice"></label>
 <label class="f">Calories<input type="number" inputmode="decimal" id="qK"></label><label class="f">Protein g<input type="number" inputmode="decimal" id="qP"></label><label class="f">Carbs g<input type="number" inputmode="decimal" id="qC"></label><label class="f">Fat g<input type="number" inputmode="decimal" id="qF"></label></div>
 <div class="row" style="margin-top:8px"><button class="btn" data-a="quick">Add quick entry</button><label class="row small"><input type="checkbox" id="qSave" style="width:20px;height:20px;min-height:0"> Also save to My foods</label></div></details></section>`;
  const mine = Object.values(S.foods);
  h += `<section class="card"><details><summary>My foods (${mine.length})</summary><p class="note">Saved foods show up in Add food, and the AI uses their numbers first. Built-in items are estimates until you swap in your labels.</p>${mine.length ? `<table><tbody>${mine.map(f => `<tr><td>${esc(f.name)}<div class="tiny mute">${f.base} ${esc(f.unit)}</div></td><td class="n">${f0(f.kcal)} kcal<div class="tiny mute">${f0(f.p)}P ${f0(f.c)}C ${f0(f.f)}F</div></td><td class="n"><button class="x" data-a="libdel" data-id="${esc(f.id)}" aria-label="Delete">×</button></td></tr>`).join('')}</tbody></table>` : '<p class="empty">None yet.</p>'}</details></section>`;
  return h;
}

function rangeDays(n, end = S.cur) { const out = []; for (let i = n - 1; i >= 0; i--) out.push(addD(end, -i)); return out; }
function stats(ds) {
  const r = { kcal: [], p: [], water: [], sleep: [], steps: [], cmin: 0, cx: 0, lifts: 0, liftsPlan: 0, sets: 0, cardioDone: 0, cardioPlan: 0, smin: 0, sDone: 0, sPlan: 0 };
  for (const d of ds) {
    if (S.set.joined && d < S.set.joined) continue; // days before someone joined don't count against them
    const D = S.days[d] || {}; if ((D.food || []).length) { const t = totals(d); r.kcal.push(t.kcal); r.p.push(t.p); } const w = water(d); if (w) r.water.push(w); const sh = sleepHrs(D.sleep); if (sh) r.sleep.push(sh); if (num(D.steps) != null) r.steps.push(num(D.steps));
    const Pl = planFor(d); if (!Pl.wi.pre) for (const s of Pl.ses) { const st = sesStatus(d, s); const cnt = d < today() || st === 'done' || st === 'skipped'; if (s.kind === 'study') { if (cnt) { r.sPlan++; if (st === 'done') r.sDone++; } const X = (D.study || {})[s.id]; if (X && X.done) r.smin += num(X.min) || s.min; } else if (s.kind === 'lift') { if (cnt) { r.liftsPlan++; if (st === 'done') r.lifts++; } } else { if (cnt) { r.cardioPlan++; if (st === 'done') r.cardioDone++; } const C = (D.cardio || {})[s.id]; if (C && C.done && num(C.min)) { r.cmin += num(C.min); r.cx += Math.max(0, num(C.min) - s.min); } } }
    for (const k in (D.cardio || {})) if (k.startsWith('x')) { const m = num(D.cardio[k].min); if (m) { r.cmin += m; r.cx += m; } }
    for (const sid in (D.lift || {})) for (const e of D.lift[sid].ex) r.sets += e.sets.filter(x => x.done).length;
    for (const k in (D.study || {})) if (k.startsWith('sx') && D.study[k].done) r.smin += num(D.study[k].min) || 0;
  }
  const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null; return { ...r, akcal: avg(r.kcal), ap: avg(r.p), aw: avg(r.water), as: avg(r.sleep) };
}
function streak() { let n = 0, d = today(); if (!(S.days[d]?.food || []).length) d = addD(d, -1); while ((S.days[d]?.food || []).length) { n++; d = addD(d, -1); } return n; }
function vProg() {
  const ds = rangeDays(S.range); const st = stats(ds); const T = S.set.tg;
  let h = `<h2>Progress</h2><div class="row"><div class="seg">${[7, 30, 90].map(n => `<button class="${S.range === n ? 'on' : ''}" data-a="range" data-v="${n}">${n} days</button>`).join('')}</div><span class="tiny mute sp">ending ${esc(fmtDate(S.cur))}</span></div>`;
  if (tracks('weight')) h += `<section class="card"><div class="row"><h3 style="margin:0">Weight</h3><span class="tiny mute sp">dots = weigh-ins · line = 7-day average</span></div><div class="fig"><svg id="wsvg" role="img" aria-label="Weight trend"></svg></div><div class="tiny mute" id="wnote"></div></section>`;
  h += `<div class="tiles">${[
    ['food', `<div class="tile"><div class="v">${f0(st.akcal)}</div><div class="l">Avg kcal · ${st.kcal.length} logged day${st.kcal.length === 1 ? '' : 's'} · goal ${f0(T.kcal)}</div></div>`],
    ['food', `<div class="tile"><div class="v">${f0(st.ap)}<span class="tiny"> g</span></div><div class="l">Avg protein · goal ${T.p} g</div></div>`],
    ['lift', `<div class="tile"><div class="v">${st.lifts}/${st.liftsPlan}</div><div class="l">Lifts done (rest days don't count against you)</div></div>`],
    ['lift', `<div class="tile"><div class="v">${st.sets}</div><div class="l">Working sets done</div></div>`],
    ['cardio', `<div class="tile"><div class="v">${f0(st.cmin)}<span class="tiny"> min</span></div><div class="l">Cardio · ${f0(st.cx)} min extra · ${st.cardioDone}/${st.cardioPlan} sessions</div></div>`],
    ['water', `<div class="tile"><div class="v">${f1(st.aw)}<span class="tiny"> oz</span></div><div class="l">Avg water · goal ${T.water}</div></div>`],
    ['sleep', `<div class="tile"><div class="v">${f1(st.as)}<span class="tiny"> h</span></div><div class="l">Avg sleep · ${st.sleep.length} night${st.sleep.length === 1 ? '' : 's'} logged</div></div>`],
    ['food', `<div class="tile"><div class="v">${streak()}</div><div class="l">Day food-logging streak</div></div>`],
    ['study', `<div class="tile"><div class="v">${f0(st.smin)}<span class="tiny"> min</span></div><div class="l">FE study · ${st.sDone}/${st.sPlan} sessions</div></div>`]
  ].filter(([k]) => k === 'study' ? hasStudy() : tracks(k)).map(x => x[1]).join('')}</div>`;

  const best = {}; for (const d of Object.keys(S.days).sort()) { const L = S.days[d].lift || {}; for (const sid in L) for (const e of L[sid].ex) for (const x of e.sets) { if (!x.done) continue; const r = e1rm(x.w, x.r); const w = num(x.w); const b = best[e.n] || (best[e.n] = { e: 0, w: 0 }); if (r && r > b.e) b.e = r; if (w && w > b.w) b.w = w; } }
  const names = Object.keys(best).filter(n => best[n].w).sort((a, b) => best[b].e - best[a].e);
  if (tracks('lift')) h += `<section class="card"><h3>Strength records</h3>${names.length ? `<table><thead><tr><th>Lift</th><th class="n">Heaviest</th><th class="n">Est. 1RM</th></tr></thead><tbody>${names.slice(0, 12).map(n => `<tr><td>${esc(n)}</td><td class="n">${f1(best[n].w)} lb</td><td class="n">${best[n].e ? f0(best[n].e) : '—'}</td></tr>`).join('')}</tbody></table><p class="note">Estimated 1-rep max uses Epley on sets of 12 reps or fewer. It's an estimate; machines aren't comparable to free weights.</p>` : '<p class="empty">Log some sets and your records show up here.</p>'}</section>`;
  const rv = Object.keys(S.days).filter(d => S.days[d].review).sort().pop();
  h += `<section class="card"><h3>Sunday review</h3><p class="small mute" style="margin-top:0">The AI reads the last 7 days and follows your plan's rules: one change at a time, only after two steady weeks, and nothing changes unless you approve it.</p><button class="btn pri" data-a="review" ${S.busy ? 'disabled' : ''}>${S.busy ? 'Writing…' : 'Write my review'}</button><div class="ai-out" id="revOut">${rv ? '<span class="tiny mute">' + esc(fmtDate(rv)) + '</span>\n' + esc(S.days[rv].review.text) : ''}</div></section>`;
  return h;
}
let ro;
function drawCharts() {
  const s = $('#wsvg'); if (!s) return;
  const draw = () => {
    const W = s.clientWidth, H = s.clientHeight; if (!W) return; const ds = rangeDays(Math.max(S.range, 14)); const pts = ds.map((d, i) => ({ i, d, w: num(S.days[d]?.weight) })).filter(p => p.w != null);
    if (!pts.length) { s.innerHTML = `<text x="${W / 2}" y="${H / 2}" text-anchor="middle" fill="currentColor" opacity=".55" font-size="15">Log a morning weight to start the trend</text>`; $('#wnote').textContent = ''; return; }
    const avg = ds.map((d, i) => { const win = pts.filter(p => p.i <= i && p.i > i - 7); return win.length ? { i, w: win.reduce((a, p) => a + p.w, 0) / win.length, n: win.length } : null; }).filter(Boolean);
    const all = pts.map(p => p.w); const lo = Math.min(...all) - 1, hi = Math.max(...all) + 1; const pl = 44, pr = 10, pt = 12, pb = 26; const X = i => pl + (W - pl - pr) * (ds.length < 2 ? 0.5 : i / (ds.length - 1)); const Y = w => pt + (H - pt - pb) * (1 - (w - lo) / (hi - lo));
    let g = [lo, (lo + hi) / 2, hi].map(v => `<line x1="${pl}" x2="${W - pr}" y1="${Y(v)}" y2="${Y(v)}" stroke="currentColor" opacity=".12"/><text x="${pl - 6}" y="${Y(v) + 4}" text-anchor="end" font-size="12" fill="currentColor" opacity=".6">${f1(v)}</text>`).join('');
    g += `<text x="${pl}" y="${H - 6}" font-size="12" fill="currentColor" opacity=".6">${esc(fmtDate(ds[0]))}</text><text x="${W - pr}" y="${H - 6}" text-anchor="end" font-size="12" fill="currentColor" opacity=".6">${esc(fmtDate(ds[ds.length - 1]))}</text>`;
    g += pts.map(p => `<circle cx="${X(p.i)}" cy="${Y(p.w)}" r="3.5" fill="currentColor" opacity=".45"/>`).join('');
    if (avg.length > 1) g += `<path d="${avg.map((a, k) => (k ? 'L' : 'M') + X(a.i).toFixed(1) + ' ' + Y(a.w).toFixed(1)).join('')}" fill="none" stroke="var(--acc)" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>`;
    s.innerHTML = g; const la = avg[avg.length - 1], pa = avg.find(a => a.i >= la.i - 7); $('#wnote').textContent = `7-day average ${f1(la.w)} lb from ${la.n} weigh-in${la.n === 1 ? '' : 's'}` + (pa && pa !== la ? ` · ${la.w - pa.w >= 0 ? '+' : ''}${f1(la.w - pa.w)} lb vs a week earlier` : '');
  };
  if (ro) ro.disconnect(); ro = new ResizeObserver(draw); ro.observe(s); draw();
}

function vSet() {
  const s = S.set; const T = s.tg; const tf = (k, l, step) => `<label class="f">${l}<input type="number" inputmode="decimal" step="${step || 1}" data-ch="tg" data-k="${k}" value="${esc(T[k])}"></label>`;
  const code = normCode(API.tok);
  return `<h2>Settings</h2><section class="card">${pushCard(false)}</section>
 ${s.prog ? `<section class="card"><div class="row"><h3 style="margin:0">My plan</h3><button class="btn sm sp" data-a="redo">Redo setup</button></div><p class="note" style="margin-top:6px">Redo setup asks the questions again (your answers are filled in) and rebuilds your program and targets. Your logs stay.</p><details><summary>See the full plan</summary>${SUP.planView(s, false)}</details></section>` : ''}
 ${tracks('lift') ? `<section class="card"><h3>Program</h3><div class="grid2"><label class="f">Week 1 starts (a Monday)<input type="date" data-ch="sv" data-k="start" value="${esc(s.start)}"></label>${s.prog ? '' : `<label class="f">Saturday lift time<input type="time" data-ch="sv" data-k="satTime" value="${esc(s.satTime)}"></label>`}<label class="f">Weight jump when earned (lb)<input type="number" step="0.5" data-ch="sv" data-k="inc" value="${esc(s.inc)}"></label></div><p class="note">Every 5th week is a deload: about a third fewer sets so you recover. Edits here never rewrite workouts you've already logged.</p></section>` : ''}
 ${tracks('lift') ? '' : '<!--'}<section class="card"><h3>Rest between sets</h3><div class="grid2">${[['c', 'Big lifts', 60, 300], ['o', 'Other lifts', 30, 180], ['s', 'Timed holds', 15, 120]].map(([k, l, lo, hi]) => `<label class="f">${l}<select data-ch="rest" data-k="${k}">${Array.from({ length: (hi - lo) / 15 + 1 }, (_, n) => lo + n * 15).map(v => `<option value="${v}"${+s.rest[k] === v ? ' selected' : ''}>${mmss(v)}</option>`).join('')}</select></label>`).join('')}</div><p class="note">Big lifts are the main compound moves (presses, squats, rows, pulldowns). Timed holds are planks and the like. The timer starts when you tick a set; use −15 / +15 to tweak a single rest.</p></section>${tracks('lift') ? '' : '-->'}
${Object.keys(s.scheme || {}).length ? ` <section class="card"><h3>Custom sets &amp; reps</h3>${Object.entries(s.scheme).map(([a, b]) => `<div class="row" style="padding:8px 0;border-top:1px solid var(--line)"><span style="flex:1">${esc(a)}: <b>${b.s} × ${b.lo != null ? b.lo + (b.hi !== b.lo ? '–' + b.hi : '') : '—'}</b></span><button class="btn sm ghost" data-a="schemerm" data-v="${esc(a)}">Undo</button></div>`).join('')}<p class="note">Used in future workouts. Days you've already started keep what they had.</p></section>` : ''}
${Object.keys(s.swap || {}).length ? ` <section class="card"><h3>Exercise swaps</h3>${Object.entries(s.swap).map(([a, b]) => `<div class="row" style="padding:8px 0;border-top:1px solid var(--line)"><span style="flex:1">${esc(a)} → <b>${esc(b)}</b></span><button class="btn sm ghost" data-a="swaprm" data-v="${esc(a)}">Undo</button></div>`).join('')}<p class="note">Used in future workouts. Days you've already started keep what they had.</p></section>` : ''}
 <section class="card"><h3>Daily targets</h3><div class="grid2">${tf('kcal', 'Calories')}${tf('p', 'Protein (g)')}${tf('c', 'Carbs (g)')}${tf('f', 'Fat (g)')}${tf('fib', 'Fiber (g)')}${tf('water', 'Water (oz)')}${tf('steps', 'Steps')}${tf('sleep', 'Sleep (h)', 0.5)}</div><p class="note">Macros as set: ${f0(T.p * 4 + T.c * 4 + T.f * 9)} kcal (P×4 + C×4 + F×9). Calories burned in workouts are not added back.</p></section>
 <section class="card"><h3>Reminders</h3>${[['wake', 'Wake up'], ['weigh', 'Morning weigh-in', 'weight'], ['water', 'Water', 'water'], ['eat', 'Eat something', 'food'], ['protein', 'Protein check (7:30 pm)', 'food'], ['roast', 'Roast 30 min before every session'], ['supps', 'Supplements'], ['bed', 'Bedtime', 'sleep'], ['review', 'Sunday review'], ['study', 'FE study (30 min before + at start)', 'study']].filter(([, , t]) => !t || (t === 'study' ? hasStudy() : tracks(t))).map(([k, l]) => `<label class="row" style="padding:8px 0;border-top:1px solid var(--line)"><input type="checkbox" data-ch="rem" data-k="${k}" ${s.rem[k] ? 'checked' : ''} style="width:22px;height:22px;min-height:0"> <span style="flex:1">${l}</span>${k === 'roast' ? `<button class="btn sm" data-a="testroast" type="button">Preview</button>` : ''}</label>`).join('')}
 <div class="grid2" style="margin-top:10px"><label class="f">Water checks every<select data-ch="svn" data-k="waterEvery">${[30, 45, 60, 90, 120].map(m => `<option value="${m}"${+s.waterEvery === m ? ' selected' : ''}>${m} min</option>`).join('')}</select></label><label class="row small" style="align-self:end;min-height:44px"><input type="checkbox" data-ch="sv2" data-k="waterNag" ${s.waterNag ? 'checked' : ''} style="width:22px;height:22px;min-height:0"> Nudge me even when I'm on pace</label></div>
 <label class="f" style="margin-top:10px">Roast level<select data-ch="sv" data-k="roast"><option value="mean"${s.roast === 'mean' ? ' selected' : ''}>Mean</option><option value="brutal"${s.roast === 'brutal' ? ' selected' : ''}>Brutal</option></select></label>
 <button class="btn sm" style="margin-top:10px" data-a="freshroast" ${S.busy ? 'disabled' : ''}>Get a fresh one from the AI</button>${s.prog ? `<div class="grid2" style="margin-top:10px"><label class="f">Wake up (weekdays)<input type="time" data-ch="sv" data-k="wake" value="${esc(s.wake || '06:30')}"></label><label class="f">Wake up (weekends)<input type="time" data-ch="sv" data-k="wakeE" value="${esc(s.wakeE || s.wake || '08:00')}"></label></div>` : ''}<p class="note">Wake-up and bedtime follow your schedule: up 45 min before morning sessions, lights out 8 hours before tomorrow's wake-up. Reminders go out every 5 minutes.</p></section>
 ${hasStudy() || !s.prog ? '' : '<!--'}<section class="card"><h3>FE study schedule</h3>${(s.study || []).map((st, i) => `<div class="row" style="padding:8px 0;border-top:1px solid var(--line)"><select data-ch="stdy" data-i="${i}" data-k="d" style="width:92px">${DOW.map((n, k) => `<option value="${k}"${+st.d === k ? ' selected' : ''}>${n}</option>`).join('')}</select><input type="time" data-ch="stdy" data-i="${i}" data-k="time" value="${esc(st.time)}" style="width:120px"><input type="number" inputmode="numeric" data-ch="stdy" data-i="${i}" data-k="min" value="${esc(st.min)}" style="width:70px" aria-label="Minutes"><span class="tiny mute">min</span><button class="x sp" data-a="strm" data-i="${i}" aria-label="Remove">×</button></div>`).join('')}<button class="btn sm" data-a="stadd" style="margin-top:8px">+ Add a session</button><p class="note">Sessions show up on Today and in the progress wheel, with a heads-up 30 minutes before and a ping at start time.</p></section>${hasStudy() || !s.prog ? '' : '-->'}
 <section class="card"><h3>Supplements</h3>${s.supps.map((p, i) => `<div class="row" style="padding:8px 0;border-top:1px solid var(--line)"><input type="checkbox" data-ch="supp" data-i="${i}" data-k="on" ${p.on ? 'checked' : ''} style="width:22px;height:22px;min-height:0" aria-label="On"><input type="text" data-ch="supp" data-i="${i}" data-k="name" value="${esc(p.name)}" style="flex:1"><input type="time" data-ch="supp" data-i="${i}" data-k="time" value="${esc(p.time)}" style="width:120px"><button class="x" data-a="supprm" data-i="${i}" aria-label="Remove">×</button></div>`).join('') || '<p class="empty">None yet.</p>'}<button class="btn sm" style="margin-top:8px" data-a="suppadd">+ Add a supplement</button><p class="note">Ticked ones show on Today with a reminder at their time. Use the actual dose from your labels.</p></section>
 <section class="card"><h3>Free AI</h3><label class="row" style="padding:6px 0"><input type="checkbox" data-ch="sv2" data-k="autoInbox" ${s.autoInbox ? 'checked' : ''} style="width:22px;height:22px;min-height:0"> <span>Log the food inbox automatically</span></label>
 ${S.me && S.me.owner ? `<label class="f">Gemini model<input type="text" data-ch="sv" data-k="model" value="${esc(s.model)}" autocapitalize="off" spellcheck="false"></label>` : ''}<p class="note">Uses Google's free Gemini AI, shared by everyone on this app, so if it says it's busy, give it a minute. Google can use free-tier requests to improve its products.</p></section>
 ${S.me && S.me.owner ? `<section class="card"><h3>Invite friends</h3><p class="small" style="margin-top:0">New people need this code once to sign up. Change it any time; people already in keep their access. Leave it empty to close sign-ups.</p><div class="row"><input type="text" id="invTxt" value="${esc(S.invite ?? S.me.invite ?? '')}" autocapitalize="characters" spellcheck="false" style="flex:1" aria-label="Invite code"><button class="btn" data-a="invsave">Save</button></div><button class="btn sm" style="margin-top:8px" data-a="invcopy">Copy an invite message</button></section>` : ''}
 ${code ? `<section class="card"><h3>Safe code</h3><p class="small mute" style="margin-top:0">Brings your plan back on a new phone. Keep it private.</p><div class="row"><span style="font:800 26px 'Barlow Condensed';letter-spacing:.02em;flex:1">${S.codeShown ? esc(code) : 'GRIND-••••-••••'}</span><button class="btn sm" data-a="codeshow">${S.codeShown ? 'Hide' : 'Show'}</button><button class="btn sm" data-a="copycode">${S.copied ? 'Copied ✓' : 'Copy'}</button></div></section>` : ''}
 <section class="card"><h3>Your data</h3><p class="small" style="margin-top:0">Saved on the Grind server under your safe code. Only someone with your code can open it.</p>
 <div class="row"><button class="btn" data-a="export">Copy backup</button><button class="btn ghost" data-a="logout">${S.confirmOut ? 'Tap again to sign out' : 'Sign out of this phone'}</button></div>${S.confirmOut ? `<p class="small" style="color:var(--warn);margin:8px 0 0">Make sure you have your safe code first. Signing out clears this phone; the code brings it all back.</p>` : ''}
 <details style="margin-top:8px"><summary>Restore or bring over the Claude version</summary><p class="note">In the Claude version, go to Settings → Copy backup, then paste it here.</p><textarea id="impTxt" placeholder="Paste a backup here"></textarea><button class="btn" style="margin-top:8px" data-a="import">Check backup</button><div id="impOut" class="tiny"></div></details></section>`;
}

/* ---------- actions ---------- */
function liftMut(d, sid) { const L = liftSes(d, sid, true); if (!L.start) L.start = Date.now(); if (L.st === 'planned') L.st = 'active'; return L; }
const A = {
  async login() { const pw = $('#lgPw').value; const url = (($('#lgApi') && $('#lgApi').value) || API.url || CFG.api || '').trim().replace(/\/$/, ''); if (!pw || !url) { S.loginMsg = 'Enter the app password.'; forceRender(); return; } API.url = url; API.tok = pw; try { await claimOwner(); await loadAll(); LS.set('api', url); S.loginMsg = ''; forceRender(); flush(); } catch (e) { API.tok = ''; S.loginMsg = e.code === 'auth' ? 'Wrong password.' : e.code === 'offline' ? "Can't reach the server. Check the address." : 'Server error. Check the GitHub Actions log.'; forceRender(); } },
  async signup() {
    const inv = ($('#wInv').value || '').trim(); S.wel = { ...(S.wel || {}), inv, err1: '', err2: '' }; if (!inv) { S.wel.err1 = 'Enter the invite code you were sent.'; forceRender(); return; }
    API.url = API.url || CFG.api || ''; S.wel.busy = 1; forceRender();
    try { const r = await fetch(API.url + '/api/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ invite: inv }) }); const j = await r.json().catch(() => ({}));
      if (!r.ok) { S.wel.err1 = j.error || 'Something went wrong. Try again.'; S.wel.busy = 0; forceRender(); return; }
      API.tok = j.code; LS.set('tok', j.code); LS.set('api', API.url); S.me = { owner: false }; LS.set('me', S.me); S.showCodeAfter = j.code; LS.set('showCode', ''); LS.set('sudraft', null); S.wel = null; S.loginMsg = '';
      S.set = P.fillSettings({}); startSetup(false); forceRender(); scrollTo(0, 0);
    } catch (e) { S.wel.err1 = "Can't reach the Grind server. Check your connection."; S.wel.busy = 0; forceRender(); }
  },
  async restore() {
    const raw = $('#wCode').value; const c = normCode(raw); S.wel = { ...(S.wel || {}), code: raw, err1: '', err2: '' }; if (!c) { S.wel.err2 = 'Codes look like GRIND-7K4P-2XQM.'; forceRender(); return; }
    API.url = API.url || CFG.api || ''; API.tok = c; S.wel.busy = 2; forceRender();
    try { await loadAll(); await loadMe(); LS.set('tok', c); LS.set('api', API.url); S.wel = null; S.loginMsg = ''; S.tab = 'today'; forceRender(); flush(); }
    catch (e) { API.tok = ''; S.wel.busy = 0; S.wel.err2 = e.code === 'auth' ? 'No plan found for that code. Check it and try again.' : e.status === 429 ? 'Too many tries. Wait an hour, then try again.' : "Can't reach the Grind server. Check your connection."; forceRender(); }
  },
  copycode() { const c = S.showCode || normCode(API.tok); const done = () => { S.copied = true; forceRender(); setTimeout(() => { S.copied = false; forceRender(); }, 1800); }; try { navigator.clipboard.writeText(c).then(done, () => { S.codeShown = true; forceRender(); }); } catch (e) { S.codeShown = true; forceRender(); } },
  codeok() { S.showCode = ''; LS.set('showCode', ''); S.tab = 'today'; forceRender(); scrollTo(0, 0); },
  codeshow() { S.codeShown = !S.codeShown; forceRender(); },
  async invsave() { const v = ($('#invTxt').value || '').trim(); try { const r = await api('/api/invite', { method: 'PUT', body: JSON.stringify({ invite: v }) }); S.invite = r.invite; S.me.invite = r.invite; LS.set('me', S.me); toast(r.invite ? 'Invite code saved.' : 'Sign-ups closed.', r.invite ? 'New people need ' + r.invite + ' to sign up.' : 'Nobody new can sign up until you set a code.', ''); forceRender(); } catch (e) { toast('Not saved.', e.msg || errMsg(e), ''); } },
  invcopy() { const inv = S.invite ?? (S.me && S.me.invite); if (!inv) { toast('No invite code yet.', 'Set one first, then copy the message.', ''); return; } const link = location.origin + location.pathname; const t = `Try Grind, my workout and nutrition app: ${link}\nTap "Start my plan" and use invite code ${inv}. On iPhone, add it to your Home Screen first (Share → Add to Home Screen) so notifications work.`; navigator.clipboard.writeText(t).then(() => toast('Copied.', 'Paste it in a text to your friends.', ''), () => toast('Copy blocked.', t, '')); },
  logout() { if (!S.confirmOut) { S.confirmOut = true; forceRender(); setTimeout(() => { S.confirmOut = false; forceRender(); }, 6000); return; } logout(''); },
  redo() { startSetup(true); forceRender(); scrollTo(0, 0); },
  habit(el) { const d = day(S.cur); d.habits = d.habits || {}; d.habits[el.dataset.v] = !d.habits[el.dataset.v]; saveDay(S.cur); forceRender(); },
  suppadd() { S.set.supps.push({ id: 'p' + uid(), name: '', time: '20:00', on: true }); saveSet(); forceRender(); },
  supprm(el) { S.set.supps.splice(+el.dataset.i, 1); saveSet(); forceRender(); },
  // setup wizard
  ...Object.fromEntries(Object.keys(SUP.SU).map(k => [k, el => { SUP.SU[k](S.su, el); S.su.err = ''; saveDraft(); forceRender(); if (k === 'sujump') scrollTo(0, 0); }])),
  sunext() { const st = SUP.stepsFor(S.su.draft)[S.su.step]; S.su.err = SUP.check(st, S.su.draft); if (!S.su.err) S.su.step++; saveDraft(); forceRender(); if (!S.su.err) scrollTo(0, 0); },
  suprev() { S.su.step = Math.max(0, S.su.step - 1); S.su.err = ''; saveDraft(); forceRender(); scrollTo(0, 0); },
  sucancel() { S.su = null; forceRender(); },
  sufinish() {
    const first = !S.set.setupDone; const patch = SUP.buildSettings(S.su.draft, today(), Intl.DateTimeFormat().resolvedOptions().timeZone); patch.joined = S.set.joined || today();
    // First time: start from clean defaults (none of the owner's study schedule or supplements). Redo: keep reminders, rest times, swaps, supplements.
    S.set = P.fillSettings(first ? { ...patch, study: [], supps: [], feDate: '', meals: [] } : { ...S.set, ...patch });
    saveSet(); S.su = null; LS.set('sudraft', null);
    if (first) { S.showCode = S.showCodeAfter || normCode(API.tok); LS.set('showCode', S.showCode); } else toast('Plan updated.', 'Your program and targets are rebuilt. Your logs are untouched.', '');
    S.tab = 'today'; forceRender(); scrollTo(0, 0);
  },
  tab(el) { S.tab = el.dataset.v; LS.set('tab', S.tab); forceRender(); scrollTo(0, 0); },
  day(el) { S.cur = addD(S.cur, +el.dataset.v); forceRender(); },
  goto(el) { S.cur = el.dataset.v; forceRender(); },
  open(el) { S.tab = /^st/.test(el.dataset.v) ? 'study' : 'train'; forceRender(); const t = $('#s-' + el.dataset.v); if (t) t.scrollIntoView({ block: 'start' }); },
  push() { enablePush(); }, testpush() { testPush(); },
 sdone(el) { const d = day(S.cur); d.study = d.study || {}; const X = d.study[el.dataset.s] || (d.study[el.dataset.s] = {}); if (num(X.min) == null) X.min = +el.dataset.m; X.done = true; X.st = 'done'; saveDay(S.cur); forceRender(); toast('Logged.', 'One step closer to passing the FE.', ''); },
  sundo(el) { const X = day(S.cur).study[el.dataset.s]; X.done = false; X.st = ''; saveDay(S.cur); forceRender(); },
  sskip(el) { const d = day(S.cur); d.study = d.study || {}; d.study[el.dataset.s] = { ...(d.study[el.dataset.s] || {}), st: 'skipped', done: false }; saveDay(S.cur); forceRender(); },
  sxadd() { const d = day(S.cur); d.study = d.study || {}; d.study['sx' + uid()] = { done: true, st: 'done', min: 30, topic: '' }; saveDay(S.cur); forceRender(); },
  sxrm(el) { delete day(S.cur).study[el.dataset.s]; saveDay(S.cur); forceRender(); },
  stadd() { (S.set.study = S.set.study || []).push({ d: 2, time: '19:30', min: 45 }); saveSet(); forceRender(); },
  strm(el) { S.set.study.splice(+el.dataset.i, 1); saveSet(); forceRender(); },
  tadd(el) { if (!tEnd) return; tEnd += (+el.dataset.v) * 1000; LS.set('timer', tEnd); runTimer(); syncTimer(); },
  tstop() { tEnd = 0; LS.set('timer', 0); runTimer(); syncTimer(); },
  water(el) { const d = day(S.cur); (d.water = d.water || []).push({ id: uid(), t: Date.now(), oz: +el.dataset.v }); saveDay(S.cur); forceRender(); },
  wundo() { const d = day(S.cur); if (d.water && d.water.length) { const w = d.water.pop(); markDel(S.cur, w.id); saveDay(S.cur); forceRender(); } },
  supp(el) { const d = day(S.cur); d.supps = d.supps || {}; const v = el.dataset.s; d.supps[el.dataset.v] = d.supps[el.dataset.v] === v ? null : v; saveDay(S.cur); forceRender(); },
  check(el) { const d = day(S.cur); d.check = d.check || {}; const k = el.dataset.k, v = +el.dataset.v; d.check[k] = d.check[k] === v ? null : v; saveDay(S.cur); forceRender(); },
  setdone(el) { const { s, i, j } = el.dataset; const L = liftMut(S.cur, s); const e = L.ex[i], x = e.sets[j]; if (!x.done && num(x.r) == null) { toast('Reps first.', 'Enter what you actually did, then tick it.', ''); return; } x.done = !x.done; saveDay(S.cur); if (x.done && S.cur === today()) startTimer(restFor(e), e.n); forceRender(); },
  warm(el) { const { s, k } = el.dataset; const L = liftMut(S.cur, s); const W = L.warm || (L.warm = {}); if (W[k]) delete W[k]; else W[k] = 1; saveDay(S.cur); forceRender(); },
  warmall(el) { const { s } = el.dataset; const L = liftMut(S.cur, s); const ses = planFor(S.cur).ses.find(x => x.id === s) || {}; L.warm = {}; P.stretchFor(ses.name).forEach((_, k) => { L.warm[k] = 1; }); saveDay(S.cur); forceRender(); },
  // Drop set: same set, lighter weight, straight to failure. Starts ~20% lighter than the weight before it.
  dropadd(el) { const { s, i, j } = el.dataset; const x = liftMut(S.cur, s).ex[i].sets[j]; const ds = x.drops || (x.drops = []); const prev = num((ds[ds.length - 1] || x).w); ds.push({ w: prev ? Math.max(5, Math.round(prev * 0.8 / 5) * 5) : '', r: '' }); saveDay(S.cur); forceRender(); },
  droprm(el) { const { s, i, j, d } = el.dataset; const x = liftMut(S.cur, s).ex[i].sets[j]; (x.drops || []).splice(+d, 1); if (x.drops && !x.drops.length) delete x.drops; saveDay(S.cur); forceRender(); },
  repopen(el) { const { s, i } = el.dataset; const e = liftSes(S.cur, s, false).ex[i]; S.rep = { s, i: +i, name: e.n, orig: e.orig || e.n, txt: '', sug: [], busy: false, err: '', perm: false }; renderSheet(); },
  repclose() { S.rep = null; S.ed = null; S.ax = null; renderSheet(); },
  axopen(el) { S.ax = { s: el.dataset.s, txt: '', sug: [], busy: false, err: '' }; renderSheet(); A.axai(); },
  axgo(el) { const X = S.ax; if (X) doAddEx(X.sug[+el.dataset.k]); },
  async axai() {
    const X = S.ax; if (!X || X.busy) return; X.busy = true; X.err = ''; renderSheet();
    const Pl = planFor(S.cur), ses = Pl.ses.find(x => x.id === X.s) || {}, L = liftSes(S.cur, X.s, false);
    const cur = L.ex.map(e => `${e.n} (${e.sets.length} sets${e.x ? ', extra' : ''})`).join(', ');
    const mins = L.start ? Math.round((Date.now() - L.start) / 60000) : 0; const wk = weekLifts(S.cur);
    const prompt = `You're a strength coach. ${aboutMe()} is training ${gymTxt()}. Today is ${ses.name || 'a lift'} day${Pl.wi.deload ? ' (a DELOAD week: keep it light, 2 sets max)' : ''}.
Today's session: ${cur || 'nothing yet'}.${mins ? ` They've been at it ${mins} minutes (the whole session should fit in about 90).` : ''}
${wk ? `Already trained this week: ${wk}.` : ''}
${X.txt.trim() ? `They asked for: "${X.txt.trim().slice(0, 120)}". Prioritize that.` : 'Suggest an extra exercise that fits this day and covers a muscle or angle the session is light on, without wrecking recovery for the rest of the week.'}
Give 3 different options. Don't repeat anything already in the session or a close variation of it (same muscle, same movement).${X.sug.length ? ' Also avoid: ' + X.sug.map(x => x.n).join(', ') + '.' : ''} Keep each one realistic as an add-on: 2–4 sets.
Reply with ONLY JSON: [{"n": "exercise name, under 5 words", "sets": 3, "lo": 10, "hi": 12, "sec": false, "why": "under 10 words on why it fits today"}]. Use "sec": true with lo/hi in seconds only for timed holds like planks.`;
    try {
      const r = await ai(prompt, { json: true }); const have = new Set(L.ex.map(e => e.n.toLowerCase()));
      const int = (v, d, a, b) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.min(b, Math.max(a, n)) : d; };
      const list = (Array.isArray(r) ? r : r && (r.suggestions || r.exercises) || []).filter(x => x && x.n && !have.has(String(x.n).toLowerCase())).slice(0, 3).map(x => { const sec = x.sec === true; let lo = int(x.lo, sec ? 30 : 10, 1, sec ? 300 : 50), hi = int(x.hi, lo, 1, sec ? 300 : 50); if (lo > hi) [lo, hi] = [hi, lo]; return { n: String(x.n).slice(0, 60), sets: int(x.sets, 3, 1, Pl.wi.deload ? 2 : 5), lo, hi, sec, why: String(x.why || '').slice(0, 90) }; });
      if (!list.length) throw { code: 'invalid_json' }; if (S.ax === X) X.sug = list;
    } catch (err) { if (S.ax === X) X.err = errMsg(err); }
    X.busy = false; if (S.ax === X) renderSheet();
  },
  edopen(el) { const { s, i } = el.dataset; const e = liftSes(S.cur, s, false).ex[i]; const mine = e.sets.filter(x => e.x ? true : !x.x); S.ed = { s, i: +i, name: e.n, key: e.x ? null : (e.orig || e.n), sec: !!e.sec, sets: mine.length, min: mine.filter(x => x.done).length, lo: e.lo, hi: e.hi, perm: false }; renderSheet(); },
  edclose() { S.ed = null; renderSheet(); },
  edstep(el) { const inp = $('#edSets'); const v = (parseInt(inp.value, 10) || 0) + +el.dataset.v; inp.value = Math.min(12, Math.max(S.ed.min, 1, v)); },
  edgo() { doEdit(); },
  schemerm(el) { delete S.set.scheme[el.dataset.v]; saveSet(); forceRender(); toast('Back to the plan.', `${el.dataset.v} uses the program's sets and reps again.`, ''); },
  repgo(el) { const R = S.rep; if (!R) return; doReplace(el.dataset.k != null ? R.sug[+el.dataset.k].n : ($('#repTxt').value || '')); },
  async repai() {
    const R = S.rep; if (!R || R.busy) return; R.busy = true; R.err = ''; renderSheet();
    const L = liftSes(S.cur, R.s, false), e = L.ex[R.i], others = L.ex.map(x => x.n).filter(n => n !== e.n);
    const prompt = `Suggest 3 swaps for "${e.n}" in today's lifting session. Same main muscles and movement pattern, ${e.c ? 'a compound lift' : 'an isolation or accessory move'}, ${e.lo != null ? `good for ${e.lo}-${e.hi} ${e.sec ? 'seconds' : 'reps'}, ` : ''}doable ${gymTxt()} when the usual equipment is taken. Don't repeat anything already in the session: ${others.join(', ') || 'none'}.${R.sug.length ? ' Also avoid: ' + R.sug.map(x => x.n).join(', ') + '.' : ''}
Reply with ONLY JSON: [{"n": "exercise name, under 5 words", "why": "under 10 words on why it fits"}]`;
    try { const r = await ai(prompt, { json: true }); const list = (Array.isArray(r) ? r : r && r.suggestions || []).filter(x => x && x.n).slice(0, 3).map(x => ({ n: String(x.n).slice(0, 60), why: String(x.why || '').slice(0, 90) })); if (!list.length) throw { code: 'invalid_json' }; if (S.rep === R) R.sug = list; }
    catch (err) { if (S.rep === R) R.err = errMsg(err); }
    R.busy = false; if (S.rep === R) renderSheet();
  },
  swaprm(el) { delete S.set.swap[el.dataset.v]; saveSet(); forceRender(); toast('Swap removed.', `${el.dataset.v} is back in future workouts.`, ''); },
  addset(el) { const L = liftMut(S.cur, el.dataset.s); const e = L.ex[el.dataset.i]; const lw = [...e.sets].reverse().find(x => x.w !== '')?.w ?? ''; e.sets.push({ w: lw, r: '', rir: '', done: false, x: 1 }); saveDay(S.cur); forceRender(); },
  rmset(el) { const L = liftMut(S.cur, el.dataset.s); const e = L.ex[el.dataset.i]; const k = e.sets.map(x => !!x.x).lastIndexOf(true); if (k >= 0) e.sets.splice(k, 1); saveDay(S.cur); forceRender(); },
  rmex(el) { const L = liftMut(S.cur, el.dataset.s); L.ex.splice(+el.dataset.i, 1); saveDay(S.cur); forceRender(); },
  addex(el) { const inp = $('#nx-' + el.dataset.s); const n = inp.value.trim(); if (!n) return; const L = liftMut(S.cur, el.dataset.s); const last = lastFor(n, S.cur); const lw = last ? (last.e.sets.find(x => x.done)?.w ?? '') : ''; L.ex.push({ n, lo: null, hi: null, x: 1, sets: [0, 1, 2].map(() => ({ w: lw, r: '', rir: '', done: false, x: 1 })) }); saveDay(S.cur); forceRender(); },
  bump(el) { const L = liftMut(S.cur, el.dataset.s); L.ex[el.dataset.i].sets.forEach(x => { if (!x.done) x.w = +el.dataset.v; }); saveDay(S.cur); forceRender(); },
  finish(el) { const L = liftMut(S.cur, el.dataset.s); L.st = 'done'; L.end = Date.now(); saveDay(S.cur); forceRender(); toast('Logged.', `${L.ex.reduce((a, e) => a + e.sets.filter(x => x.done).length, 0)} sets in the books.`, ''); },
  skip(el) { const L = liftSes(S.cur, el.dataset.s, true); L.st = 'skipped'; saveDay(S.cur); forceRender(); },
  reopen(el) { const L = liftSes(S.cur, el.dataset.s, true); L.st = 'active'; saveDay(S.cur); forceRender(); },
  cplan(el) { const d = day(S.cur); d.cardio = d.cardio || {}; const C = d.cardio[el.dataset.s] || (d.cardio[el.dataset.s] = {}); C.min = +el.dataset.m; if (+el.dataset.r) C.rounds = +el.dataset.r; C.done = true; C.st = 'done'; saveDay(S.cur); forceRender(); },
  cdone(el) { const d = day(S.cur); d.cardio = d.cardio || {}; const C = d.cardio[el.dataset.s] || (d.cardio[el.dataset.s] = {}); if (!num(C.min)) { toast('Minutes?', 'Put in how long you went, then save.', ''); return; } C.done = true; C.st = 'done'; saveDay(S.cur); forceRender(); },
  cundo(el) { const C = day(S.cur).cardio[el.dataset.s]; C.done = false; C.st = ''; saveDay(S.cur); forceRender(); },
  cskip(el) { const d = day(S.cur); d.cardio = d.cardio || {}; d.cardio[el.dataset.s] = { st: 'skipped', done: false }; saveDay(S.cur); forceRender(); },
  xcardio() { const d = day(S.cur); d.cardio = d.cardio || {}; d.cardio['x' + uid()] = { type: 'Incline walk', done: true, st: 'done' }; saveDay(S.cur); forceRender(); },
  rmx(el) { delete day(S.cur).cardio[el.dataset.s]; saveDay(S.cur); forceRender(); },
  meal(el) { const m = myMeals().find(x => x.id === el.dataset.v); const L = lib(); const d = day(S.cur); d.food = d.food || []; for (const [id, amt] of m.items) if (L[id]) { const e = entryFrom(L[id], amt, m.id); e.tpl = m.id; d.food.push(e); } saveDay(S.cur); forceRender(); },
  fdel(el) { const d = day(S.cur); d.food = (d.food || []).filter(e => e.id !== el.dataset.id); markDel(S.cur, el.dataset.id); saveDay(S.cur); forceRender(); },
  copyprev() { const p = S.days[addD(S.cur, -1)]; if (!p || !(p.food || []).length) { toast('Nothing to copy.', 'Yesterday has no food logged.', ''); return; } const d = day(S.cur); d.food = (d.food || []).concat(p.food.map(e => ({ ...clone(e), id: uid(), t: Date.now() }))); saveDay(S.cur); forceRender(); },
  addfood() { const f = lib()[$('#afId').value]; const amt = num($('#afAmt').value); if (!f || !amt) { toast('Amount?', 'Enter how much, in ' + (f ? f.unit : 'the unit') + '.', ''); return; } const d = day(S.cur); (d.food = d.food || []).push(entryFrom(f, amt, $('#afMeal').value)); saveDay(S.cur); forceRender(); },
  quick() { const n = $('#qN').value.trim(); const k = num($('#qK').value); if (!n || k == null) { toast('Name and calories.', 'Those two are required. The rest can be blank (unknown).', ''); return; } const f = { id: 'u' + uid(), name: n, unit: 'serving', base: 1, kcal: k, p: num($('#qP').value), c: num($('#qC').value), f: num($('#qF').value), fib: null, src: 'You' }; const d = day(S.cur); (d.food = d.food || []).push(entryFrom(f, 1, $('#afMeal').value)); if ($('#qSave').checked) saveFood(f); saveDay(S.cur); forceRender(); },
  libdel(el) { delFood(el.dataset.id); forceRender(); },
  range(el) { S.range = +el.dataset.v; forceRender(); },
  toinbox() { S.tab = 'food'; LS.set('tab', 'food'); forceRender(); const t = $('#inbox'); if (t) t.scrollIntoView({ block: 'start' }); },
  ibclear() { S.ibImg = null; forceRender(); },
  async ibadd() {
    if (S.ibBusy) return; const note = (($('#ibNote') && $('#ibNote').value) || '').trim(); const meal = $('#ibMeal').value; const date = $('#ibDate').value || S.cur; const file = S.ibImg;
    if (!file && !note) { toast('Nothing to save.', 'Add a photo or type what you ate.', ''); return; }
    S.ibBusy = true; S.ibNote = ''; S.ibImg = null; S.ibMeal = meal; forceRender();
    const photo = file ? await shrink(file) : null; if (file && !photo) { toast("That photo didn't load.", 'Try another, or take a screenshot of it.', ''); S.ibNote = note; S.ibBusy = false; forceRender(); return; }
    const id = 'i' + uid(); const doc = { t: Date.now(), date, meal, note, photo, status: 'pending' }; S.inbox[id] = doc; cache();
    try { await api('/api/doc/inbox/' + id, { method: 'PUT', body: JSON.stringify({ data: doc }) }); toast('In the inbox.', S.set.autoInbox ? 'The AI logs it within about 5 minutes.' : 'Hit "Log now" when you want it logged.', ''); }
    catch (e) { queue('inbox/' + id, doc); toast('Saved on your phone.', "It'll upload when you're back online.", ''); }
    S.ibBusy = false; forceRender();
  },
  async ibrun(el) { el.disabled = true; el.textContent = 'Logging…'; try { const r = await api('/api/inbox/run', { method: 'POST', body: JSON.stringify({ id: el.dataset.id }) }); await pull(); toast(r.done ? 'Logged.' : 'Not logged.', r.done ? 'Check What you ate below.' : 'See the note on the item.', ''); } catch (e) { toast('Didn\'t work.', errMsg(e), ''); } forceRender(); },
  ibdel(el) { const id = el.dataset.id; delete S.inbox[id]; cache(); queue('inbox/' + id, null); forceRender(); },
  ibretry(el) { const x = S.inbox[el.dataset.id]; if (!x) return; x.status = 'pending'; delete x.err; queue('inbox/' + el.dataset.id, x); forceRender(); },
  ai() { askAI(); }, aisave() { aiSave(); }, aiclear() { S.ai = null; forceRender(); },
  chatclear() { const D = day(S.cur); D.coach = []; saveDay(S.cur); S.ai = null; forceRender(); },
  review() { writeReview(); },
  testroast() { toast('Push A in 30.', P.ROAST[S.set.roast][Math.floor(Math.random() * 10)], 'roast'); },
  async freshroast() { if (S.busy) return; S.busy = true; forceRender(); try { const t = await ai(`Write ONE short, mean, funny gym roast (max 20 words) to get ${S.set.prof ? S.set.prof.name : 'a 24-year-old guy'} off the couch and to the gym in 30 minutes. Roast their excuses and effort, never their body or weight. Level: ${S.set.roast}. No hashtags, no emoji, no quotes. Reply with only the line.`); toast('Fresh roast.', t.trim(), 'roast'); } catch (e) { toast('No roast.', errMsg(e), ''); } S.busy = false; forceRender(); },
  export() { const txt = JSON.stringify({ app: 'grind', v: 1, at: new Date().toISOString(), set: S.set, days: S.days, foods: S.foods }); navigator.clipboard.writeText(txt).then(() => toast('Copied.', 'Paste it somewhere safe (Notes, email to yourself).', ''), () => toast('Copy blocked.', 'Your browser blocked the clipboard here.', '')); },
  import() { const out = $('#impOut'); let o; try { o = JSON.parse($('#impTxt').value); } catch (e) { out.textContent = "That isn't a valid backup."; return; } if (!o || o.app !== 'grind' || typeof o.days !== 'object') { out.textContent = "That isn't a Grind backup."; return; } const n = Object.keys(o.days).length, nf = Object.keys(o.foods || {}).length; out.innerHTML = `<p>${n} days and ${nf} saved foods. Days in the backup replace the same days here; everything else stays.</p><button class="btn pri" data-a="importgo">Restore</button>`; S.imp = o; },
  importgo() { const o = S.imp; if (!o) return; for (const d in o.days) { S.days[d] = o.days[d]; saveDay(d); } for (const id in (o.foods || {})) saveFood(o.foods[id]); if (o.set) { S.set = P.fillSettings({ ...o.set, model: S.set.model, autoInbox: S.set.autoInbox, tz: S.set.tz }); saveSet(); } S.imp = null; toast('Restored.', 'Backup loaded and syncing to your server.', ''); forceRender(); }
};
const CH = {
  dv(el) { const d = day(S.cur); d[el.dataset.k] = num(el.value); saveDay(S.cur); },
  sleep(el) { const d = day(S.cur); d.sleep = d.sleep || {}; d.sleep[el.dataset.k] = el.type === 'time' ? el.value : num(el.value); saveDay(S.cur); },
  set(el) { const { s, i, j, k } = el.dataset; const L = liftMut(S.cur, s); L.ex[i].sets[j][k] = el.value === '' ? '' : Number(el.value); saveDay(S.cur); },
  // Logging a drop's reps on a ticked set means the drop is done, so the rest timer restarts from there.
  drop(el) { const { s, i, j, d, k } = el.dataset; const e = liftMut(S.cur, s).ex[i]; const x = e.sets[j]; const dr = x.drops && x.drops[d]; if (!dr) return; dr[k] = el.value === '' ? '' : Number(el.value); saveDay(S.cur); if (k === 'r' && el.value !== '' && x.done && S.cur === today()) startTimer(restFor(e), e.n); },
  cardio(el) { const d = day(S.cur); d.cardio = d.cardio || {}; const C = d.cardio[el.dataset.s] || (d.cardio[el.dataset.s] = {}); C[el.dataset.k] = el.dataset.k === 'type' ? el.value : num(el.value); saveDay(S.cur); },
  famt(el) { const d = day(S.cur); const e = (d.food || []).find(x => x.id === el.dataset.id); const v = num(el.value); if (e && v != null && v >= 0) { e.amt = v; saveDay(S.cur); } },
  tg(el) { const v = num(el.value); if (v != null && v >= 0) { S.set.tg[el.dataset.k] = v; saveSet(); } },
  sv(el) { const k = el.dataset.k; let v = el.value.trim(); if (k === 'inc') v = num(v) || 5; if (k === 'start' && v) { const dd = pd(v); if (dd.getDay() !== 1) { v = addD(v, -((dd.getDay() + 6) % 7)); toast('Moved to Monday.', 'Week 1 starts on ' + fmtDate(v) + '.', ''); } } if (v !== '' && v != null) { S.set[k] = v; saveSet(); } },
  study(el) { const d = day(S.cur); d.study = d.study || {}; const X = d.study[el.dataset.s] || (d.study[el.dataset.s] = {}); X[el.dataset.k] = el.dataset.k === 'min' ? num(el.value) : el.value; saveDay(S.cur); },
  stdy(el) { const st = S.set.study[el.dataset.i]; st[el.dataset.k] = el.dataset.k === 'time' ? el.value : +el.value; saveSet(); },
  svn(el) { S.set[el.dataset.k] = +el.value; saveSet(); },
  rest(el) { S.set.rest = S.set.rest || {}; S.set.rest[el.dataset.k] = +el.value; saveSet(); },
  sv2(el) { S.set[el.dataset.k] = el.checked; saveSet(); },
  rem(el) { S.set.rem[el.dataset.k] = el.checked; saveSet(); },
  supp(el) { const p = S.set.supps[el.dataset.i]; p[el.dataset.k] = el.type === 'checkbox' ? el.checked : el.value; saveSet(); }
};
document.addEventListener('click', e => { if (e.target.id === 'sheet') { A.repclose(); return; } const el = e.target.closest('[data-a]'); if (!el) return; const f = A[el.dataset.a]; if (f) { e.preventDefault(); f(el); } });
document.addEventListener('change', e => { if (e.target.id === 'repPerm' && S.rep) { S.rep.perm = e.target.checked; return; } if (S.ed && /^ed/.test(e.target.id || '')) return;
  const el = e.target;
  if (el.dataset && el.dataset.ch && CH[el.dataset.ch]) { CH[el.dataset.ch](el); S.dirtyRender = true; if (!S.ptr) setTimeout(() => { if (S.dirtyRender && !S.ptr && !inputFocused()) forceRender(); }, 0); }
  if (el.dataset && el.dataset.ai) { const f = S.ai && S.ai.res && S.ai.res.foods; const k = el.dataset.ai; if (k === 'x') { S.ai.skip = S.ai.skip || {}; S.ai.skip[el.dataset.k] = !el.checked; } else if (f) { const it = f[el.dataset.i]; if (k === 'on') it.on = el.checked; else if (k === 'name') it.name = el.value; else it[k] = num(el.value); } }
  if (el.id === 'ibImg') { S.ibImg = el.files && el.files[0] || null; forceRender(); }
  if (el.id === 'ibMeal') S.ibMeal = el.value;
  if (el.id === 'aiImg') { S.aiImg = el.files && el.files[0] || null; const n = $('#imgName'); if (n) n.textContent = S.aiImg ? S.aiImg.name : ''; }
});
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'repTxt') A.repgo(e.target); if (e.key === 'Enter' && S.ed && /^ed/.test(e.target.id || '')) { e.preventDefault(); doEdit(); } if (e.key === 'Enter' && e.target.id === 'axTxt' && S.ax) { e.preventDefault(); A.axai(); } if (e.key === 'Escape' && (S.rep || S.ed || S.ax)) A.repclose(); });
document.addEventListener('input', e => { if (e.target.dataset && e.target.dataset.su && S.su) { SUP.setPath(S.su.draft, e.target.dataset.su, e.target.value); saveDraft(); return; } if (e.target.id === 'repTxt' && S.rep) S.rep.txt = e.target.value; if (e.target.id === 'axTxt' && S.ax) S.ax.txt = e.target.value; if (e.target.id === 'aiTxt') S.aiDraft = e.target.value; if (e.target.id === 'ibNote') S.ibNote = e.target.value; });
document.addEventListener('keydown', e => { if (e.key !== 'Enter') return; if (e.target.id === 'lgPw') A.login(); if (e.target.id === 'wCode') A.restore(); if (e.target.id === 'wInv') A.signup(); });
document.addEventListener('pointerdown', () => { S.ptr = true; }, true);
const ptrUp = () => setTimeout(() => { S.ptr = false; if (S.dirtyRender && !inputFocused()) forceRender(); }, 60);
document.addEventListener('pointerup', ptrUp, true); document.addEventListener('pointercancel', ptrUp, true);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { pull(); flush(); } });
addEventListener('online', () => { flush(); pull(); });

/* ---------- AI flows ---------- */
function libText() { return Object.values(lib()).map(f => `${f.name} | per ${f.base} ${f.unit}: ${f.kcal} kcal, P ${f.p}, C ${f.c}, F ${f.f}, fiber ${f.fib ?? '?'}`).join('\n'); }
function weekSummary(end) {
  return rangeDays(7, end).map(d => {
    const D = S.days[d] || {}; const t = totals(d); const Pl = planFor(d);
    const ses = Pl.ses.map(s => { const st = sesStatus(d, s); let x = `${s.kind === 'lift' ? s.name + ' lift' : s.name + ' ' + s.min + 'min planned'}: ${st}`; if (s.kind === 'cardio') { const C = (D.cardio || {})[s.id]; if (C && C.min) x += ` (${C.min} min done)`; } if (s.kind === 'study') { const X = (D.study || {})[s.id]; if (X && X.done) x += ` (${X.min || s.min} min${X.topic ? ', ' + X.topic : ''})`; } if (s.kind === 'lift' && D.lift && D.lift[s.id]) x += ' — ' + D.lift[s.id].ex.filter(e => e.sets.some(z => z.done)).map(e => e.n + ' ' + setsStr(e)).join('; '); return x; }).join(' | ');
    const xc = Object.entries(D.cardio || {}).filter(([k]) => k.startsWith('x')).map(([k, c]) => `${c.type} ${c.min || 0}min`).join(', ');
    return `${d} (${DOW[pd(d).getDay()]}): food ${(D.food || []).length ? Math.round(t.kcal) + ' kcal, ' + Math.round(t.p) + ' g protein' : 'not logged'}; water ${f1(water(d))} oz; weight ${D.weight ?? '—'}; waist ${D.waist ?? '—'}; steps ${D.steps ?? '—'}; sleep ${f1(sleepHrs(D.sleep))} h; check-in ${JSON.stringify(D.check || {})}; sessions: ${ses || 'rest day'}${xc ? '; extra cardio: ' + xc : ''}`;
  }).join('\n');
}
// Everything the coach should know about today, so it answers with real numbers.
function todayDetail(d) {
  const D = S.days[d] || {}, t = totals(d), T = S.set.tg, Pl = planFor(d), L = [];
  if (tracks('food')) {
    L.push(`Food so far: ${Math.round(t.kcal)} kcal, ${Math.round(t.p)} g protein, ${Math.round(t.c)} g carbs, ${Math.round(t.f)} g fat. Left today: ${Math.round(T.kcal - t.kcal)} kcal, ${Math.round(T.p - t.p)} g protein.`);
    const F = D.food || []; if (F.length) L.push('Eaten: ' + F.map(f => { const k = f.per && f.per.kcal != null ? Math.round(f.per.kcal * (f.amt / (f.base || f.amt || 1))) : '?'; return `${f.name} (${k} kcal)`; }).join('; '));
  }
  if (tracks('water')) L.push(`Water: ${f1(water(d))} of ${T.water} oz.`);
  if (tracks('weight') && num(D.weight) != null) L.push(`Weight this morning: ${D.weight} lb.`);
  if (tracks('sleep') && sleepHrs(D.sleep) != null) L.push(`Slept ${f1(sleepHrs(D.sleep))} h.`);
  if (tracks('steps') && num(D.steps) != null) L.push(`Steps: ${D.steps} of ${T.steps}.`);
  for (const sx of Pl.ses) {
    const st = sesStatus(d, sx);
    if (sx.kind === 'lift') { const ls = (D.lift || {})[sx.id]; const ex = ls ? ls.ex : (Pl.ex || []).map(e => ({ n: e[0], lo: e[2], hi: e[3], sets: Array(e[1]).fill({}) })); L.push(`${sx.name} lift at ${t12(sx.time)} (${st}): ` + ex.map(e => `${e.n} ${e.sets.length}x${e.lo}-${e.hi}${e.sets.some(x => x.done) ? ' [done: ' + e.sets.filter(x => x.done).map(x => (x.w ? x.w + '×' : '') + x.r).join(', ') + ']' : ''}`).join('; ')); }
    else L.push(`${sx.name} ${sx.min || ''} min at ${t12(sx.time)} (${st}).`);
  }
  if (!Pl.ses.length) L.push('Rest day: nothing scheduled.');
  return L.join('\n');
}
async function askAI() {
  const txt = (($('#aiTxt') && $('#aiTxt').value) || S.aiDraft || '').trim(); S.aiDraft = txt; const img = S.aiImg; if (!txt && !img) return;
  const d = S.cur; const T = S.set.tg; const pending = S.ai && S.ai.res && !S.ai.saved ? S.ai : null; S.busy = true; S.ai = { wait: true }; forceRender();
  const image = img ? await shrink(img) : null; const thread = (day(d).coach || []).slice(-8);
  const floor = S.set.prof && S.set.prof.sex === 'f' ? 1200 : 1500;
  const ask = `You're the coach inside a fitness app, texting with ${aboutMe()}. You're their coach AND their logger.
Do what they ask. Questions get a real, specific answer built on their numbers below (what to eat to hit protein, exercise swaps, form cues, how they're doing, what to do next, motivation). Things they say they ate, drank or did get logged. Often it's both.
Tone: a blunt, funny gym buddy who actually knows the stuff. A little mean about excuses, never about their body. Plain text, no markdown symbols; "-" bullets are fine.
Length: 1-2 sentences if they're only logging. For questions, answer the question first, then up to about 120 words of useful detail.
Never leave the reply empty and never dodge the question. If something's unclear, give your best answer and ask one short follow-up.
Safety: no diagnoses. For pain, injury or anything medical, give general tips and tell them to get it checked if it keeps up. Never push them below ${floor} kcal a day or toward extreme cuts.
Now: ${d} (${DOW[pd(d).getDay()]}), ${new Date().toTimeString().slice(0, 5)}.
Daily targets: ${T.kcal} kcal, ${T.p} g protein, ${T.c} g carbs, ${T.f} g fat, ${T.water} oz water, ${T.steps} steps, ${T.sleep} h sleep.
Today:
${todayDetail(d)}
Last 7 days:
${weekSummary(d)}
Their saved foods (use these numbers when they match):
${libText()}
${thread.length ? 'Conversation so far today:\n' + thread.map(m => (m.who === 'me' ? 'Them: ' : 'You: ') + m.text).join('\n') + '\n' : ''}
Their new message: "${txt || '(photo only)'}"${image ? '\nA photo is attached. If it is food, identify each item and estimate portions, and say portions are estimates. If it is something else (a label, a machine, a menu), use it to answer.' : ''}`;
  const prompt = ask + `

Reply with ONLY a JSON object:
{"reply": string, "foods": [{"name": string, "meal": "lunch"|"pre"|"dinner"|"snack"|"other", "amt": number, "unit": string, "kcal": number, "p": number, "c": number, "f": number, "fib": number|null, "conf": "high"|"med"|"low"}], "water_oz": number|null, "weight_lb": number|null, "steps": number|null, "sleep": {"bed":"HH:MM","wake":"HH:MM"}|null}
Logging rules: foods numbers are TOTALS for the amount eaten. Only log what they say they already ate, drank or did, not what they're asking about or planning. Use null for unknown, never a made-up 0. Drinks with calories go in foods AND water_oz. Unclear portions: assume typical, conf "low".`;
  const chatModel = S.set.chatModel || 'gemini-flash-latest';
  try {
    const r = await ai(prompt, { json: true, image, model: chatModel }); if (!r || typeof r !== 'object') throw { code: 'invalid_json' };
    r.foods = Array.isArray(r.foods) ? r.foods.filter(f => f && f.name) : [];
    const logs = r.foods.length || num(r.water_oz) || num(r.weight_lb) || num(r.steps) || (r.sleep && r.sleep.bed);
    // If the AI comes back with nothing to say, ask again for a plain answer instead of going quiet.
    if (!String(r.reply || '').trim()) r.reply = logs ? 'Got it. Check it below and save.' : String(await ai(ask + '\n\nAnswer them in plain text.', { image, model: chatModel })).trim();
    const D = day(d); D.coach = [...(D.coach || []), { id: uid(), t: Date.now(), who: 'me', text: txt || '(photo)', img: !!image }, { id: uid(), t: Date.now(), who: 'ai', text: String(r.reply).slice(0, 2000) }].slice(-30); saveDay(d);
    S.ai = logs ? { res: r } : pending; S.aiDraft = ''; S.aiImg = null; // an unsaved log offer stays until you save or discard it
  } catch (e) { S.ai = pending ? { ...pending, err: errMsg(e) } : { err: errMsg(e) }; }
  S.busy = false; forceRender();
  const c = $('.chat'); if (c) c.scrollTop = c.scrollHeight;
}
function aiSave() {
  const A2 = S.ai; if (!A2 || !A2.res) return; const r = A2.res; const sk = A2.skip || {}; const d = day(S.cur);
  for (const f of r.foods) { if (f.on === false || num(f.kcal) == null) continue; const amt = num(f.amt) || 1; (d.food = d.food || []).push({ id: uid(), t: Date.now(), meal: MEALTAGS.some(m => m[0] === f.meal) ? f.meal : 'other', name: String(f.name).slice(0, 80), amt, unit: String(f.unit || 'serving').slice(0, 12), base: amt, per: { kcal: num(f.kcal), p: num(f.p), c: num(f.c), f: num(f.f), fib: num(f.fib) }, src: 'AI estimate' }); }
  if (num(r.water_oz) && !sk.water) (d.water = d.water || []).push({ id: uid(), t: Date.now(), oz: num(r.water_oz) });
  if (num(r.weight_lb) && !sk.weight) d.weight = num(r.weight_lb); if (num(r.steps) && !sk.steps) d.steps = num(r.steps);
  if (r.sleep && r.sleep.bed && r.sleep.wake && !sk.sleep) d.sleep = { ...(d.sleep || {}), bed: r.sleep.bed, wake: r.sleep.wake };
  saveDay(S.cur); A2.saved = true; forceRender();
}
async function writeReview() {
  if (S.busy) return; S.busy = true; forceRender(); $('#revOut').textContent = 'Thinking…'; const T = S.set.tg; const end = S.cur;
  const goal = S.set.prof ? S.set.prof.goal : 'lose';
  const rules = { lose: 'aim to lose 0.5–1.25 lb/week after week 1. If waist is shrinking and lifts are steady, don\'t change anything because the scale stalled. If weight AND waist are both flat after two consistent weeks, suggest EITHER cutting 150 kcal/day OR adding 20–30 min of walking per week, not both. If losing more than ~1.5 lb/week or strength/recovery keep dropping, suggest adding 150–200 kcal/day, mostly carbs.', muscle: 'aim to gain about 0.25–0.5 lb/week. If weight is flat for two consistent weeks and lifts are stalling, suggest adding 150 kcal/day. If gaining over 1 lb/week, suggest dropping 150 kcal/day.', recomp: 'weight should stay roughly flat while waist slowly drops and lifts go up. Only suggest a change after two consistent weeks where lifts stall or waist rises.', strength: 'the main signal is the top sets on the big lifts. If they stall for two weeks with good sleep and protein, suggest a small calorie bump or an extra rest day, not both.', health: 'consistency is the goal. Point out the habit that slipped most and one easy way to fix it.' }[goal] || '';
  const prompt = `Write the weekly fitness review for ${aboutMe()}. Be direct and a little mean but useful. Plain text, no markdown symbols, under 220 words, these sections with short labels: What went well / What slipped / Numbers / One change to consider.
Their plan's adjustment rules (follow exactly): ${rules} If logs are too sparse to judge, say what's missing instead of suggesting a change. Never change targets yourself; it's only a suggestion they approve. Rest days are not failures. Don't diagnose anything.
This week:
${weekSummary(end)}
Previous week:
${weekSummary(addD(end, -7))}`;
  try { const text = await ai(prompt); const d = day(end); d.review = { t: Date.now(), text }; saveDay(end); } catch (e) { toast('No review.', errMsg(e), ''); }
  S.busy = false; forceRender();
}

/* ---------- boot ---------- */
async function loadMe() { const m = await api('/api/me'); S.me = { owner: !!m.owner, invite: m.invite }; LS.set('me', S.me); }
// The owner signing in with the original app password gets their safe code once; after that the phone uses the code.
async function claimOwner() { if (normCode(API.tok)) return; const r = await api('/api/claim', { method: 'POST' }); API.tok = r.code; LS.set('tok', r.code); S.showCode = r.code; LS.set('showCode', r.code); await loadMe(); }
function loadCache() { const c = LS.get('cache'); if (c) { if (c.set) S.set = c.set; if (c.days) S.days = c.days; if (c.foods) S.foods = c.foods; if (c.inbox) S.inbox = c.inbox; if (c.since) S.since = c.since; } settings(); }
async function boot() {
  loadCache(); forceRender(); runTimer(); setInterval(tick, 30000); setTimeout(tick, 1500);
  if ('serviceWorker' in navigator) { navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => { }); document.addEventListener('visibilitychange', () => { if (!document.hidden) navigator.serviceWorker.getRegistration().then(r => r && r.update()).catch(() => { }); }); }
  if (API.tok && API.url) { try { await claimOwner(); await loadAll(); loadMe().then(forceRender).catch(() => { }); } catch (e) { if (e.code === 'auth') logout("That safe code doesn't work anymore.", true); else { S.online = false; status(); } } flush(); }
  setInterval(() => { pull(); }, 30000);
}
boot();
