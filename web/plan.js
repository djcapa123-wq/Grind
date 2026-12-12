// Shared by the app (browser) and the reminder worker (Cloudflare).
// Every function takes ctx = { set, days } so both sides use the same rules.

export const pad = n => String(n).padStart(2, '0');
export const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
export const pd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addD = (s, n) => { const d = pd(s); d.setDate(d.getDate() + n); return ymd(d); };
export const dayDiff = (a, b) => Math.round((pd(b) - pd(a)) / 864e5);
export const hm = s => { if (!s) return null; const [h, m] = s.split(':').map(Number); return h * 60 + m; };
export const mhm = m => { m = ((m % 1440) + 1440) % 1440; return pad(Math.floor(m / 60)) + ':' + pad(m % 60); };
export const t12 = s => { if (!s) return ''; const [h, m] = s.split(':').map(Number); return ((h + 11) % 12 + 1) + ':' + pad(m) + (h < 12 ? ' am' : ' pm'); };
export const num = v => { if (v === '' || v == null) return null; const n = Number(v); return isFinite(n) ? n : null; };
export const f0 = n => n == null ? '—' : Math.round(n).toLocaleString('en-US');
export const f1 = n => n == null ? '—' : (Math.round(n * 10) / 10).toLocaleString('en-US');
export const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const fmtDate = s => pd(s).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
export const clone = o => JSON.parse(JSON.stringify(o));

// [name, sets, repLow, repHigh, opts] opts: c=compound, side=per side, sec=timed hold, bw=bodyweight
export const DAYS = {
  1: { title: 'Push A', ses: [{ id: 'am', kind: 'cardio', plan: 'int', time: '06:30' }, { id: 'pm', kind: 'lift', time: '17:00' }], ex: [
    ['Barbell bench press', 4, 5, 8, { c: 1 }], ['Incline DB press', 3, 8, 10, { c: 1 }], ['Seated DB shoulder press', 3, 6, 10, { c: 1 }], ['Cable lateral raise', 3, 12, 20], ['Dips (machine or assisted ok)', 2, 8, 12], ['Rope triceps pushdown', 3, 10, 15], ['Cable crunch', 3, 10, 15]] },
  2: { title: 'Pull A', ses: [{ id: 'pm', kind: 'lift', time: '17:00' }], ex: [
    ['Pull-ups or lat pulldown', 4, 6, 10, { c: 1 }], ['Chest-supported row', 3, 6, 10, { c: 1 }], ['Single-arm cable row', 3, 10, 12, { side: 1 }], ['Reverse pec deck', 3, 12, 20], ['EZ-bar curl', 3, 8, 12], ['Hanging knee raise', 3, 10, 15, { bw: 1 }]] },
  3: { title: 'Legs A', ses: [{ id: 'am', kind: 'lift', time: '05:15' }, { id: 'pm', kind: 'cardio', plan: 'easy', time: '17:00' }], ex: [
    ['Hack squat or leg press', 4, 6, 8, { c: 1 }], ['Romanian deadlift', 3, 6, 10, { c: 1 }], ['Supported DB split squat', 3, 8, 10, { c: 1, side: 1 }], ['Seated leg curl', 3, 8, 12], ['Standing calf raise', 3, 10, 15], ['Cable Pallof press', 2, 10, 15, { side: 1 }]] },
  4: { title: 'Push B', ses: [{ id: 'pm', kind: 'lift', time: '17:00' }], ex: [
    ['Incline machine or Smith press', 4, 8, 12, { c: 1 }], ['Flat DB press', 3, 10, 12, { c: 1 }], ['Pec deck', 2, 12, 15], ['DB lateral raise', 4, 12, 20], ['Overhead cable triceps extension', 3, 10, 15], ['Cable crunch or ab wheel', 3, 10, 15]] },
  5: { title: 'Pull B', ses: [{ id: 'am', kind: 'cardio', plan: 'walk', time: '06:30' }, { id: 'pm', kind: 'lift', time: '17:00' }], ex: [
    ['Neutral-grip lat pulldown', 3, 8, 12, { c: 1 }], ['Seated cable row', 3, 10, 12, { c: 1 }], ['45° back extension', 3, 10, 15], ['Cable rear-delt fly', 3, 12, 20], ['Incline DB curl', 3, 10, 15], ['Hammer curl', 3, 10, 15]] },
  6: { title: 'Legs B', ses: [{ id: 'am', kind: 'lift', time: '08:00' }], ex: [
    ['Leg press', 4, 10, 15, { c: 1 }], ['Hip thrust machine', 3, 8, 12, { c: 1 }], ['Lying leg curl', 3, 10, 15], ['Leg extension', 3, 12, 15], ['Seated calf raise', 4, 12, 20], ['Side plank', 3, 30, 45, { side: 1, sec: 1 }]] },
  0: { title: 'Rest day', ses: [], ex: [] }
};
// Stretch & warm-up shown at the top of every lift, matched to the day. [name, dose, tip]. Dynamic moves, short holds only.
const WU_CARDIO = ['Easy bike or incline walk', '5 min', 'Just get warm. Light sweat, not tired.'];
const WU = {
  circles: ['Arm circles', '10 forward, 10 back', 'Start small, finish big.'],
  apart: ['Band pull-aparts', '15 reps', 'Arms straight, squeeze the shoulder blades together.'],
  pass: ['Band or PVC pass-throughs', '10 reps', 'Wide grip, arms straight, slow over the head and back.'],
  pec: ['Doorway pec stretch', '20 s each side', 'Elbow at shoulder height, lean in gently.'],
  scap: ['Scap push-ups', '10 reps', 'Arms locked. Only the shoulder blades move.'],
  catcow: ['Cat-cow', '8 reps', 'Slow. Round all the way up, then arch all the way down.'],
  book: ['Thoracic open books', '6 each side', 'Lie on your side, knees stacked, open the top arm to the floor behind you.'],
  lat: ['Lat stretch on a rack', '20 s each side', 'Hold an upright, sit your hips back and away.'],
  hang: ['Dead hang', '20–30 s', 'Relax and let the shoulders open up.'],
  swingF: ['Leg swings, front to back', '10 each leg', 'Hold the rack, swing loose and controlled.'],
  swingS: ['Leg swings, side to side', '10 each leg', ''],
  hipflex: ['Kneeling hip flexor stretch', '20 s each side', 'Squeeze the glute on the down leg.'],
  ninety: ['90/90 hip switches', '6 each side', 'Sit tall and rotate both knees side to side.'],
  ankle: ['Ankle rocks', '10 each side', 'Half-kneeling, drive the knee past the toes, heel down.'],
  squat: ['Bodyweight squats', '10 reps', 'Pause 2 s at the bottom.'],
  bridge: ['Glute bridges', '10 reps', 'Squeeze 1 s at the top.']
};
export const STRETCH = {
  push: [WU_CARDIO, WU.circles, WU.apart, WU.pass, WU.pec, WU.scap],
  pull: [['Rower or easy bike', '5 min', 'Just get warm. Light sweat, not tired.'], WU.circles, WU.catcow, WU.book, WU.lat, WU.hang, WU.apart],
  legs: [['Easy bike', '5 min', 'Just get warm. Light sweat, not tired.'], WU.swingF, WU.swingS, WU.hipflex, WU.ninety, WU.ankle, WU.squat, WU.bridge],
  upper: [['Rower or easy bike', '5 min', 'Just get warm. Light sweat, not tired.'], WU.circles, WU.apart, WU.pass, WU.book, WU.pec, WU.scap],
  full: [WU_CARDIO, WU.circles, WU.catcow, WU.swingF, WU.hipflex, WU.pass, WU.squat]
};
export function stretchFor(title) {
  const t = String(title || '').toLowerCase();
  const k = /push|chest|shoulder/.test(t) ? 'push' : /pull|back/.test(t) ? 'pull' : /leg|lower|glute/.test(t) ? 'legs' : /upper|arm/.test(t) ? 'upper' : 'full';
  return STRETCH[k];
}
export const CARDIO = { int: { wk: [6, 8, 10, 10, 0] }, easy: { wk: [25, 30, 30, 30, 20] }, walk: { wk: [30, 35, 40, 45, 25] } };
export const CTYPES = ['Bike', 'Rower', 'Incline walk', 'Treadmill run', 'Outdoor run', 'Walk', 'StairMaster', 'Elliptical', 'Swim', 'Other'];

const EST = 'Estimate: swap in your label';
export const BASEFOODS = [
  ['yogurt', 'Greek yogurt, plain 2%', 'g', 100, 71, 10, 3.6, 2.1, 0],
  ['whey', 'Whey (scoop = 20 g protein)', 'scoop', 1, 105, 20, 2, 1.5, 0],
  ['blueb', 'Blueberries', 'g', 100, 57, 0.7, 14.5, 0.3, 2.4],
  ['granola', 'Granola', 'g', 100, 450, 10, 64, 17, 5],
  ['turkey', 'Deli turkey', 'g', 100, 104, 17, 4.2, 1.7, 0],
  ['bread', 'Whole-grain bread', 'slice', 1, 110, 5, 19, 1.5, 3],
  ['mustard', 'Mustard', 'tsp', 1, 3, 0.2, 0.3, 0.2, 0.2],
  ['banana', 'Banana, medium', 'each', 1, 105, 1.3, 27, 0.4, 3.1],
  ['salmon', 'Salmon, cooked', 'g', 100, 206, 22, 0, 12.4, 0],
  ['rice', 'White rice, cooked', 'g', 100, 130, 2.7, 28.2, 0.3, 0.4],
  ['broc', 'Broccoli, cooked', 'g', 100, 35, 2.4, 7.2, 0.4, 3.3],
  ['oil', 'Olive oil', 'tbsp', 1, 119, 0, 0, 13.5, 0],
  ['cottage', 'Cottage cheese 2%', 'g', 100, 81, 10.5, 4.8, 2.3, 0],
  ['oats', 'Oats, dry', 'g', 100, 379, 13.2, 67.7, 6.5, 10.1],
  ['pb', 'Peanut butter', 'g', 100, 588, 25, 20, 50, 6],
  ['chicken', 'Chicken breast, cooked', 'g', 100, 165, 31, 0, 3.6, 0],
  ['potato', 'Potato, baked', 'g', 100, 93, 2.5, 21, 0.1, 2.2]
].map(([id, name, unit, base, kcal, p, c, f, fib]) => ({ id, name, unit, base, kcal, p, c, f, fib, src: EST }));
export const MEALS = [
  { id: 'lunch', name: 'Lunch', time: '12:00', items: [['yogurt', 300], ['whey', 1], ['blueb', 140], ['granola', 40]] },
  { id: 'pre', name: 'Pre-workout', time: '15:45', items: [['turkey', 85], ['bread', 2], ['mustard', 1], ['banana', 1]] },
  { id: 'dinner', name: 'Dinner', time: '19:00', items: [['salmon', 220], ['rice', 225], ['broc', 200], ['oil', 1]] },
  { id: 'snack', name: 'Evening snack', time: '20:30', items: [['cottage', 200], ['oats', 40], ['pb', 16]] }];
export const MEALTAGS = [['lunch', 'Lunch'], ['pre', 'Pre-workout'], ['dinner', 'Dinner'], ['snack', 'Evening snack'], ['other', 'Other']];
export const NUT = ['kcal', 'p', 'c', 'f', 'fib'];
// NCEES FE Civil knowledge areas.
export const FE_TOPICS = ['Mathematics & statistics', 'Ethics & professional practice', 'Engineering economics', 'Statics', 'Dynamics', 'Mechanics of materials', 'Materials', 'Fluid mechanics', 'Surveying', 'Water resources & environmental', 'Structural', 'Geotechnical', 'Transportation', 'Construction', 'Practice exam / mixed'];
export const STUDY_ROAST = ["The FE doesn't care how tired you are.", "Every session you skip is a question you'll guess on.", "Thirty minutes of studying beats thirty minutes of scrolling. Barely a contest.", "You booked the exam. Now act like it.", "Future PE you is begging present you to open the reference handbook.", "Septic designs don't stamp themselves. Go study."];

export const ROAST = {
  mean: ["Your excuses have never once added a plate to the bar.", "Shoes on. The couch has had enough of you today.", "Nobody's coming to drag you there. Get up.", "The bar doesn't care that you're tired. Neither do I.", "Skip today and you're just paying the gym to feel bad about yourself.", "Big talk all week. Let's see it under a barbell.", "Couch 1, you 0. Fix the score.", "You said you wanted this. Prove you weren't lying.", "Thirty minutes. Stop scrolling and go be less soft.", "If you skip, at least have the decency to delete the app."],
  brutal: ["Every rep you skip today, someone who wants it less is doing.", "You're not tired, you're comfortable. Different problem. Go.", "Last week's you set the bar. Today's you is about to limbo under it.", "Mediocre is a choice. You're one skipped session from choosing it.", "Your future self is watching this and he's embarrassed.", "Half effort is just a long way of saying 'didn't go.'", "Nobody remembers the guy who almost went to the gym.", "You don't need motivation. You need to stop negotiating with yourself.", "The weights are the only thing in your life that won't lie to you. Go get the truth.", "Skip it and enjoy explaining to the scale why nothing changed."]
};

export const DEF = {
  v: 1, start: '2026-11-30', satTime: '08:00', inc: 5, tz: 'America/New_York', model: 'gemini-flash-lite-latest',
  tg: { kcal: 2300, p: 170, c: 225, f: 80, fib: 28, water: 100, steps: 8000, sleep: 7.5 },
  mil: [['07:30', 16], ['12:00', 40], ['16:30', 64], ['19:00', 88], ['21:00', 100]],
  rem: { wake: true, weigh: true, water: true, eat: true, protein: true, roast: true, supps: true, bed: true, review: true, study: true },
  rest: { c: 150, o: 75, s: 45 }, // rest timer seconds: big lifts, everything else, timed holds
  roast: 'mean', autoInbox: true, waterEvery: 60, waterNag: true,
  study: [{ d: 1, time: '19:45', min: 45 }, { d: 4, time: '19:45', min: 45 }, { d: 0, time: '11:00', min: 60 }],
  supps: [{ id: 'creat', name: 'Creatine 5 g', time: '12:00', on: false }, { id: 'fish', name: 'Fish oil', time: '19:00', on: false }, { id: 'mag', name: 'Magnesium', time: '20:30', on: false }]
};
// One-off overrides by date. Replaces that day's normal program; the regular schedule resumes automatically after.
// Week of Nov 30 2026: missed Mon/Tue, so Wed–Fri run as upper/lower Sat swapped to a delts & arms day. Back to normal Mon Dec 7.
export const OVERRIDE = {
  '2026-12-02': { title: 'Upper A', ses: [{ id: 'pm', kind: 'lift', time: '17:00' }, { id: 'pm2', kind: 'cardio', plan: 'easy', time: '18:15', quiet: 1 }], ex: [
    ['Barbell bench press', 4, 5, 8, { c: 1 }], ['Pull-ups or lat pulldown', 4, 6, 10, { c: 1 }], ['Incline DB press', 3, 8, 10, { c: 1 }], ['Chest-supported row', 3, 6, 10, { c: 1 }], ['Seated DB shoulder press', 3, 6, 10, { c: 1 }], ['Reverse pec deck', 2, 12, 20], ['Rope triceps pushdown', 2, 10, 15], ['EZ-bar curl', 2, 8, 12]] },
  '2026-12-03': { title: 'Legs A', ses: [{ id: 'pm', kind: 'lift', time: '17:00' }], ex: DAYS[3].ex },
  '2026-12-04': { title: 'Upper B', ses: [{ id: 'am', kind: 'cardio', plan: 'walk', time: '06:30' }, { id: 'pm', kind: 'lift', time: '17:00' }], ex: [
    ['Incline machine or Smith press', 4, 8, 12, { c: 1 }], ['Neutral-grip lat pulldown', 3, 8, 12, { c: 1 }], ['Flat DB press', 3, 10, 12, { c: 1 }], ['Seated cable row', 3, 10, 12, { c: 1 }], ['DB lateral raise', 3, 12, 20], ['Cable rear-delt fly', 2, 12, 20], ['Overhead cable triceps extension', 2, 10, 15], ['Hammer curl', 2, 10, 15]] },
  // Sat Dec 5: legs too sore, so a lighter delts & arms day instead of Legs B (chest/back hit Fri, Push A Mon).
  '2026-12-05': { title: 'Upper C: delts & arms', ses: [{ id: 'pm', kind: 'lift', time: '15:45' }, { id: 'pm2', kind: 'cardio', plan: 'easy', time: '16:45', quiet: 1 }], ex: [
    ['Cable lateral raise', 4, 12, 20], ['Machine shoulder press', 3, 10, 12], ['Reverse pec deck', 3, 15, 20], ['EZ-bar curl (superset w/ pushdown)', 3, 8, 12], ['Rope triceps pushdown', 3, 10, 15], ['Incline DB curl (superset w/ overhead ext)', 2, 10, 15], ['Overhead cable triceps extension', 2, 10, 15]] },
  // Sat Dec 12: push day instead of Legs B. Thursday's Push B, but barbell bench first and incline DB instead of flat DB.
  '2026-12-12': { title: 'Push B', ses: [{ id: 'pm', kind: 'lift', time: '17:00' }], ex: [
    ['Barbell bench press', 4, 8, 12, { c: 1 }], ['Incline DB press', 3, 10, 12, { c: 1 }], ['Pec deck', 2, 12, 15], ['DB lateral raise', 4, 12, 20], ['Overhead cable triceps extension', 3, 10, 15], ['Cable crunch or ab wheel', 3, 10, 15]] }
};
// What someone chose to track. The owner's original account has no list, which means everything.
export const tracks = (ctx, k) => !ctx.set.track || ctx.set.track.includes(k);
export function fillSettings(s) {
  s = s || {};
  for (const k in DEF) if (s[k] == null) s[k] = clone(DEF[k]);
  for (const k in DEF.tg) if (s.tg[k] == null) s.tg[k] = DEF.tg[k];
  for (const k in DEF.rem) if (s.rem[k] == null) s.rem[k] = DEF.rem[k];
  for (const k in DEF.rest) if (s.rest[k] == null) s.rest[k] = DEF.rest[k];
  if (!Array.isArray(s.habits)) s.habits = [];
  return s;
}

export function weekInfo(ctx, d) { const diff = dayDiff(ctx.set.start, d); const w = Math.floor(diff / 7); if (w < 0) return { n: 0, c: 0, deload: false, pre: true }; const c = w % 5; return { n: w + 1, c, deload: c === 4, pre: false }; }
export function cardioPlan(k, wi) {
  const v = CARDIO[k].wk[wi.c];
  if (k === 'int') return v ? { name: 'Intervals', equip: 'Bike or rower', rounds: v, min: 10 + v * 2, desc: `5 min easy, then ${v} rounds of 30 s hard / 90 s easy, then 5 min easy. Hard = 8–9 out of 10.` } : { name: 'Easy spin (deload)', equip: 'Bike', rounds: 0, min: 20, desc: '20 min easy. You should be able to talk the whole time.' };
  if (k === 'easy') return { name: 'Easy cardio', equip: 'Bike or incline walk', rounds: 0, min: v, desc: `${v} min, easy enough to hold a conversation. It's a flush after legs, not a second workout.` };
  return { name: 'Incline walk', equip: 'Treadmill', rounds: 0, min: v, desc: `${v} min at 3.0–3.5 mph, 8–12% incline. Steady, no hand-holding the rails.` };
}
const REST = { title: 'Rest day', ses: [], ex: [] };
// Each person's own program lives in settings.prog (same shape as DAYS). The owner's original account uses DAYS + OVERRIDE.
export function planFor(ctx, d) {
  const dow = pd(d).getDay(); const prog = ctx.set.prog; const P = prog ? (prog[dow] || REST) : (OVERRIDE[d] || DAYS[dow]); const wi = weekInfo(ctx, d);
  const ses = P.ses.map(s => { const t = (!prog && dow === 6 && s.kind === 'lift' && !OVERRIDE[d]) ? ctx.set.satTime : s.time; return s.kind === 'cardio' ? { ...s, time: t, ...(s.plan ? cardioPlan(s.plan, wi) : { name: s.name || 'Cardio', equip: s.equip || 'Your choice', rounds: 0, min: +s.min || 30, desc: s.desc || `${+s.min || 30} min at a pace where you can talk but not sing.` }) } : { ...s, time: t, name: P.title }; });
  (ctx.set.study || []).forEach((st, i) => { if (+st.d === dow && st.time) ses.push({ id: 'st' + i, kind: 'study', time: st.time, min: +st.min || 45, name: 'FE study' }); });
  ses.sort((a, b) => hm(a.time) - hm(b.time));
  return { dow, title: P.title, ex: P.ex, wi, ses };
}
export function sesStatus(ctx, d, s) {
  const D = ctx.days[d] || {};
  if (s.kind === 'lift') { const L = D.lift && D.lift[s.id]; if (!L) return 'pending'; if (L.st === 'done') return 'done'; if (L.st === 'skipped') return 'skipped'; return L.ex.some(e => e.sets.some(x => x.done)) ? 'started' : 'pending'; }
  if (s.kind === 'study') { const X = D.study && D.study[s.id]; if (!X) return 'pending'; if (X.st === 'skipped') return 'skipped'; return X.done ? 'done' : 'pending'; }
  const C = D.cardio && D.cardio[s.id]; if (!C) return 'pending'; if (C.st === 'skipped') return 'skipped'; return C.done ? 'done' : 'pending';
}
export function ev(e) { const k = e.base ? e.amt / e.base : 1; const o = {}; for (const n of NUT) o[n] = e.per[n] == null ? null : e.per[n] * k; return o; }
export function totals(ctx, d) { const t = { kcal: 0, p: 0, c: 0, f: 0, fib: 0, n: 0 }; for (const e of (ctx.days[d]?.food || [])) { const v = ev(e); t.n++; for (const n of NUT) if (v[n] != null) t[n] += v[n]; } return t; }
export function water(ctx, d) { return (ctx.days[d]?.water || []).reduce((a, w) => a + w.oz, 0); }
export function sleepHrs(s) { if (!s || !s.bed || !s.wake) return null; let m = hm(s.wake) - hm(s.bed); if (m <= 0) m += 1440; return (m - (num(s.awake) || 0)) / 60; }
// Where your water total should be at minute-of-day `min`, following your milestones (scaled to your goal).
export function waterTarget(ctx, d, min) {
  const goal = ctx.set.tg.water, sc = goal / 100;
  const pts = [[hm(wakeFor(ctx, d)), 0], ...ctx.set.mil.map(([t, oz]) => [hm(t), Math.min(goal, oz * sc)])].sort((a, b) => a[0] - b[0]);
  if (min <= pts[0][0]) return 0;
  for (let i = 1; i < pts.length; i++) if (min <= pts[i][0]) { const [m0, v0] = pts[i - 1], [m1, v1] = pts[i]; return Math.round(v0 + (v1 - v0) * (min - m0) / Math.max(1, m1 - m0)); }
  return pts[pts.length - 1][1];
}
export const remTitle = r => typeof r.title === 'function' ? r.title() : r.title;
export function wakeFor(ctx, d) { const P = planFor(ctx, d); const am = P.ses.filter(s => s.kind !== 'study' && hm(s.time) < 720).map(s => hm(s.time)); if (am.length) return mhm(Math.min(...am) - 45); const we = P.dow === 0 || P.dow === 6; if (ctx.set.wake) return (we && ctx.set.wakeE) || ctx.set.wake; return P.dow === 0 ? '08:00' : P.dow === 6 ? '07:30' : '06:30'; }
export function roastLine(ctx, d, sid) { const L = ROAST[ctx.set.roast] || ROAST.mean; let h = 0; for (const ch of d + sid) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return L[h % L.length]; }

// Reminders for day d. Each has time, kind, title, body(), cond() — cond is checked when it's due.
export function reminders(ctx, d) {
  const P = planFor(ctx, d); const T = ctx.set.tg; const out = []; const wk = wakeFor(ctx, d);
  const day = () => ctx.days[d] || {};
  const add = (time, kind, title, body, cond) => out.push({ id: kind + time + (typeof title === 'function' ? '' : title), time, kind, title, body, cond });
  const first = P.ses.find(s => s.kind !== 'study');
  add(wk, 'wake', 'Wake up.', () => first ? `${first.name} at ${t12(first.time)}. Move.` : 'Up. Water first, then the day.', () => true);
  const tk = k => tracks(ctx, k);
  if (tk('weight')) add(mhm(hm(wk) + 15), 'weigh', 'Weigh in.', () => 'Bathroom, then the scale, before you eat or drink anything.', () => num(day().weight) == null);
  // Water: a check every `waterEvery` minutes from an hour after waking until the last milestone.
  // Behind pace -> it nags every slot (louder the further behind). On pace -> every other slot, a lighter nudge.
  const goal = T.water, every = Math.max(30, num(ctx.set.waterEvery) || 60), endM = hm(ctx.set.mil[ctx.set.mil.length - 1][0]);
  let k = 0;
  for (let m = Math.ceil((hm(wk) + 60) / 15) * 15; tk('water') && m <= endM; m += every, k++) {
    const t = mhm(m), nag = ctx.set.waterNag && k % 2 === 1;
    const gap = () => Math.max(0, waterTarget(ctx, d, m) - water(ctx, d));
    add(t, 'water', () => { const g = gap(); return g > 28 ? 'Dehydrated and proud of it?' : g > 12 ? "You're behind on water." : g > 4 ? 'Drink.' : 'Water check.'; },
      () => { const w = water(ctx, d), g = gap(); if (g > 4) { const sip = Math.min(32, Math.max(8, Math.ceil(g / 8) * 8)); return `It's ${t12(t)}. You're at ${f0(w)} oz, should be near ${f0(waterTarget(ctx, d, m))}. Drink ${sip} oz right now.`; } return `${f0(w)} of ${goal} oz. On pace. Keep sipping.`; },
      () => { const w = water(ctx, d); if (w >= goal) return false; return gap() > 4 || nag; });
  }
  if (tk('food')) add('12:30', 'eat', 'Eat something.', () => 'Nothing logged yet today. Lunch. Now.', () => !(day().food || []).length);
  if (tk('food') && P.ses.some(s => s.kind === 'lift' && hm(s.time) >= 900)) add('15:45', 'eat', 'Pre-workout meal.', () => 'Lifting at 5 on an empty tank is how you get weak sets. Eat.', () => !(day().food || []).some(e => e.meal === 'pre'));
  if (tk('food')) add('19:30', 'protein', 'Protein check.', () => { const g = Math.round(T.p - totals(ctx, d).p); return `${g} g short. Cottage cheese, chicken, a shake. Pick one.`; }, () => totals(ctx, d).p < T.p - 35);
  for (const s of P.ses) {
    const open = () => !['done', 'skipped'].includes(sesStatus(ctx, d, s));
    if (s.kind === 'study') {
      const line = STUDY_ROAST[(pd(d).getDate() + hm(s.time)) % STUDY_ROAST.length];
      add(mhm(hm(s.time) - 30), 'study', 'FE study in 30.', () => line, open);
      add(s.time, 'study', 'FE study. Now.', () => `${s.min} minutes. Open Claude and say "FE study" and we'll pick up where you left off.`, open);
    } else if (!s.quiet) add(mhm(hm(s.time) - 30), 'roast', `${s.name} in 30.`, () => roastLine(ctx, d, s.id), open);
  }
  for (const sp of ctx.set.supps) if (sp.on) add(sp.time, 'supps', sp.name + '.', () => 'Take it and tap it off on Today.', () => !(day().supps || {})[sp.id]);
  const nxt = addD(d, 1); const bed = mhm(hm(wakeFor(ctx, nxt)) - 480); const nf = planFor(ctx, nxt).ses.find(s => s.kind !== 'study');
  if (tk('sleep')) add(mhm(hm(bed) - 30), 'bed', 'Phone down.', () => `Lights out by ${t12(bed)} for 8 hours.${nf && hm(nf.time) < 720 ? ' ' + nf.name + ' at ' + t12(nf.time) + ' tomorrow.' : ''}`, () => true);
  if (P.dow === 0) add('10:00', 'review', 'Sunday review.', () => tk('weight') ? 'Waist measurement, then hit "Write my review" in Progress.' : 'Hit "Write my review" in Progress.', () => !day().review);
  return out.sort((a, b) => hm(a.time) - hm(b.time));
}

// What counts toward the progress wheel for one day. Each item is worth the same.
export function checklist(ctx, d) {
  const P = planFor(ctx, d), D = ctx.days[d] || {}, T = ctx.set.tg, t = totals(ctx, d), items = [];
  for (const s of P.ses) items.push({ k: s.id, label: s.kind === 'lift' ? s.name + ' lift' : s.name, done: sesStatus(ctx, d, s) === 'done' });
  const tk = k => tracks(ctx, k);
  if (tk('water')) items.push({ k: 'water', label: `Water ${T.water} oz`, done: water(ctx, d) >= T.water });
  if (tk('food')) items.push({ k: 'protein', label: `Protein ${T.p} g`, done: t.p >= T.p - 5 });
  if (tk('food')) items.push({ k: 'kcal', label: 'Calories on target', done: t.n > 0 && t.kcal <= T.kcal + 100 && t.kcal >= T.kcal * 0.75 });
  if (tk('weight')) items.push({ k: 'weigh', label: 'Weigh-in', done: num(D.weight) != null });
  if (tk('sleep')) items.push({ k: 'sleep', label: `Sleep ${Math.max(7, T.sleep - 0.5)}+ h`, done: (sleepHrs(D.sleep) || 0) >= Math.max(7, T.sleep - 0.5) });
  if (tk('steps')) items.push({ k: 'steps', label: `Steps ${f0(T.steps)}`, done: (num(D.steps) || 0) >= T.steps });
  if (tk('habit')) for (const hb of ctx.set.habits || []) if (hb.n && (hb.days || [0, 1, 2, 3, 4, 5, 6]).includes(pd(d).getDay())) items.push({ k: 'hb' + hb.id, label: hb.n, done: !!(D.habits || {})[hb.id] });
  for (const sp of ctx.set.supps) if (sp.on) items.push({ k: 'sp' + sp.id, label: sp.name, done: (D.supps || {})[sp.id] === 'taken' });
  return items;
}
