// New-user setup: the questions, and the plan Grind builds from the answers.
// Output is ordinary settings: prog (same shape as plan.js DAYS), tg targets, track list, habits, prof.
import { DOW, pd, ymd, addD, hm, mhm, t12, clone } from './plan.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => { const n = parseFloat(v); return isFinite(n) ? n : null; };
const r5 = v => Math.round(v / 5) * 5;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const CATS = [
  { k: 'lift', n: 'Lifting', d: 'A weekly program with sets, reps and rest timers' },
  { k: 'cardio', n: 'Cardio', d: 'Walks, bike, runs: sessions and minutes' },
  { k: 'food', n: 'Food', d: 'Calories and protein, with an AI food logger' },
  { k: 'water', n: 'Water', d: 'Ounces a day, with pace reminders' },
  { k: 'weight', n: 'Body weight', d: 'Morning weigh-ins and a trend line' },
  { k: 'sleep', n: 'Sleep', d: 'Hours a night and a bedtime nudge' },
  { k: 'steps', n: 'Steps', d: 'A daily step goal' },
  { k: 'habit', n: 'Your own habits', d: 'Anything else: reading, stretching, study' }
];
const GOALS = [['lose', 'Lose fat', 'Drop weight, keep your muscle'], ['muscle', 'Build muscle', 'Get bigger, accept a little fat gain'], ['recomp', 'Recomp', 'Lose some fat and build muscle slowly at the same time'], ['strength', 'Get stronger', 'Move more weight on the big lifts'], ['health', 'Feel better', 'General health, energy and consistency']];
const ACT = [['desk', 'Desk job', 'Sitting most of the day', 1.25], ['some', 'On my feet some', 'Retail, teaching, walking around', 1.4], ['all', 'On my feet all day', 'Trades, construction, warehouse', 1.55]];
const TARGET_CATS = ['lift', 'cardio', 'food', 'water', 'sleep', 'steps'];

export const newDraft = () => ({ name: '', sex: '', age: '', ft: '', inch: '', lb: '', act: 'desk', wake: '06:30', wakeE: '08:00', goal: '', pace: 1, health: false,
  cats: ['lift', 'food', 'water', 'weight'], mode: {}, lift: { days: 4, exp: 'beg', equip: 'gym', len: 60, time: '17:00' }, cpref: 'walk',
  man: { lift: { days: {} }, cardio: { n: 3, min: 30, type: 'Walk' }, food: { kcal: '', p: '', c: '', f: '' }, water: { oz: '' }, sleep: { h: '' }, steps: { n: '' } },
  habits: [{ id: 'h1', n: 'Stretch 10 min', days: [0, 1, 2, 3, 4, 5, 6] }] });
export const stepsFor = d => ['about', 'goal', 'cats', ...d.cats.filter(k => TARGET_CATS.includes(k)).map(k => 'c:' + k), ...(d.cats.includes('habit') ? ['habit'] : []), 'review'];
const body = d => { const inches = (num(d.ft) || 0) * 12 + (num(d.inch) || 0), lb = num(d.lb); return { inches, lb, kg: lb / 2.2046, cm: inches * 2.54, bmi: inches && lb ? 703 * lb / inches ** 2 : null }; };

export function check(step, d) {
  if (step === 'about') { if (!String(d.name).trim()) return 'Add your first name.'; if (!d.sex) return 'Pick male or female. It changes the calorie math.'; const a = num(d.age); if (a == null) return 'Add your age.'; if (a < 18) return 'Grind is for adults 18 and up.'; if (a > 100) return 'Check your age.'; const B = body(d); if (B.inches < 48 || B.inches > 90) return 'Check your height.'; if (!B.lb || B.lb < 80 || B.lb > 600) return 'Check your weight.'; if (!d.wake) return 'Add when you wake up.'; }
  if (step === 'goal') { if (!d.goal) return 'Pick a main goal.'; const B = body(d); if (d.goal === 'lose' && B.bmi && B.bmi < 18.5) return 'Your weight is already on the low side. Pick another goal.'; }
  if (step === 'cats' && !d.cats.length) return 'Pick at least one thing to track.';
  if (step === 'c:lift') { if (!d.lift.time) return 'Add the time you usually train.'; if (d.mode.lift === 'you' && !Object.keys(d.man.lift.days).length) return 'Pick at least one lifting day.'; }
  if (step === 'c:food' && d.mode.food === 'you' && (num(d.man.food.kcal) == null || num(d.man.food.p) == null)) return 'Add calories and protein, or let Grind set them.';
  return '';
}

/* ---------- the builder ---------- */
// slot: [compound?, full gym, dumbbells only, no equipment]
const LIB = { squat: [1, 'Hack squat or leg press', 'Goblet squat', 'Bulgarian split squat'], hinge: [1, 'Romanian deadlift', 'DB Romanian deadlift', 'Single-leg hip hinge'], hpush: [1, 'Barbell bench press', 'Flat DB press', 'Push-ups'], incl: [1, 'Incline DB press', 'Incline DB press', 'Feet-up push-ups'], vpush: [1, 'Seated DB shoulder press', 'Seated DB shoulder press', 'Pike push-ups'], hpull: [1, 'Chest-supported row', 'One-arm DB row', 'Inverted row under a sturdy table'], vpull: [1, 'Lat pulldown', 'DB pullover', 'Pull-ups or band pulldown'], lunge: [1, 'Walking lunge', 'DB reverse lunge', 'Reverse lunge'], hamc: [0, 'Seated leg curl', 'DB hamstring curl', 'Sliding leg curl'], calf: [0, 'Standing calf raise', 'DB calf raise', 'Single-leg calf raise'], lat: [0, 'Cable lateral raise', 'DB lateral raise', 'Band lateral raise'], rdelt: [0, 'Reverse pec deck', 'DB rear-delt fly', 'Prone Y raise'], fly: [0, 'Pec deck', 'DB fly', 'Wide push-ups'], bi: [0, 'EZ-bar curl', 'DB curl', 'Band curl'], tri: [0, 'Cable pushdown', 'Overhead DB extension', 'Bench dips'], core: [0, 'Cable crunch', 'Dead bug', 'Plank'] };
const DAYT = { 'Full body A': ['squat', 'hpush', 'hpull', 'lat', 'bi', 'core'], 'Full body B': ['hinge', 'vpush', 'vpull', 'lunge', 'tri', 'calf'], 'Full body C': ['squat', 'incl', 'hpull', 'hamc', 'rdelt', 'core'], 'Upper A': ['hpush', 'hpull', 'vpush', 'vpull', 'lat', 'bi', 'tri'], 'Lower A': ['squat', 'hinge', 'lunge', 'hamc', 'calf', 'core'], 'Upper B': ['incl', 'vpull', 'hpull', 'fly', 'rdelt', 'tri', 'bi'], 'Lower B': ['hinge', 'squat', 'lunge', 'hamc', 'calf', 'core'], Push: ['hpush', 'vpush', 'incl', 'lat', 'fly', 'tri'], Pull: ['vpull', 'hpull', 'rdelt', 'bi', 'core'], Legs: ['squat', 'hinge', 'lunge', 'hamc', 'calf', 'core'] };
const SPLIT = { 2: [['Full body A', 1], ['Full body B', 4]], 3: [['Full body A', 1], ['Full body B', 3], ['Full body C', 5]], 4: [['Upper A', 1], ['Lower A', 2], ['Upper B', 4], ['Lower B', 5]], 5: [['Upper A', 1], ['Lower A', 2], ['Push', 3], ['Pull', 5], ['Legs', 6]], 6: [['Push', 1], ['Pull', 2], ['Legs', 3], ['Push', 4], ['Pull', 5], ['Legs', 6]] };
const SPLITNAME = { 2: 'full body twice a week', 3: 'full body three times a week', 4: 'upper/lower', 5: 'upper/lower plus push/pull/legs', 6: 'push/pull/legs twice a week' };
const COMPOUND = /(squat|deadlift|press|row|pull-?up|pulldown|chin-?up|lunge|dip|hip thrust|clean|push-?up)/i;
const CARDIO_EQUIP = { 'Incline walk': 'Treadmill', Bike: 'Bike', 'Easy run': 'Treadmill or outside' };
const CARDIO_DESC = { 'Incline walk': m => `${m} min at 3.0–3.5 mph, 8–12% incline. Steady, no holding the rails.`, Bike: m => `${m} min, easy to moderate. You should be able to talk the whole time.`, 'Easy run': m => `${m} min at an easy, conversational pace.` };

function autoLift(d) {
  const L = d.lift, eq = { gym: 1, db: 2, bw: 3 }[L.equip] || 1, cap = { 45: 4, 60: 5, 75: 6, 90: 7 }[L.len] || 5;
  const sc = d.goal === 'strength' ? [4, 6] : d.goal === 'health' ? [8, 12] : [6, 10], sa = d.goal === 'health' ? [12, 15] : [10, 15];
  return SPLIT[L.days].map(([title, dow]) => ({ dow, title, ex: DAYT[title].slice(0, cap).map(k => {
    const c = LIB[k][0], n = LIB[k][eq];
    if (n === 'Plank') return [n, 3, 30, 45, { sec: 1 }];
    const sets = c ? (L.exp === 'beg' ? 3 : 4) + (L.exp === 'adv' && d.goal === 'strength' ? 1 : 0) : (L.exp === 'beg' ? 2 : 3);
    const [lo, hi] = c ? (L.equip === 'bw' ? [8, 15] : sc) : sa;
    return [n, sets, lo, hi, c ? { c: 1 } : {}];
  }) }));
}
function manualLift(days) {
  return Object.entries(days).map(([dow, x]) => ({ dow: +dow, title: String(x.name || '').trim() || DOW[dow] + ' lift', ex: String(x.txt || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    const m = l.match(/^(.*?)\s+(\d+)\s*[x×]\s*(\d+)(?:\s*[-–]\s*(\d+))?\s*$/i); const n = (m ? m[1] : l).slice(0, 60);
    return m ? [n, +m[2], +m[3], +(m[4] || m[3]), COMPOUND.test(n) ? { c: 1 } : {}] : [n, 3, 8, 12, COMPOUND.test(n) ? { c: 1 } : {}];
  }) }));
}
const monday = d => { const x = pd(d); return addD(d, -((x.getDay() + 6) % 7)); };

// Answers -> settings. `today` is YYYY-MM-DD on the phone.
export function buildSettings(d, today, tz) {
  const B = body(d), auto = k => d.mode[k] !== 'you', has = k => d.cats.includes(k), why = {}, notes = [];
  // Lifting
  const lifts = has('lift') ? (auto('lift') ? autoLift(d) : manualLift(d.man.lift.days)) : [];
  const ltime = d.lift.time || '17:00';
  if (has('lift') && auto('lift')) why.lift = `${d.lift.days} days a week, so ${SPLITNAME[d.lift.days]}, sized to about ${d.lift.len} minutes. Stop each set with 1–2 reps left in the tank. When you hit the top of the rep range on every set, the app tells you to add weight.`;
  // Cardio
  let cardio = [];
  if (has('cardio')) {
    const [n, min] = auto('cardio') ? ({ lose: [3, 30], recomp: [3, 25], muscle: [2, 20], strength: [2, 20], health: [4, 30] })[d.goal] : [clamp(Math.round(num(d.man.cardio.n) || 3), 1, 7), clamp(num(d.man.cardio.min) || 30, 5, 240)];
    const types = auto('cardio') ? ({ walk: ['Incline walk'], bike: ['Bike'], run: ['Easy run'], mix: ['Incline walk', 'Bike', 'Easy run'] })[d.cpref] : [String(d.man.cardio.type || 'Cardio').slice(0, 30)];
    const used = new Set(lifts.map(x => x.dow)); const order = [2, 4, 6, 0, 1, 3, 5].sort((a, b) => used.has(a) - used.has(b));
    cardio = order.slice(0, n).sort((a, b) => a - b).map((dow, i) => ({ dow, min, type: types[i % types.length], after: used.has(dow) }));
    if (auto('cardio')) why.cardio = `${n} × ${min} min at a pace where you can talk but not sing. Rest days first, so it doesn't eat into lifting.`;
  }
  const prog = {};
  for (let dow = 0; dow < 7; dow++) {
    const L = lifts.find(x => x.dow === dow), C = cardio.find(x => x.dow === dow); const ses = [];
    if (L) ses.push({ id: 'pm', kind: 'lift', time: ltime });
    if (C) ses.push({ id: 'c1', kind: 'cardio', time: L ? mhm(hm(ltime) + 75) : (has('lift') ? ltime : '17:30'), name: C.type, equip: CARDIO_EQUIP[C.type] || 'Your choice', min: C.min, desc: (CARDIO_DESC[C.type] || (m => `${m} min.`))(C.min), ...(L ? { quiet: 1 } : {}) });
    prog[dow] = { title: L ? L.title : C ? 'Cardio day' : 'Rest day', ses, ex: L ? L.ex : [] };
  }
  // Food: Mifflin-St Jeor resting burn × job and training, then the goal adjustment.
  const bmr = 10 * B.kg + 6.25 * B.cm - 5 * num(d.age) + (d.sex === 'm' ? 5 : -161);
  const fac = ACT.find(a => a[0] === d.act)[3] + 0.025 * lifts.length + 0.015 * cardio.length, tdee = bmr * fac;
  let adj = { lose: -500 * d.pace, muscle: d.lift.exp === 'beg' ? 300 : 200, recomp: -0.1 * tdee, strength: 100, health: 0 }[d.goal];
  if (adj < -0.25 * tdee) adj = -0.25 * tdee;
  const floor = d.sex === 'm' ? 1500 : 1200; let kcal = Math.round((tdee + adj) / 50) * 50; const floored = kcal < floor; if (floored) kcal = floor;
  const ref = B.bmi > 30 ? 27 * B.inches ** 2 / 703 : B.lb, pf = ['lose', 'recomp'].includes(d.goal) ? 0.9 : 0.8;
  let p = r5(ref * pf), f = r5(kcal * 0.27 / 9), c = r5(Math.max(0, kcal - p * 4 - f * 9) / 4);
  if (has('food') && !auto('food')) { const m = d.man.food; kcal = num(m.kcal); p = num(m.p); f = num(m.f) ?? r5(kcal * 0.27 / 9); c = num(m.c) ?? r5(Math.max(0, kcal - p * 4 - f * 9) / 4); }
  else why.food = `Resting burn ${Math.round(bmr)} kcal × ${fac.toFixed(2)} for your job and training = about ${Math.round(tdee)} to maintain. ${adj ? (adj < 0 ? 'Minus ' : 'Plus ') + Math.abs(Math.round(adj)) + ' for your goal. ' : ''}${floored ? `Held at ${floor}; Grind won't go lower. ` : ''}Protein ${pf} g per lb${B.bmi > 30 ? ' of a healthy reference weight' : ''}, fat about 27% of calories, carbs fill the rest.`;
  const water = has('water') && !auto('water') && num(d.man.water.oz) ? num(d.man.water.oz) : clamp(Math.round(B.lb * 0.5 / 8) * 8, 64, 136);
  if (has('water') && auto('water')) why.water = 'Half your body weight in ounces, rounded to 8 oz cups. More on hot days and training days.';
  const sleep = has('sleep') && !auto('sleep') && num(d.man.sleep.h) ? num(d.man.sleep.h) : (num(d.age) < 26 ? 8 : 7.5);
  if (has('sleep') && auto('sleep')) why.sleep = 'Recovery, hunger and mood all run on sleep. Under 7 hours, everything gets harder.';
  const steps = has('steps') && !auto('steps') && num(d.man.steps.n) ? num(d.man.steps.n) : ({ lose: 9000, recomp: 8000 }[d.goal] || 7000);
  if (has('steps') && auto('steps')) why.steps = d.act === 'all' ? 'Your job probably covers most of this already.' : 'Easy, low-stress activity that burns more than people think.';
  if (d.health) notes.push('You said you have an injury or medical condition. Check with your doctor before starting, and swap any exercise that hurts (Replace button on each exercise).');
  const src = {}; for (const k of TARGET_CATS) if (has(k)) src[k] = auto(k) ? 'auto' : 'you';
  return {
    setupDone: true, setup: clone(d), track: d.cats.slice(), prog, why, notes, src,
    prof: { name: String(d.name).trim().slice(0, 30), sex: d.sex, age: num(d.age), ht: B.inches, lb: B.lb, goal: d.goal, act: d.act, equip: has('lift') ? d.lift.equip : null, exp: d.lift.exp },
    tg: { kcal, p, c, f, fib: Math.round(kcal / 1000 * 14), water, steps, sleep },
    habits: has('habit') ? d.habits.filter(h => String(h.n).trim()).map(h => ({ id: h.id, n: String(h.n).trim().slice(0, 40), days: h.days && h.days.length ? h.days : [0, 1, 2, 3, 4, 5, 6] })) : [],
    calc: { bmr: Math.round(bmr), fac: +fac.toFixed(2), tdee: Math.round(tdee), adj: Math.round(adj) },
    wake: d.wake, wakeE: d.wakeE || d.wake, tz: tz || 'America/New_York', start: monday(today)
  };
}

/* ---------- screens ---------- */
const opt = (f, v, t, s, on, dis) => `<button class="su-opt${on ? ' on' : ''}" data-a="supick" data-f="${f}" data-v="${esc(v)}"${dis ? ' disabled' : ''}><i>${on ? '✓' : ''}</i><div><b>${t}</b>${s ? `<span>${s}</span>` : ''}</div></button>`;
const chips = (f, list, cur) => `<div class="su-chips">${list.map(([v, l]) => `<button class="su-chip${String(cur) === String(v) ? ' on' : ''}" data-a="supick" data-f="${f}" data-v="${esc(v)}">${l}</button>`).join('')}</div>`;
const inp = (f, l, v, type = 'number', ph = '') => `<label class="f">${l}<input type="${type}" ${type === 'number' ? 'inputmode="decimal"' : ''} data-su="${f}" value="${esc(v)}" placeholder="${esc(ph)}"></label>`;
const modeQ = (k, d) => { const m = d.mode[k] || 'auto'; return `<div class="su-opts">${opt('mode.' + k, 'auto', 'Build it for me', 'Grind sets it from your answers', m === 'auto')}${opt('mode.' + k, 'you', "I'll set it", 'You enter it; Grind tracks it and keeps you on it', m === 'you')}</div>`; };

export function vSetup(su, today) {
  const d = su.draft, steps = stepsFor(d), st = steps[su.step] || 'review', B = body(d);
  let h = `<div class="su-prog">${steps.map((_, i) => `<span class="${i <= su.step ? 'on' : ''}"></span>`).join('')}</div><div class="tiny mute">Step ${su.step + 1} of ${steps.length}</div>`;
  if (st === 'about') h += `<h2>About you</h2><p class="small mute" style="margin-top:-4px">This is how Grind works out your numbers.</p><section class="card"><div class="grid2">${inp('name', 'First name', d.name, 'text', 'Jake')}${inp('age', 'Age', d.age, 'number', '27')}</div>
    <div class="f" style="margin-top:12px">Sex${chips('sex', [['m', 'Male'], ['f', 'Female']], d.sex)}</div>
    <div class="grid3" style="margin-top:12px">${inp('ft', 'Height (ft)', d.ft, 'number', '5')}${inp('inch', 'Inches', d.inch, 'number', '10')}${inp('lb', 'Weight (lb)', d.lb, 'number', '205')}</div>
    <div class="f" style="margin-top:12px">Your job</div><div class="su-opts" style="margin-top:4px">${ACT.map(a => opt('act', a[0], a[1], a[2], d.act === a[0])).join('')}</div>
    <div class="grid2" style="margin-top:12px">${inp('wake', 'Wake up (weekdays)', d.wake, 'time')}${inp('wakeE', 'Wake up (weekends)', d.wakeE, 'time')}</div>
    <button class="su-opt sq${d.health ? ' on' : ''}" style="margin-top:12px" data-a="sutog" data-f="health"><i>${d.health ? '✓' : ''}</i><div><b>I have an injury or medical condition</b><span>Grind will tell you to check with a doctor and keep it in mind</span></div></button></section>`;
  if (st === 'goal') { const low = B.bmi && B.bmi < 18.5; h += `<h2>What's the main goal?</h2><p class="small mute" style="margin-top:-4px">Pick one. It drives calories, reps and cardio.</p><div class="su-opts">${GOALS.map(g => opt('goal', g[0], g[1], low && g[0] === 'lose' ? 'Not available: your weight is already on the low side' : g[2], d.goal === g[0], low && g[0] === 'lose')).join('')}</div>${d.goal === 'lose' ? `<section class="card"><h3>How fast?</h3>${chips('pace', [[0.5, '½ lb a week'], [1, '1 lb a week'], [1.5, '1½ lb a week']], d.pace)}<p class="note">Faster costs more muscle and more hunger. 1 lb a week is the sweet spot for most people.</p></section>` : ''}`; }
  if (st === 'cats') h += `<h2>What do you want to track?</h2><p class="small mute" style="margin-top:-4px">Only what you pick shows up in the app. Change it any time with Redo setup.</p><div class="su-opts">${CATS.map(c => `<button class="su-opt sq${d.cats.includes(c.k) ? ' on' : ''}" data-a="sucat" data-v="${c.k}"><i>${d.cats.includes(c.k) ? '✓' : ''}</i><div><b>${c.n}</b><span>${c.d}</span></div></button>`).join('')}</div>`;
  if (st.startsWith('c:')) {
    const k = st.slice(2), c = CATS.find(x => x.k === k), auto = d.mode[k] !== 'you';
    h += `<h2>${c.n}</h2><p class="small mute" style="margin-top:-4px">Want Grind to set this up, or do you have your own?</p>${modeQ(k, d)}<section class="card">`;
    if (k === 'lift') h += (auto ? `<div class="f">Days a week${chips('lift.days', [[2, '2'], [3, '3'], [4, '4'], [5, '5'], [6, '6']], d.lift.days)}</div><div class="f" style="margin-top:12px">Experience${chips('lift.exp', [['beg', 'New, under 1 year'], ['int', '1–3 years'], ['adv', '3+ years']], d.lift.exp)}</div><div class="f" style="margin-top:12px">Equipment${chips('lift.equip', [['gym', 'Full gym'], ['db', 'Dumbbells only'], ['bw', 'No equipment']], d.lift.equip)}</div><div class="f" style="margin-top:12px">Time per session${chips('lift.len', [[45, '45 min'], [60, '60 min'], [75, '75 min'], [90, '90 min']], d.lift.len)}</div>`
      : `<div class="f">Which days do you lift?<div class="su-chips">${DOW.map((n, i) => `<button class="su-chip${d.man.lift.days[i] ? ' on' : ''}" data-a="sulday" data-v="${i}">${n}</button>`).join('')}</div></div>${Object.keys(d.man.lift.days).sort().map(i => `<div style="margin-top:14px">${inp(`man.lift.days.${i}.name`, DOW[i] + ' workout name', d.man.lift.days[i].name, 'text', 'Push')}<label class="f" style="margin-top:8px">Exercises, one per line: name sets x reps<textarea data-su="man.lift.days.${i}.txt" placeholder="Bench press 4x6-8&#10;Shoulder press 3x8-10">${esc(d.man.lift.days[i].txt)}</textarea></label></div>`).join('')}`)
      + `<div style="margin-top:12px;max-width:220px">${inp('lift.time', 'Usual training time', d.lift.time, 'time')}</div><p class="note">Used for the reminder (and roast) 30 minutes before.</p>`;
    if (k === 'cardio') h += auto ? `<div class="f">What do you like?${chips('cpref', [['walk', 'Walking'], ['bike', 'Bike'], ['run', 'Running'], ['mix', 'Mix it up']], d.cpref)}</div><p class="note">Grind picks how often and how long from your goal.</p>` : `<div class="grid3">${inp('man.cardio.n', 'Sessions a week', d.man.cardio.n)}${inp('man.cardio.min', 'Minutes each', d.man.cardio.min)}${inp('man.cardio.type', 'Type', d.man.cardio.type, 'text', 'Walk')}</div>`;
    if (k === 'food') h += auto ? `<p class="small" style="margin:0">Grind works out calories, protein, carbs and fat from your stats, job, training and goal. You'll see the math on the last screen.</p>` : `<div class="grid2">${inp('man.food.kcal', 'Calories', d.man.food.kcal, 'number', '2200')}${inp('man.food.p', 'Protein (g)', d.man.food.p, 'number', '180')}${inp('man.food.c', 'Carbs (g), optional', d.man.food.c)}${inp('man.food.f', 'Fat (g), optional', d.man.food.f)}</div>`;
    if (k === 'water') h += auto ? `<p class="small" style="margin:0">Based on your body weight.</p>` : inp('man.water.oz', 'Ounces a day', d.man.water.oz, 'number', '100');
    if (k === 'sleep') h += auto ? `<p class="small" style="margin:0">Based on your age.</p>` : inp('man.sleep.h', 'Hours a night', d.man.sleep.h, 'number', '8');
    if (k === 'steps') h += auto ? `<p class="small" style="margin:0">Based on your goal and your job.</p>` : inp('man.steps.n', 'Steps a day', d.man.steps.n, 'number', '8000');
    h += `</section>`;
  }
  if (st === 'habit') h += `<h2>Your own habits</h2><p class="small mute" style="margin-top:-4px">Each one gets a checkbox on the days you pick, and counts toward your daily score.</p><section class="card">${d.habits.map((x, i) => `<div style="padding:8px 0;border-top:${i ? '1px solid var(--line)' : '0'}"><div class="row">${`<input type="text" data-su="habits.${i}.n" value="${esc(x.n)}" placeholder="Read 10 pages" style="flex:1" aria-label="Habit">`}<button class="x" data-a="suhrm" data-v="${i}" aria-label="Remove habit">×</button></div><div class="su-chips" style="margin-top:6px">${DOW.map((n, k) => `<button class="su-chip sm${(x.days || []).includes(k) ? ' on' : ''}" data-a="suhday" data-i="${i}" data-v="${k}">${n[0]}</button>`).join('')}</div></div>`).join('')}<button class="btn sm" style="margin-top:8px" data-a="suhadd">+ Add a habit</button></section>`;
  if (st === 'review') { const set = buildSettings(d, today); h += `<h2>Here's your plan, ${esc(d.name)}</h2><p class="small mute" style="margin-top:-4px">Built from your answers. Tap Change on anything that looks off.</p>${planView(set, true)}`; }
  h += su.err ? `<p class="su-err">${esc(su.err)}</p>` : '';
  h += `<div class="su-foot">${su.step > 0 ? '<button class="btn" data-a="suprev">Back</button>' : (su.canCancel ? '<button class="btn ghost" data-a="sucancel">Cancel</button>' : '')}<button class="btn pri" data-a="${st === 'review' ? 'sufinish' : 'sunext'}">${st === 'review' ? "Looks good. Let's go" : 'Next'}</button></div>`;
  return h;
}

// The plan, from settings. Used on the last setup screen and in Settings → My plan.
export function planView(set, edit) {
  const tr = set.track || [], src = set.src || {}, why = set.why || {}, T = set.tg;
  const ch = k => edit ? `<button class="btn sm ghost" data-a="sujump" data-v="${k}">Change</button>` : '';
  const sec = (k, t) => `<div class="su-sec"><h3>${t}</h3>${src[k] ? `<span class="su-src ${src[k]}">${src[k] === 'auto' ? 'Built by Grind' : 'Your numbers'}</span>` : ''}${ch(k)}</div>`;
  let h = (set.notes || []).map(n => `<div class="su-warn">${esc(n)}</div>`).join('');
  if (tr.includes('food')) h += `<section class="card">${sec('food', 'Food')}<div class="su-kv"><div><b>${Math.round(T.kcal).toLocaleString()}</b><span>calories</span></div><div><b>${Math.round(T.p)} g</b><span>protein</span></div><div><b>${Math.round(T.c)} g</b><span>carbs</span></div><div><b>${Math.round(T.f)} g</b><span>fat</span></div></div>${why.food ? `<p class="note">${esc(why.food)}</p>` : ''}</section>`;
  const ts = [['water', 'Water', T.water + ' oz'], ['sleep', 'Sleep', T.sleep + ' h'], ['steps', 'Steps', Math.round(T.steps).toLocaleString()]].filter(x => tr.includes(x[0]));
  if (ts.length) h += `<section class="card"><div class="su-sec"><h3>Daily targets</h3>${ch(ts[0][0])}</div><div class="su-kv">${ts.map(x => `<div><b>${x[2]}</b><span>${x[1]} · ${src[x[0]] === 'auto' ? 'by Grind' : 'yours'}</span></div>`).join('')}</div>${ts.map(x => why[x[0]] ? `<p class="note"><b>${x[1]}:</b> ${esc(why[x[0]])}</p>` : '').join('')}</section>`;
  if (tr.includes('lift') || tr.includes('cardio')) {
    const P = set.prog || {};
    h += `<section class="card">${sec(tr.includes('lift') ? 'lift' : 'cardio', 'Your week')}${[1, 2, 3, 4, 5, 6, 0].map(dow => { const D = P[dow] || { ses: [], ex: [] }; const L = D.ses.find(s => s.kind === 'lift'), C = D.ses.find(s => s.kind === 'cardio'); const parts = [L ? `<b>${esc(D.title)}</b> · ${D.ex.length} exercises · ${esc(t12(L.time))}` : '', C ? `${esc(C.name)} ${C.min} min${L ? ' after lifting' : ' · ' + esc(t12(C.time))}` : ''].filter(Boolean); return `<div class="su-wk"><b>${DOW[dow]}</b><div>${parts.join('<br>') || '<span class="mute">Rest</span>'}</div></div>`; }).join('')}
    ${why.lift ? `<p class="note">${esc(why.lift)}</p>` : ''}${why.cardio ? `<p class="note">${esc(why.cardio)}</p>` : ''}
    ${[1, 2, 3, 4, 5, 6, 0].filter(dow => P[dow] && P[dow].ex.length).map(dow => `<details><summary>${DOW[dow]} · ${esc(P[dow].title)}</summary>${P[dow].ex.map(([n, s, lo, hi, o = {}]) => `<div class="su-ex"><span>${esc(n)}</span><span class="mute">${s} × ${lo}${hi !== lo ? '–' + hi : ''}${o.sec ? ' s' : ''}</span></div>`).join('')}</details>`).join('')}
    ${tr.includes('cardio') && tr.includes('lift') && edit ? `<div class="row" style="margin-top:8px">${ch('cardio').replace('Change', 'Change cardio')}</div>` : ''}</section>`;
  }
  if (tr.includes('habit') && (set.habits || []).length) h += `<section class="card"><div class="su-sec"><h3>Habits</h3>${ch('habit')}</div>${set.habits.map(x => `<div class="su-wk" style="grid-template-columns:minmax(0,1fr) auto"><span>${esc(x.n)}</span><span class="mute">${x.days.length === 7 ? 'Every day' : x.days.map(k => DOW[k]).join(' ')}</span></div>`).join('')}</section>`;
  return h;
}

/* ---------- actions on the draft ---------- */
export function setPath(o, path, v) { const ks = path.split('.'); let x = o; for (let i = 0; i < ks.length - 1; i++) x = x[ks[i]] ?? (x[ks[i]] = {}); x[ks[ks.length - 1]] = v; }
const getPath = (o, path) => path.split('.').reduce((x, k) => x == null ? x : x[k], o);
const NUMERIC = new Set(['pace', 'lift.days', 'lift.len']);
export const SU = {
  supick(su, el) { const f = el.dataset.f, v = el.dataset.v; setPath(su.draft, f, NUMERIC.has(f) ? +v : v); },
  sutog(su, el) { setPath(su.draft, el.dataset.f, !getPath(su.draft, el.dataset.f)); },
  sucat(su, el) { const c = su.draft.cats, k = el.dataset.v; su.draft.cats = c.includes(k) ? c.filter(x => x !== k) : CATS.map(x => x.k).filter(x => x === k || c.includes(x)); },
  sulday(su, el) { const D = su.draft.man.lift.days, i = el.dataset.v; if (D[i]) delete D[i]; else D[i] = { name: '', txt: '' }; },
  suhadd(su) { su.draft.habits.push({ id: 'h' + Math.random().toString(36).slice(2, 7), n: '', days: [0, 1, 2, 3, 4, 5, 6] }); },
  suhrm(su, el) { su.draft.habits.splice(+el.dataset.v, 1); },
  suhday(su, el) { const x = su.draft.habits[+el.dataset.i], k = +el.dataset.v; x.days = (x.days || []).includes(k) ? x.days.filter(y => y !== k) : [...(x.days || []), k].sort(); },
  sujump(su, el) { const k = el.dataset.v, s = stepsFor(su.draft); const i = s.indexOf(k === 'habit' ? 'habit' : 'c:' + k); su.step = i >= 0 ? i : 0; }
};
