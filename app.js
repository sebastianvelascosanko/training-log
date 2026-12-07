'use strict';
/* Training Log: an offline workout tracker that syncs Markdown notes to Google Drive for Obsidian.
   Everything is stored on the phone (localStorage) first; Drive is a copy for Obsidian and backup. */

const VERSION = '1.3.4';
const STORE_KEY = 'trainingLog.v1';
const TOKEN_KEY = 'trainingLog.token';
const AUTH_TRY_KEY = 'trainingLog.authTry';
const VIEW_KEY = 'trainingLog.view';
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const FOLDER_MIME = 'application/vnd.google-apps.folder';

/* ============================== utils ============================== */
const $ = (sel, root = document) => root.querySelector(sel);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (v) => { if (v === '' || v == null) return null; const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const fmtN = (n) => (n == null ? '' : String(round(n, 2)));
const fmtInt = (n) => Math.round(n).toLocaleString();
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseYmd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const fmtDur = (mins) => (mins >= 60 ? `${Math.floor(mins / 60)}h ${pad(mins % 60)}m` : `${mins} min`);
const fmtDay = (ts) => new Date(ts).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const fmtDayLong = (ts) => new Date(ts).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const fmtClock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return h ? `${h}:${pad(m)}:${pad(x)}` : `${m}:${pad(x)}`; };
const fmtSec = (sec) => `${Math.floor(sec / 60)}:${pad(sec % 60)}`;
const clone = (o) => JSON.parse(JSON.stringify(o));
const byName = (a, b) => a.name.localeCompare(b.name);
const e1rm = (kg, reps) => (!kg || !reps ? 0 : reps === 1 ? kg : kg * (1 + reps / 30));

/* ============================== constants ============================== */
/* Names of the starter exercises older versions shipped with; only used to clean them up once. */
const OLD_PRESETS = [
  ['Bench Press', 'Chest', 'Barbell', 180], ['Incline Dumbbell Press', 'Chest', 'Dumbbell', 120], ['Dumbbell Fly', 'Chest', 'Dumbbell', 90],
  ['Cable Crossover', 'Chest', 'Cable', 90], ['Push-up', 'Chest', 'Bodyweight', 90], ['Dips', 'Triceps', 'Bodyweight', 120],
  ['Deadlift', 'Back', 'Barbell', 180], ['Pull-up', 'Back', 'Bodyweight', 120], ['Chin-up', 'Back', 'Bodyweight', 120],
  ['Barbell Row', 'Back', 'Barbell', 150], ['Dumbbell Row', 'Back', 'Dumbbell', 90], ['Lat Pulldown', 'Back', 'Cable', 90],
  ['Seated Cable Row', 'Back', 'Cable', 90], ['Face Pull', 'Shoulders', 'Cable', 60], ['Overhead Press', 'Shoulders', 'Barbell', 150],
  ['Seated Dumbbell Press', 'Shoulders', 'Dumbbell', 120], ['Lateral Raise', 'Shoulders', 'Dumbbell', 60], ['Rear Delt Fly', 'Shoulders', 'Dumbbell', 60],
  ['Barbell Curl', 'Biceps', 'Barbell', 60], ['Dumbbell Curl', 'Biceps', 'Dumbbell', 60], ['Hammer Curl', 'Biceps', 'Dumbbell', 60],
  ['Cable Curl', 'Biceps', 'Cable', 60], ['Triceps Pushdown', 'Triceps', 'Cable', 60], ['Overhead Triceps Extension', 'Triceps', 'Cable', 60],
  ['Skull Crusher', 'Triceps', 'Barbell', 90], ['Back Squat', 'Quads', 'Barbell', 180], ['Front Squat', 'Quads', 'Barbell', 180],
  ['Leg Press', 'Quads', 'Machine', 120], ['Bulgarian Split Squat', 'Quads', 'Dumbbell', 90], ['Leg Extension', 'Quads', 'Machine', 60],
  ['Walking Lunge', 'Quads', 'Dumbbell', 90], ['Romanian Deadlift', 'Hamstrings', 'Barbell', 150], ['Lying Leg Curl', 'Hamstrings', 'Machine', 60],
  ['Seated Leg Curl', 'Hamstrings', 'Machine', 60], ['Hip Thrust', 'Glutes', 'Barbell', 120], ['Cable Kickback', 'Glutes', 'Cable', 60],
  ['Standing Calf Raise', 'Calves', 'Machine', 60], ['Seated Calf Raise', 'Calves', 'Machine', 60], ['Plank', 'Core', 'Bodyweight', 60],
  ['Hanging Leg Raise', 'Core', 'Bodyweight', 60], ['Cable Crunch', 'Core', 'Cable', 60], ['Ab Wheel Rollout', 'Core', 'Bodyweight', 60],
];

function defaultState() {
  return {
    v: 1,
    settings: { clientId: '', folderName: 'Training', sound: true, wakeLock: true, autoSync: true, timerSec: 90, timerOpen: true, graphRange: '3m' },
    exercises: [],
    routines: [],
    workouts: [], body: [], active: null, timer: null,
    drive: { email: null, rootId: null, folders: {}, backupId: null, dashboardId: null, exFiles: {}, dayFiles: {}, lastSync: null, needsInteractive: false },
    dirtyEx: [], dirtyDays: [], daysV: 1, presetsV: 1, trash: [], pendingSync: false,
  };
}

/* ============================== state ============================== */
function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const s = JSON.parse(raw);
      const d = defaultState();
      return { ...d, daysV: 0, presetsV: 0, ...s, settings: { ...d.settings, ...s.settings }, drive: { ...d.drive, ...s.drive } };
    }
  } catch (e) { console.error(e); }
  return defaultState();
}
let S = load();
let saveTimer = null;
function save() {
  clearTimeout(saveTimer); saveTimer = null;
  try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch (e) { toast('Could not save. Is storage full?'); }
}
function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(save, 400); }
window.addEventListener('pagehide', () => { if (saveTimer) save(); });

/* ============================== domain helpers ============================== */
const exById = (id) => S.exercises.find((e) => e.id === id);
const exName = (id) => exById(id)?.name || 'Unknown exercise';
const SET_TYPES = { W: 'Warm-up', N: 'Working', D: 'Drop set', F: 'To failure' };
const setClass = (t) => (t === 'F' ? 'N' : t);
const mkSet = (type = 'N') => ({ id: uid(), type, kg: '', reps: '', time: '', dist: '', notes: '', done: false });
/* What an exercise records per set. */
const EX_TYPES = {
  wr: { label: 'Weight × reps', f: ['kg', 'reps'] },
  wt: { label: 'Weight × time', f: ['kg', 'time'] },
  wd: { label: 'Weight × distance', f: ['kg', 'dist'] },
  r: { label: 'Reps', f: ['reps'] },
  t: { label: 'Time', f: ['time'] },
  n: { label: 'Notes', f: [] },
};
const FIELDS = {
  kg: { ph: 'kg', mode: 'decimal', aria: 'Weight in kg' },
  reps: { ph: 'reps', mode: 'numeric', aria: 'Reps' },
  time: { ph: 'm.ss', h: 'time', mode: 'decimal', aria: 'Time, minutes dot seconds' },
  dist: { ph: 'm', h: 'metres', mode: 'decimal', aria: 'Distance in metres' },
};
const exType = (id) => (EX_TYPES[exById(id)?.type] ? exById(id).type : 'wr');
/* Time is typed as 1:30, 1.30 or 90 (seconds). Returns seconds or null. */
function parseTime(v) {
  const t = String(v ?? '').trim();
  if (!t) return null;
  const m = t.match(/^(\d+)[:.,](\d{1,2})$/);
  if (m) return +m[1] * 60 + (m[2].length === 1 ? +m[2] * 10 : +m[2]);
  return /^\d+$/.test(t) ? +t : null;
}
const fmtTime = (sec) => (sec == null ? '' : `${Math.floor(sec / 60)}:${pad(sec % 60)}`);
const fieldVal = (s, f) => (f === 'time' ? parseTime(s.time) : num(s[f]));
/* A set counts as done once every field of its exercise type is filled in (0 kg is fine for bodyweight). */
const isFilled = (s, t = 'wr') => (t === 'n' ? !!s.notes?.trim() : EX_TYPES[t].f.every((f) => fieldVal(s, f) != null));

function setLabels(sets) {
  let n = 0;
  return sets.map((s) => (s.type === 'W' ? 'W' : s.type === 'D' ? 'D' : (n++, s.type === 'F' ? 'F' : String(n))));
}
function setStr(s, et = 'wr') {
  const kg = num(s.kg), reps = num(s.reps), sec = parseTime(s.time), m = num(s.dist);
  const kgS = kg != null ? `${fmtN(kg)} kg` : '';
  let t;
  if (et === 'wt') t = [kgS, sec != null ? fmtTime(sec) : ''].filter(Boolean).join(' · ') || '—';
  else if (et === 'wd') t = [kgS, m != null ? `${fmtN(m)} m` : ''].filter(Boolean).join(' · ') || '—';
  else if (et === 'r') t = reps != null ? `${fmtN(reps)} reps` : '—';
  else if (et === 't') t = sec != null ? fmtTime(sec) : '—';
  else if (et === 'n') t = s.notes?.trim() ? s.notes.trim().slice(0, 40) : '—';
  else t = kg != null && reps != null ? `${fmtN(kg)}×${fmtN(reps)}` : reps != null ? `${fmtN(reps)} reps` : kg != null ? `${fmtN(kg)} kg` : '—';
  if (s.type === 'D') t += ' drop';
  if (s.type === 'F') t += ' fail';
  return t;
}
function wStats(w) {
  let sets = 0, working = 0, volume = 0, total = 0;
  for (const g of w.groups) for (const it of g.items) for (const s of it.sets) {
    total++;
    if (!s.done) continue;
    sets++;
    if (s.type !== 'W') { working++; volume += (num(s.kg) || 0) * (num(s.reps) || 0); }
  }
  const mins = Math.max(0, Math.round(((w.end || Date.now()) - w.start) / 60000));
  return { sets, working, volume, mins, total };
}
const allItems = (w) => w.groups.flatMap((g) => g.items);
const exIdsOf = (w) => [...new Set(allItems(w).map((it) => it.exId))];

/* Most recent finished session of an exercise that started before `beforeTs`. */
function previousFor(exId, beforeTs = Infinity) {
  let best = null;
  for (const w of S.workouts) {
    if (w.start >= beforeTs || (best && w.start <= best.w.start)) continue;
    const it = allItems(w).find((i) => i.exId === exId && i.sets.some((s) => s.done));
    if (it) best = { w, it };
  }
  return best;
}
/* The matching set from last time: same kind (warm-up / working / drop), same position. */
function prevSetFor(prevSets, sets, idx) {
  const cls = setClass(sets[idx].type);
  const k = sets.slice(0, idx).filter((s) => setClass(s.type) === cls).length;
  return prevSets.filter((s) => s.done && setClass(s.type) === cls)[k] || null;
}
function exHistory(exId) {
  const out = [];
  for (const w of S.workouts) for (const it of allItems(w)) if (it.exId === exId && it.sets.some((s) => s.done)) out.push({ w, it });
  return out.sort((a, b) => b.w.start - a.w.start);
}
const isBW = (exId) => exById(exId)?.equipment === 'Bodyweight';
function bestSetOf(sets) {
  let best = null;
  for (const s of sets) {
    if (!s.done || s.type === 'W') continue;
    const v = e1rm(num(s.kg), num(s.reps));
    if (!best || v > best.v) best = { s, v };
  }
  return best;
}
function recentExIds(n) {
  const ids = [];
  for (const w of [...S.workouts].sort((a, b) => b.start - a.start)) {
    for (const id of exIdsOf(w)) if (!ids.includes(id)) ids.push(id);
    if (ids.length >= n) break;
  }
  return ids.slice(0, n);
}
const latestWorkout = () => S.workouts.reduce((a, w) => (!a || w.start > a.start ? w : a), null);
function latestBodyweight() {
  const b = S.body.filter((x) => x.weight != null).sort((a, c) => c.date.localeCompare(a.date))[0];
  return b ? b.weight : null;
}
function weekStart() { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); }
function markExDirty(ids) { for (const id of ids) if (!S.dirtyEx.includes(id)) S.dirtyEx.push(id); }
/* Day notes: one per date, holding that day's check-in and its workouts. Pass a date string or a timestamp. */
const dayKey = (d) => (typeof d === 'string' ? d : ymd(new Date(d)));
function markDay(...days) { for (const d of days) { const k = dayKey(d); if (!S.dirtyDays.includes(k)) S.dirtyDays.push(k); } }
const workoutsOn = (date) => S.workouts.filter((w) => ymd(new Date(w.start)) === date).sort((a, b) => a.start - b.start);
const dayNoteName = (date) => `${date} Training Day`;

function makeItem(exId, tpl) {
  let sets;
  if (tpl) {
    sets = [...Array(tpl.warmup || 0)].map(() => mkSet('W')).concat([...Array(tpl.working || 0)].map(() => mkSet('N')));
  } else {
    const prev = previousFor(exId);
    sets = prev ? prev.it.sets.filter((s) => s.done).map((s) => mkSet(s.type)) : [mkSet('N'), mkSet('N'), mkSet('N')];
  }
  return { id: uid(), exId, notes: '', plan: tpl?.notes || '', target: tpl?.reps || '', sets: sets.length ? sets : [mkSet('N')] };
}
function newWorkout(r) {
  const w = { id: uid(), name: r ? r.name : 'Workout', routineId: r?.id || null, start: Date.now(), end: null, notes: '', groups: [] };
  if (r) {
    w.groups = r.groups
      .map((g) => ({ id: uid(), items: g.items.filter((i) => exById(i.exId)).map((i) => makeItem(i.exId, i)) }))
      .filter((g) => g.items.length);
  }
  return w;
}
function upsertBody(date, vals, replace = false) {
  let b = S.body.find((x) => x.date === date);
  if (!b) { b = { id: uid(), date, weight: null, energy: null, notes: '' }; S.body.push(b); }
  for (const k of ['weight', 'energy', 'notes']) {
    if (vals[k] === undefined) continue;
    if (replace || (vals[k] !== null && vals[k] !== '')) b[k] = vals[k];
  }
  b.dirty = true;
  markDay(date);
  return b;
}
const noteSafe = (name) => String(name).replace(/[\\/:*?"<>|#^[\]]/g, '-').replace(/\s+/g, ' ').trim() || 'Untitled';
function uniqueNoteName(w) {
  const base = `${ymd(new Date(w.start))} ${noteSafe(w.name)}`;
  const taken = new Set(S.workouts.filter((x) => x.id !== w.id).map((x) => x.noteName));
  let name = base, i = 2;
  while (taken.has(name)) name = `${base} (${i++})`;
  return name;
}
const unsyncedCount = () => S.workouts.filter((w) => w.dirty).length + S.dirtyDays.length + S.trash.length;

/* ============================== icons ============================== */
const SVG = (d, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const IC = {
  back: SVG('<path d="M15 5l-7 7 7 7"/>'),
  chev: SVG('<path d="M9 5l7 7-7 7"/>', 'chev'),
  edit: SVG('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>', 'sm'),
  timer: SVG('<circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.5 2M9.5 2.5h5M12 2.5V6"/>'),
  check: SVG('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  up: SVG('<path d="M12 19V5M6 11l6-6 6 6"/>', 'sm'),
  down: SVG('<path d="M12 5v14M6 13l6 6 6-6"/>', 'sm'),
  close: SVG('<path d="M6 6l12 12M18 6L6 18"/>', 'sm'),
  trophy: SVG('<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7M10 17h4"/>', 'sm'),
  trend: SVG('<path d="M4 16l5-5 4 4 7-7M14 8h6v6"/>', 'sm'),
  link: SVG('<path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1"/>', 'sm'),
  plus: SVG('<path d="M12 5v14M5 12h14"/>'),
  play: SVG('<path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke-linejoin="round"/>'),
  pause: SVG('<path d="M8 5v14M16 5v14" stroke-width="3"/>'),
  reset: SVG('<path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5"/>'),
  bolt: SVG('<path d="M13 3L5 13.5h6L10 21l8-10.5h-6z"/>', 'sm'),
  scale: SVG('<rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="M8.5 9.5a5 5 0 0 1 7 0L13 12"/>', 'sm'),
  sets: SVG('<path d="M6.5 7v10M3.5 9.5v5M17.5 7v10M20.5 9.5v5M6.5 12h11"/>', 'sm'),
  weight: SVG('<path d="M7 9h10l2.5 11h-15z"/><circle cx="12" cy="6" r="2.5"/>', 'sm'),
  clock: SVG('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>', 'sm'),
  cal: SVG('<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>', 'sm'),
  hist: SVG('<path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5M12 8v4l3 2"/>', 'sm'),
  note: SVG('<path d="M5 19h14M5 15l9.5-9.5 3 3L8 18H5z"/>', 'sm'),
  list: SVG('<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>', 'sm'),
  swap: SVG('<path d="M7 4L3 8l4 4M3 8h14M17 12l4 4-4 4M21 16H7"/>', 'sm'),
  chart: SVG('<path d="M4 19h16M7 15v-4M12 15V7M17 15v-6"/>', 'sm'),
  share: SVG('<path d="M12 3v12M7.5 7.5L12 3l4.5 4.5M5 13v6.5h14V13"/>'),
  save: SVG('<path d="M6 3.5h12v17l-6-4.5-6 4.5z"/>'),
  cloud: SVG('<path d="M7 18.5a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 18 10.5a4 4 0 0 1-.5 8z"/>', 'sm'),
  dots: SVG('<circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none"/>'),
  trash: SVG('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
};

/* ============================== UI infrastructure ============================== */
let view = { name: 'train' };
let editing = null;   // copy of a past workout being edited
let rEdit = null;     // copy of a routine being edited
let exSearch = '';
let syncing = false;
let authProblem = null;

/* ---------- motion: short, ease-out, only in response to a touch ---------- */
const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)';
const EASE_DRAWER = 'cubic-bezier(0.32, 0.72, 0, 1)';
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const TAB_ORDER = ['train', 'history', 'body', 'exercises', 'settings'];
const DEPTH = { workout: 1, routine: 1, logcal: 1, bodycal: 1, detail: 2 };
/* Slide the new page in: tabs from the side they sit on, pages you open from the right, back from the left. */
function slideIn(from, to) {
  if (from === to) return;
  const ft = TAB_OF[from] || 'train', tt = TAB_OF[to] || 'train';
  const dx = ft !== tt ? Math.sign(TAB_ORDER.indexOf(tt) - TAB_ORDER.indexOf(ft)) * 18
    : Math.sign((DEPTH[to] || 0) - (DEPTH[from] || 0)) * 28;
  const frames = reduceMotion() || !dx ? [{ opacity: 0 }, { opacity: 1 }]
    : [{ transform: `translateX(${dx}px)`, opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }];
  $('#app').animate(frames, { duration: ft !== tt ? 180 : 240, easing: EASE_OUT });
}
/* Wrap a row so it can be swiped left to delete. `inner` must carry class "swipe-body". */
const swipeWrap = (kind, id, inner, attrs = '') => `<div class="swipe" data-del="${kind}" data-del-id="${id}" ${attrs}><div class="swipe-del" aria-hidden="true">${IC.trash}</div>${inner}</div>`;
/* A freshly added row eases in (fade + small drop). */
function enterAnim(el) {
  if (!el) return;
  el.animate(reduceMotion() ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 200, easing: EASE_OUT });
}
function go(name, params = {}) { const from = view.name; view = { name, ...params }; render(); window.scrollTo(0, 0); slideIn(from, name); }
function render() {
  const fn = VIEWS[view.name] || VIEWS.train;
  $('#app').innerHTML = fn();
  document.querySelectorAll('#app .set-note, #app .ri-notes, #app .wk-notes').forEach((t) => { if (t.value) autoGrow(t); });
  renderTabs();
  renderTimer();
}
const rerender = render;

const ICON = {
  train: '<path d="M6 7v10M3 9.5v5M18 7v10M21 9.5v5M6 12h12"/>',
  history: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  exercises: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
  body: '<path d="M3 12h4l2.5-6 4 12 2.5-6H21"/>',
  settings: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
};
const TAB_OF = { train: 'train', workout: 'train', routine: 'train', history: 'history', detail: 'history', logcal: 'history', bodycal: 'body', exercises: 'exercises', body: 'body', settings: 'settings' };
function renderTabs() {
  const cur = TAB_OF[view.name] || 'train';
  const pending = unsyncedCount() > 0 && S.settings.clientId;
  const tabs = [['train', 'Lift'], ['history', 'Log'], ['body', 'Body'], ['exercises', 'Exercises'], ['settings', 'Settings']];
  $('#tabs').innerHTML = tabs.map(([k, l]) => `
    <button data-act="tab" data-tab="${k}" class="${cur === k ? 'on' : ''}" aria-label="${l}">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg>
      ${k === 'settings' && pending ? '<i class="dot"></i>' : ''}
    </button>`).join('') + '<i class="tab-ind" aria-hidden="true"></i>';
  // the indicator starts under the previous tab and slides to the new one
  const idx = tabs.findIndex(([k]) => k === cur), ind = $('#tabs .tab-ind');
  if (lastTabIdx != null && lastTabIdx !== idx && !reduceMotion()) {
    ind.style.transform = `translateX(${lastTabIdx * 100}%)`;
    void ind.offsetWidth;
    ind.style.transition = `transform 240ms ${EASE_OUT}`;
  }
  ind.style.transform = `translateX(${idx * 100}%)`;
  lastTabIdx = idx;
}
let lastTabIdx = null;

const modals = [];
function openModal(html, { tall = false, onClose } = {}) {
  const ov = document.createElement('div');
  ov.className = 'overlay';
  ov.innerHTML = `<div class="sheet ${tall ? 'tall' : ''}" role="dialog" aria-modal="true"><button class="sheet-x" aria-label="Close">${IC.close}</button>${html}</div>`;
  ov.addEventListener('click', (e) => { if (e.target === ov || e.target.closest('.sheet-x')) closeModal(); });
  $('#modal-root').appendChild(ov);
  modals.push({ ov, onClose });
  return ov.firstElementChild;
}
function closeModal(result) {
  const m = modals.pop();
  if (!m) return;
  const { ov } = m;
  ov.style.pointerEvents = 'none';
  if (reduceMotion()) ov.remove();
  else {
    // leave the way it came in: down and out, backdrop fades
    ov.firstElementChild?.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(100%)' }], { duration: 200, easing: EASE_OUT, fill: 'forwards' });
    ov.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: EASE_OUT, fill: 'forwards' }).finished.then(() => ov.remove(), () => ov.remove());
  }
  m.onClose?.(result);
  reanchorSoon(260);   // a sheet with a text field may just have closed the keyboard
}
function actionSheet(title, actions) {
  const sheet = openModal(`${title ? `<h3>${esc(title)}</h3>` : ''}<div class="sheet-actions">
    ${actions.filter(Boolean).map((a, i) => `<button class="btn ${a.danger ? 'danger' : ''} ${a.on ? 'primary' : ''}" data-i="${i}">${a.icon ? IC[a.icon] : ''}${esc(a.label)}</button>`).join('')}</div>`);
  const list = actions.filter(Boolean);
  sheet.addEventListener('click', (e) => {
    const b = e.target.closest('[data-i]');
    if (!b) return;
    closeModal();
    if (b.dataset.i !== 'cancel') list[+b.dataset.i].fn();
  });
}
function confirmBox(msg, ok = 'OK', danger = false) {
  return new Promise((res) => {
    const sheet = openModal(`<h3>${esc(msg)}</h3><div class="stack mt">
      <button class="btn lg block ${danger ? 'danger' : 'primary'}" data-m="ok">${esc(ok)}</button>
      <button class="btn block" data-m="no">Cancel</button></div>`, { onClose: (r) => res(!!r) });
    sheet.addEventListener('click', (e) => { const b = e.target.closest('[data-m]'); if (b) closeModal(b.dataset.m === 'ok'); });
  });
}
function promptBox(title, value = '', placeholder = '') {
  return new Promise((res) => {
    const sheet = openModal(`<h3>${esc(title)}</h3>
      <input class="input" data-k="v" value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off">
      <div class="stack mt"><button class="btn primary lg block" data-m="ok">Save</button></div>`, { onClose: (r) => res(r ?? null) });
    const input = sheet.querySelector('[data-k=v]');
    sheet.addEventListener('click', (e) => { if (e.target.closest('[data-m=ok]')) closeModal(input.value.trim()); });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') closeModal(input.value.trim()); });
  });
}
let toastT;
let toastAction = null;
function toast(msg, ms = 2400, action = null) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>${action ? `<button class="toast-btn">${esc(action.label)}</button>` : ''}`;
  toastAction = action?.fn || null;
  if (t.hidden) { t.hidden = false; void t.offsetWidth; }
  t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(hideToast, ms);
}
function hideToast() { $('#toast').classList.remove('show'); toastAction = null; }
document.addEventListener('click', (e) => {
  if (!e.target.closest('.toast-btn') || !toastAction) return;
  const fn = toastAction; hideToast(); fn();
});

/* Bodyweight check-in (Body tab only). */
function checkInSheet({ title, ok, energy = null, weight = null, notes = null, date = null, del = false }) {
  return new Promise((res) => {
    let e = energy;
    const last = latestBodyweight();
    const sheet = openModal(`<h3>${esc(title)}</h3>
      ${date !== null ? `<label class="icon-field">${IC.cal}<input class="input" type="date" data-k="date" value="${esc(date)}" aria-label="Date"></label>` : ''}
      <label class="icon-field mt">${IC.scale}<input class="input grow" data-k="weight" inputmode="decimal" value="${weight != null ? esc(weight) : ''}" placeholder="${last != null ? `${fmtN(last)} kg` : 'kg'}" aria-label="Bodyweight in kg"></label>
      ${notes !== null ? `<label class="icon-field mt">${IC.note}<textarea class="input grow" data-k="notes" placeholder="Notes" aria-label="Notes">${esc(notes)}</textarea></label>` : ''}
      <div class="row mt"><button class="btn primary lg grow" data-m="ok" aria-label="${esc(ok)}">${/^start/i.test(ok) ? IC.play : IC.check}</button>
      ${del ? `<button class="btn danger lg icon-only" data-m="del" aria-label="Delete entry">${IC.trash}</button>` : ''}</div>`, { onClose: (r) => res(r ?? null) });
    sheet.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-m]');
      if (!b) return;
      if (b.dataset.m === 'e') {
        const v = +b.dataset.v; e = e === v ? null : v;
        sheet.querySelectorAll('[data-m=e]').forEach((x) => x.classList.toggle('on', +x.dataset.v === e));
      } else if (b.dataset.m === 'ok') {
        closeModal({
          energy: e,
          weight: num(sheet.querySelector('[data-k=weight]').value),
          notes: sheet.querySelector('[data-k=notes]')?.value ?? null,
          date: sheet.querySelector('[data-k=date]')?.value ?? null,
        });
      } else if (b.dataset.m === 'del') closeModal({ delete: true });
    });
  });
}

/* Line chart for bodyweight / estimated 1RM. points: [{label, y}] in time order. */
function lineChart(points, unit = 'kg') {
  if (points.length < 2) return '';
  const W = 340, H = 130, L = 34, R = 8, T = 10, B = 20;
  const ys = points.map((p) => p.y);
  let lo = Math.min(...ys), hi = Math.max(...ys);
  if (hi - lo < 1) { lo -= 0.5; hi += 0.5; }
  const pd = (hi - lo) * 0.12; lo -= pd; hi += pd;
  const x = (i) => L + (i / (points.length - 1)) * (W - L - R);
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.y).toFixed(1)}`).join('');
  const area = `${d}L${x(points.length - 1).toFixed(1)},${H - B}L${L},${H - B}Z`;
  const last = points[points.length - 1];
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Trend, latest ${fmtN(last.y)} ${unit}">
    <defs><linearGradient id="g" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#4e6290" stop-opacity=".45"/><stop offset="1" stop-color="#4e6290" stop-opacity="0"/></linearGradient></defs>
    <line x1="${L}" x2="${W - R}" y1="${y(hi - pd)}" y2="${y(hi - pd)}" stroke="#2a2a2a" stroke-dasharray="3 4"/>
    <line x1="${L}" x2="${W - R}" y1="${y(lo + pd)}" y2="${y(lo + pd)}" stroke="#2a2a2a" stroke-dasharray="3 4"/>
    <text x="${L - 6}" y="${y(hi - pd) + 4}" text-anchor="end">${fmtN(round(hi - pd))}</text>
    <text x="${L - 6}" y="${y(lo + pd) + 4}" text-anchor="end">${fmtN(round(lo + pd))}</text>
    <path class="ar" d="${area}"/><path class="ln" d="${d}"/>
    <circle class="pt" cx="${x(points.length - 1)}" cy="${y(last.y)}" r="4"/>
    <text x="${L}" y="${H - 4}">${esc(points[0].label)}</text>
    <text x="${W - R}" y="${H - 4}" text-anchor="end">${esc(last.label)}</text>
  </svg>`;
}

/* Bodyweight over time, x spaced by date. */
const RANGES = [['1m', '1M', 1], ['3m', '3M', 3], ['6m', '6M', 6], ['1y', '1Y', 12], ['all', 'All', 0]];
function weightGraph() {
  const r = RANGES.find((x) => x[0] === S.settings.graphRange) || RANGES[1];
  const all = S.body.filter((b) => b.weight != null).map((b) => ({ t: parseYmd(b.date).getTime(), y: b.weight })).sort((a, b) => a.t - b.t);
  let from = all[0]?.t ?? Date.now();
  if (r[2]) { const d = new Date(); d.setHours(0, 0, 0, 0); d.setMonth(d.getMonth() - r[2]); from = d.getTime(); }
  const pts = all.filter((p) => p.t >= from);
  const chips = `<div class="seg mt">${RANGES.map(([k, l]) => `<button class="${k === r[0] ? 'on' : ''}" data-act="graph-range" data-r="${k}">${l}</button>`).join('')}</div>`;
  if (pts.length < 2) return `${chips}<div class="card mt graph-empty">${IC.chart}</div>`;
  const first = pts[0].y, last = pts[pts.length - 1].y, diff = round(last - first, 1);
  const ys = pts.map((p) => p.y);
  const stats = `<div class="stat-grid mt">
    ${statI('scale', fmtN(last), 'kg', 'Latest')}
    <div class="stat" aria-label="Change"><div class="k">${IC.trend}</div><div class="v ${diff > 0 ? 'up' : diff < 0 ? 'down' : ''}">${diff > 0 ? '+' : ''}${fmtN(diff)}<small>kg</small></div></div>
    <div class="stat" aria-label="Lowest and highest"><div class="k">${IC.down}${IC.up}</div><div class="v sm">${fmtN(Math.min(...ys))}–${fmtN(Math.max(...ys))}</div></div>
  </div>`;
  return `${chips}${stats}<div class="card mt">${timeChart(pts, r[2] ? from : pts[0].t, Date.now())}</div>`;
}
function timeChart(pts, t0, t1) {
  const W = 340, H = 180, L = 36, R = 10, T = 12, B = 24;
  if (t1 <= t0) t1 = t0 + 86400000;
  const ys = pts.map((p) => p.y);
  let lo = Math.min(...ys), hi = Math.max(...ys);
  if (hi - lo < 1) { lo -= 0.5; hi += 0.5; }
  const pd = (hi - lo) * 0.15; lo -= pd; hi += pd;
  const x = (t) => L + ((t - t0) / (t1 - t0)) * (W - L - R);
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.y).toFixed(1)}`).join('');
  const area = `${d}L${x(pts[pts.length - 1].t).toFixed(1)},${H - B}L${x(pts[0].t).toFixed(1)},${H - B}Z`;
  const grid = [0, 0.5, 1].map((f) => { const v = lo + pd + f * (hi - lo - 2 * pd); return `<line x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="#2a2a2a" stroke-dasharray="3 4"/><text x="${L - 6}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${fmtN(round(v, 1))}</text>`; }).join('');
  const span = t1 - t0;
  const lbl = (t) => new Date(t).toLocaleDateString(undefined, span > 400 * 86400000 ? { month: 'short', year: '2-digit' } : { day: 'numeric', month: 'short' });
  const xl = [t0, t0 + span / 2, t1].map((t, i) => `<text x="${x(t).toFixed(1)}" y="${H - 6}" text-anchor="${['start', 'middle', 'end'][i]}">${esc(lbl(t))}</text>`).join('');
  const dots = pts.length <= 60 ? pts.map((p) => `<circle cx="${x(p.t).toFixed(1)}" cy="${y(p.y).toFixed(1)}" r="1.8" fill="#a3b4d9" opacity=".55"/>`).join('') : '';
  const lp = pts[pts.length - 1];
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Bodyweight, latest ${fmtN(lp.y)} kg">
    <defs><linearGradient id="gw" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#4e6290" stop-opacity=".45"/><stop offset="1" stop-color="#4e6290" stop-opacity="0"/></linearGradient></defs>
    ${grid}<path d="${area}" fill="url(#gw)"/><path class="ln" d="${d}"/>${dots}
    <circle class="pt" cx="${x(lp.t).toFixed(1)}" cy="${y(lp.y).toFixed(1)}" r="4.5"/>${xl}
  </svg>`;
}

function syncBanner() {
  if (!S.settings.clientId) return '';
  if (authProblem || S.drive.needsInteractive) {
    return `<div class="banner"><span class="grow">Google Drive needs you to sign in again.</span><button class="btn small" data-act="connect">Sign in</button></div>`;
  }
  const n = unsyncedCount();
  if (!n) return '';
  return `<div class="banner"><span class="grow">${syncing ? 'Syncing…' : `${n} change${n > 1 ? 's' : ''} waiting to sync to Drive`}</span>
    ${syncing ? '' : '<button class="btn small" data-act="sync">Sync</button>'}</div>`;
}

/* ============================== views ============================== */
const VIEWS = {};

/* A stat tile labelled by an icon instead of words. */
const statI = (icon, v, unit, label) => `<div class="stat" aria-label="${esc(label)}"><div class="k">${IC[icon]}</div><div class="v">${v}${unit ? `<small>${unit}</small>` : ''}</div></div>`;
VIEWS.train = () => {
  const a = S.active;
  const last = latestWorkout();
  const ws = weekStart();
  const week = S.workouts.filter((w) => w.start >= ws);
  const bw = latestBodyweight();
  const routineSub = (r) => r.groups.map((g) => g.items.map((i) => exName(i.exId)).join(' + ')).join(' · ');
  return `
  ${syncBanner()}
  ${a ? `<button class="tile-resume" data-act="resume" aria-label="Resume workout">
      <span class="tile-lbl">${IC.clock}<span data-elapsed>${fmtClock(Date.now() - a.start)}</span></span>
      <span class="tile-go">${IC.play}</span>
      <span><span class="tile-big">${esc(a.name)}</span>
      <span class="wk-progress" style="display:block"><i style="width:${wStats(a).total ? (wStats(a).sets / wStats(a).total) * 100 : 0}%"></i></span></span>
    </button>`
    : `<button class="tile-start" data-act="start" data-id="" aria-label="Start empty workout">
      <span class="tile-lbl">${IC.cal}${esc(new Date().toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }))}</span>
      <span class="tile-go">${IC.play}</span>
      <span class="tile-big">New<br>workout</span>
    </button>`}
  <div class="stat-grid two">
    ${statI('cal', week.length, '', 'Workouts this week')}
    ${statI('scale', bw != null ? fmtN(bw) : '—', bw != null ? 'kg' : '', 'Bodyweight')}
  </div>
  <div class="section-title row"><span class="grow">Routines</span><button class="icon-btn sm accent" data-act="routine-new" aria-label="New routine">${IC.plus}</button></div>
  ${S.routines.length ? `<div class="list">${S.routines.map((r) => `
    ${swipeWrap('routine', r.id, `<div class="list-item swipe-body">
      <button class="plain grow" data-act="routine-edit" data-id="${r.id}">
        <div class="title">${esc(r.name)}</div><div class="sub">${esc(routineSub(r))}</div></button>
      <button class="icon-btn go" data-act="start" data-id="${r.id}" aria-label="Start ${esc(r.name)}">${IC.play}</button>
    </div>`)}`).join('')}</div>`
    : ''}`;
};

function curW() {
  if (view.name !== 'workout') return null;
  return view.mode === 'edit' ? editing : S.active;
}
function persistW() { if (view.mode !== 'edit') saveSoon(); }

VIEWS.workout = () => {
  const edit = view.mode === 'edit';
  const w = curW();
  if (!w) { view = { name: 'train' }; return VIEWS.train(); }
  const st = wStats(w);
  return `
  <div class="sticky-top">
    <div class="topbar wk-top">
      ${edit ? `<button class="btn primary small icon-only wk-done" data-act="edit-save" aria-label="Save">${IC.check}</button>`
    : `<button class="btn primary small icon-only wk-done" data-act="finish" aria-label="Finish workout">${IC.check}</button>`}
      <div class="wk-clock">${edit ? '' : `${IC.clock}<span data-elapsed>${fmtClock((w.end || Date.now()) - w.start)}</span>`}</div>
      <div class="wk-right">
        ${edit ? `<button class="icon-btn" data-act="edit-cancel" aria-label="Cancel editing">${IC.close}</button>`
    : `<button class="icon-btn wk-timer ${S.settings.timerOpen !== false ? 'on' : ''}" data-act="timer-toggle" aria-label="Show or hide timer">${IC.timer}</button>`}
        <button class="icon-btn" data-act="w-menu" aria-label="Workout options">${IC.dots}</button>
      </div>
    </div>
    <div class="wk-progress" role="progressbar" aria-label="Sets done" aria-valuemin="0" aria-valuemax="${st.total}" aria-valuenow="${st.sets}"><i data-stat="bar" style="width:${st.total ? (st.sets / st.total) * 100 : 0}%"></i></div>
  </div>
  ${wkBoxHtml(w, edit)}
  ${w.groups.map((g, gi) => groupHtml(w, g, gi)).join('')}
  <button class="btn primary block lg mt" data-act="ex-add" aria-label="Add exercise">${IC.plus}</button>
`;
};

/* The box at the top of a workout: name, start, end (filled in on finish unless set), notes. */
function wkBoxHtml(w, edit) {
  const st = new Date(w.start), en = w.end ? new Date(w.end) : null;
  return `<div class="card wk-box">
    <input class="wk-name" data-bind="w-name" value="${esc(w.name)}" placeholder="Workout" aria-label="Workout name">
    <label class="wk-time"><span class="k">Start</span>
      ${edit ? `<input class="input" type="date" data-bind="w-time" data-k="d" value="${ymd(st)}" aria-label="Date">` : ''}
      <input class="input" type="time" data-bind="w-time" data-k="s" value="${hm(st)}" aria-label="Start time"></label>
    <label class="wk-time"><span class="k">End</span>
      <input class="input" type="time" data-bind="w-time" data-k="e" value="${en ? hm(en) : ''}" aria-label="End time">
      ${!edit ? `<button class="icon-btn sm wk-end-clear" data-act="w-end-clear" ${en ? '' : 'hidden'} aria-label="Clear end time">${IC.reset}</button>` : ''}</label>
    <textarea class="input wk-notes" data-bind="w-notes" rows="1" placeholder="Notes" aria-label="Workout notes">${esc(w.notes)}</textarea>
  </div>`;
}

function groupHtml(w, g, gi) {
  const ss = g.items.length > 1;
  const L = String.fromCharCode(65 + (gi % 26));
  return `<section class="group ${ss ? 'superset' : ''}" data-gid="${g.id}">
    ${ss ? `<div class="ss-label" aria-label="Superset ${L}">${IC.link} ${L}</div>` : ''}
    ${g.items.map((it, ii) => exHtml(w, g, it, ss ? `${L}${ii + 1}` : '')).join('')}
  </section>`;
}

function setRowHtml(it, s, si, labels, prev) {
  const et = exType(it.exId);
  const fs = EX_TYPES[et].f;
  const p = prev ? prevSetFor(prev.it.sets, it.sets, si) : null;
  // empty boxes show what this set was last time (greyed out); otherwise nothing
  const lastVal = (f) => { if (!p) return ''; const v = fieldVal(p, f); return v == null ? '' : f === 'time' ? fmtTime(v) : String(p[f]).trim(); };
  const inputs = fs.map((f) => `<input class="set-in ${fs.length === 1 ? 'span2' : ''}" inputmode="${FIELDS[f].mode}" data-bind="set-f" data-f="${f}" value="${esc(s[f] ?? '')}" placeholder="${esc(lastVal(f))}" aria-label="${FIELDS[f].aria}${lastVal(f) ? `, last time ${esc(lastVal(f))}` : ''}">`).join('');
  const note = `<textarea class="set-note ${et === 'n' ? 'main' : ''}" rows="1" data-bind="set-notes" placeholder="Notes" aria-label="Notes for this set">${esc(s.notes || '')}</textarea>`;
  return `<div class="swipe" data-del="set" data-sid="${s.id}"><div class="swipe-del" aria-hidden="true">${IC.trash}</div>
    <div class="set-row swipe-body ${et === 'n' ? 'notes-only' : ''}">
      <div class="set-badge t-${s.type}" aria-label="${SET_TYPES[s.type]} set">${labels[si]}</div>
      ${et === 'n' ? '' : inputs}
      ${note}
      <button class="dots" data-act="set-menu" aria-label="Set options">${IC.dots}</button>
    </div></div>`;
}
function hasNotes(it, prev) { return !!(it.notes?.trim() || it.plan?.trim() || exById(it.exId)?.notes?.trim() || prev?.it.notes?.trim()); }
function exHtml(w, g, it, tag) {
  const ex = exById(it.exId);
  const prev = previousFor(it.exId, w.start);
  const labels = setLabels(it.sets);
  const meta = it.target ? `${it.target} reps` : '';
  return swipeWrap('item', it.id, `<div class="ex swipe-body" data-iid="${it.id}">
    <div class="ex-head">
      <div class="ex-name">${tag ? `<span class="tag">${tag}</span>` : ''}${esc(ex?.name || 'Unknown')}${meta ? `<span class="meta">${esc(meta)}</span>` : ''}</div>
      <button class="dots ${hasNotes(it, prev) ? 'has-notes' : ''}" data-act="ex-menu" aria-label="Exercise options">${IC.dots}</button>
    </div>
    <div class="sets">
      ${exType(it.exId) === 'n' || !it.sets.length ? '' : `<div class="set-head" aria-hidden="true"><span></span>${EX_TYPES[exType(it.exId)].f.map((f) => `<span class="${EX_TYPES[exType(it.exId)].f.length === 1 ? 'span2' : ''}">${FIELDS[f].h || FIELDS[f].ph}</span>`).join('')}<span class="nh"></span><span></span></div>`}
      ${it.sets.map((s, si) => setRowHtml(it, s, si, labels, prev)).join('')}
    </div>
    <button class="add-set" data-act="set-add" aria-label="Add set">${IC.plus}</button>
  </div>`);
}

/* ---------- month calendar (Log and Body) ---------- */
let calOff = 0;          // months back from the current month
let bodyMode = 'list';   // list | graph
function calMonth() { const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0); d.setMonth(d.getMonth() - calOff); return d; }
function trainedDays() { const m = {}; for (const w of S.workouts) (m[ymd(new Date(w.start))] ||= []).push(w); return m; }
/* A full-screen month calendar page (everything above the tab bar). */
function calendarPage(backTab, cell, foot = '') {
  const first = calMonth();
  const y = first.getFullYear(), mo = first.getMonth();
  const days = new Date(y, mo + 1, 0).getDate();
  const lead = (first.getDay() + 6) % 7;   // Monday first
  const today = ymd();
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push('<span class="cal-d empty"></span>');
  for (let d = 1; d <= days; d++) {
    const ds = ymd(new Date(y, mo, d));
    const c = cell(ds, d);
    cells.push(`<button class="cal-d ${c.cls || ''} ${ds === today ? 'today' : ''} ${ds > today ? 'future' : ''}" data-act="${c.act || 'noop'}" data-date="${ds}" aria-label="${esc(c.aria || ds)}"><span class="n">${d}</span>${c.sub ? `<span class="s">${c.sub}</span>` : ''}</button>`);
  }
  while (cells.length % 7) cells.push('<span class="cal-d empty"></span>');
  const title = first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  return `<div class="calpage">
    <div class="topbar cal-top">
      <h2 class="cal-title">${esc(title)}</h2>
      <button class="icon-btn ghost" data-act="cal-nav" data-d="1" aria-label="Previous month">${IC.back}</button>
      <button class="icon-btn ghost" data-act="cal-nav" data-d="-1" aria-label="Next month" ${calOff <= 0 ? 'disabled' : ''}>${IC.chev}</button>
      <button class="icon-btn round" data-act="tab" data-tab="${backTab}" aria-label="Close calendar">${IC.close}</button>
    </div>
    <div class="cal-grid" style="grid-template-rows:auto repeat(${cells.length / 7}, 1fr)">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((x) => `<span class="cal-w">${x}</span>`).join('')}${cells.join('')}</div>
    ${foot}
  </div>`;
}
const monthKey = () => { const d = calMonth(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
VIEWS.logcal = () => {
  const td = trainedDays();
  return calendarPage('history', (ds) => (td[ds] ? { cls: 'trained', act: 'cal-day', aria: `${ds}, ${td[ds].map((w) => w.name).join(', ')}` } : {}));
};
VIEWS.bodycal = () => {
  const byDate = Object.fromEntries(S.body.map((b) => [b.date, b]));
  const td = trainedDays();
  return calendarPage('body', (ds) => {
    const b = byDate[ds];
    const w = b?.weight != null ? fmtN(b.weight) : '';
    return { cls: `${td[ds] ? 'dot' : ''} ${w ? 'has-w' : ''}`, sub: w, act: ds <= ymd() ? 'body-day' : 'noop', aria: `${ds}${w ? `, ${w} kg` : ''}${td[ds] ? ', trained' : ''}` };
  }, `<div class="cal-legend iconrow"><span><i class="lg-dot"></i>${IC.sets}</span><span>${IC.scale}kg</span></div>`);
};

function workoutRow(w) {
  const st = wStats(w);
  return swipeWrap('workout', w.id, `<button class="list-item swipe-body" data-act="detail" data-id="${w.id}">
      <div class="grow"><div class="title">${esc(w.name)}</div>
      <div class="sub iconrow"><span>${fmtDay(w.start)}</span><span>${hm(new Date(w.start))}${w.end ? `–${hm(new Date(w.end))}` : ''}</span><span>${IC.clock}${fmtDur(st.mins)}</span></div></div>
      ${S.settings.clientId ? `<span class="sync-ic ${w.dirty ? 'warm' : 'ok'}" aria-label="${w.dirty ? 'Not synced' : 'Synced'}">${IC.cloud}</span>` : ''}
      ${IC.chev}</button>`);
}
VIEWS.history = () => {
  const ws = [...S.workouts].sort((a, b) => b.start - a.start);
  let month = '';
  const parts = [];
  for (const w of ws) {
    const m = new Date(w.start).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    if (m !== month) { if (month) parts.push('</div>'); parts.push(`<div class="section-title">${esc(m)}</div><div class="list">`); month = m; }
    parts.push(workoutRow(w));
  }
  if (month) parts.push('</div>');
  return `<div class="topbar"><h1>Log</h1><button class="icon-btn" data-act="open-cal" data-v="logcal" aria-label="Calendar">${IC.cal}</button></div>${syncBanner()}
    ${parts.join('')}`;
};

VIEWS.detail = () => {
  const w = S.workouts.find((x) => x.id === view.id);
  if (!w) { view = { name: 'history' }; return VIEWS.history(); }
  const st = wStats(w);
  const end = w.end ? new Date(w.end) : null;
  return `
  <div class="topbar"><button class="icon-btn" data-act="tab" data-tab="history" aria-label="Back">${IC.back}</button><h2>${esc(w.name)}</h2>
    <button class="icon-btn" data-act="w-edit" aria-label="Edit workout">${IC.edit}</button></div>
  <div class="muted">${fmtDayLong(w.start)} · ${hm(new Date(w.start))}${end ? `–${hm(end)}` : ''}</div>
  <div class="stat-grid two mt">
    ${statI('clock', fmtDur(st.mins), '', 'Duration').replace('class="stat"', 'class="stat blue"')}
  </div>
  ${w.notes ? `<div class="prev-note mt" style="font-size:15px;color:var(--text)">${esc(w.notes)}</div>` : ''}
  <div class="card mt">
    ${w.groups.map((g, gi) => {
    const L = String.fromCharCode(65 + (gi % 26));
    return g.items.map((it, ii) => {
      const labels = setLabels(it.sets);
      return `<div class="detail-ex">
        <div class="row"><span class="grow name">${g.items.length > 1 ? `<span class="faint">${L}${ii + 1}</span> ` : ''}${esc(exName(it.exId))}</span>
</div>
        <div class="detail-sets">${it.sets.map((s, si) => `<span class="${s.type === 'W' ? 'w' : ''}">${labels[si]} · ${esc(setStr({ ...s, type: 'N' }, exType(it.exId)))}${s.notes?.trim() && exType(it.exId) !== 'n' ? ` <i>${esc(s.notes.trim())}</i>` : ''}</span>`).join('')}</div>
        ${it.notes ? `<div class="muted small mt-s">${esc(it.notes)}</div>` : ''}
      </div>`;
    }).join('');
  }).join('')}
  </div>
  <div class="stack mt">
    <div class="row" style="justify-content:center">
      ${S.settings.clientId ? `<span class="sync-ic ${w.dirty ? 'warm' : 'ok'}" aria-label="${w.dirty ? 'Not synced' : 'Synced'}">${IC.cloud}</span>` : ''}
      <button class="btn icon-only" data-act="w-share" aria-label="Share as Markdown note">${IC.share}</button>
      <button class="btn icon-only" data-act="w-to-routine" aria-label="Save as routine">${IC.save}</button>
      <button class="btn danger icon-only" data-act="w-delete" aria-label="Delete workout">${IC.trash}</button>
    </div>
  </div>`;
};

VIEWS.exercises = () => `
  <div class="topbar"><h1>Exercises</h1><button class="icon-btn accent" data-act="ex-new" aria-label="New exercise">${IC.plus}</button></div>
  <input class="input search" data-bind="ex-search" value="${esc(exSearch)}" placeholder="Search exercises" autocomplete="off">
  <div id="ex-list">${exListHtml()}</div>`;

function exListHtml() {
  const q = exSearch.trim().toLowerCase();
  const xs = S.exercises.filter((e) => !e.archived && (!q || e.name.toLowerCase().includes(q))).sort(byName);
  if (!xs.length) return '';
  return `<div class="list mt-s">${xs.map((e) => {
    const h = exHistory(e.id);
    return swipeWrap('exercise', e.id, `<button class="list-item swipe-body" data-act="ex-show" data-id="${e.id}"><div class="grow">
      <div class="title">${esc(e.name)}</div>${h.length ? `<div class="sub iconval">${IC.hist}${fmtDay(h[0].w.start)} · ${h.length}×</div>` : ''}
      </div>${IC.chev}</button>`);
  }).join('')}</div>`;
}

VIEWS.body = () => {
  const list = [...S.body].sort((a, b) => b.date.localeCompare(a.date));
  const pts = [...S.body].filter((b) => b.weight != null).sort((a, b) => a.date.localeCompare(b.date)).slice(-60)
    .map((b) => ({ label: parseYmd(b.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }), y: b.weight }));
  const today = S.body.find((b) => b.date === ymd());
  const head = `<div class="topbar"><h1>Body</h1>
    <button class="icon-btn" data-act="open-cal" data-v="bodycal" aria-label="Calendar">${IC.cal}</button>
    <button class="icon-btn ${bodyMode === 'graph' ? 'accent' : ''}" data-act="body-mode" data-m="graph" aria-label="Graph" aria-pressed="${bodyMode === 'graph'}">${IC.chart}</button></div>
  <button class="btn primary lg block" data-act="body-log" aria-label="${today ? 'Update today’s check-in' : 'Log today’s weight'}">${today ? IC.edit : IC.plus}</button>`;
  if (bodyMode === 'graph') return `${head}${weightGraph()}`;
  return `${head}
  <div class="mt"></div>
  ${list.length ? `<div class="list">${list.map((b) => `
    ${swipeWrap('body', b.id, `<button class="list-item wt-row swipe-body" data-act="body-edit" data-id="${b.id}"><div class="grow">
      <div class="wt-date">${parseYmd(b.date).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</div>
      ${b.notes ? `<div class="sub">${esc(b.notes)}</div>` : ''}
    </div>${b.weight != null ? `<div class="wt-v">${fmtN(b.weight)}<small>kg</small></div>` : ''}${S.settings.clientId && b.dirty ? `<span class="sync-ic warm" aria-label="Not synced">${IC.cloud}</span>` : ''}${IC.chev}</button>`)}`).join('')}</div>`
    : ''}`;
};

VIEWS.settings = () => {
  const st = S.settings, d = S.drive;
  const connected = !!d.email;
  const tog = (k, label, sub) => `<div class="toggle-row"><div><div style="font-weight:600">${label}</div>${sub ? `<div class="muted small">${sub}</div>` : ''}</div>
    <label class="switch"><input type="checkbox" data-bind="setting" data-k="${k}" ${st[k] ? 'checked' : ''}><span></span></label></div>`;
  return `
  <div class="topbar"><h1>Settings</h1></div>
  ${syncBanner()}
  <div class="section-title">Google Drive → Obsidian</div>
  <div class="card stack">
    <div>${connected ? `<span class="pill accent">Connected</span> <span class="muted small">${esc(d.email)}</span>` : '<span class="pill">Not connected</span>'}
      ${d.lastSync ? `<div class="muted small mt-s">Last synced ${fmtDay(d.lastSync)} at ${hm(new Date(d.lastSync))}</div>` : ''}</div>
    <label class="field">Google OAuth Client ID
      <input class="input" data-bind="setting-text" data-k="clientId" value="${esc(st.clientId)}" placeholder="1234…apps.googleusercontent.com" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
    <label class="field">Drive folder name
      <input class="input" data-bind="setting-text" data-k="folderName" value="${esc(st.folderName)}" ${d.rootId ? 'disabled' : ''}></label>
    ${connected ? `<button class="btn primary block" data-act="sync" ${syncing ? 'disabled' : ''}>${syncing ? 'Syncing…' : 'Sync now'}</button>
      <button class="btn block" data-act="restore">Restore from Drive backup</button>
      <button class="btn block" data-act="disconnect">Disconnect</button>`
    : `<button class="btn primary block" data-act="connect" ${st.clientId ? '' : 'disabled'}>Connect Google Drive</button>`}
    <div class="muted small">The app creates a <b>${esc(st.folderName)}</b> folder in your Drive with <i>Days</i> (weight and that day's workouts on one note), <i>Workouts</i> and <i>Exercises</i> notes, plus a <i>Training Dashboard</i>. It can only see files it creates. You can move the folder into your Obsidian vault in Drive and it will keep syncing.</div>
  </div>

  <div class="section-title">Workout</div>
  <div class="card">
    ${tog('sound', 'Beep when the timer ends', 'iPhone silent mode mutes this')}
    ${tog('wakeLock', 'Keep screen on during workouts')}
    ${tog('autoSync', 'Sync to Drive after each workout')}
    <button class="btn block mt" data-act="test-sound">Test sound</button>
  </div>

  <div class="section-title">Data</div>
  <div class="card stack">
    <button class="btn block" data-act="export">Export backup file</button>
    <button class="btn block" data-act="import">Import backup file</button>
    <button class="btn danger block" data-act="erase">Erase all data on this phone</button>
    <div class="muted small">${S.workouts.length} workouts · ${S.exercises.filter((e) => !e.archived).length} exercises · ${S.body.length} check-ins · v${VERSION}</div>
  </div>
  <div class="section-title">Install on iPhone</div>
  <div class="card muted small">Open this page in Safari, tap <b>Share</b> → <b>Add to Home Screen</b>. It then opens full-screen and works offline at the gym.</div>`;
};

VIEWS.routine = () => {
  const r = rEdit;
  if (!r) { view = { name: 'train' }; return VIEWS.train(); }
  return `
  <div class="sticky-top"><div class="topbar">
    <button class="icon-btn" data-act="r-cancel" aria-label="Cancel">${IC.back}</button>
    <h2>${r.isNew ? 'New routine' : 'Edit routine'}</h2>
    <button class="btn primary small icon-only" data-act="r-save" aria-label="Save routine">${IC.check}</button></div></div>
  <input class="input" data-bind="r-name" value="${esc(r.name)}" placeholder="Routine name" aria-label="Routine name">
  <label class="icon-field mt">${IC.note}<textarea class="input grow" data-bind="r-notes" placeholder="Notes" aria-label="Routine notes">${esc(r.notes)}</textarea></label>
  ${r.groups.map((g, gi) => {
    const ss = g.items.length > 1, L = String.fromCharCode(65 + (gi % 26));
    return `<section class="group ${ss ? 'superset' : ''}" data-gid="${g.id}">
      ${ss ? `<div class="ss-label" aria-label="Superset ${L}">${IC.link} ${L}</div>` : ''}
      ${g.items.map((it, ii) => swipeWrap('ritem', it.id || (it.id = uid()), `<div class="ex swipe-body" data-iid="${it.id}">
        <div class="ex-head"><div class="ex-name" style="color:var(--text)">${ss ? `<span class="tag">${L}${ii + 1}</span>` : ''}${esc(exName(it.exId))}</div>
          <button class="icon-btn" data-act="ri-remove" aria-label="Remove exercise" style="width:36px;height:36px">${IC.close}</button></div>
        <textarea class="ri-notes" rows="1" data-bind="ri-notes" placeholder=" " aria-label="Notes for this exercise">${esc(it.notes || '')}</textarea>
        <div class="row mt-s" style="flex-wrap:wrap;gap:12px">
          <div class="row" style="gap:6px" aria-label="Warm-up sets"><span class="set-badge t-W mini-badge">W</span><span class="stepper"><button data-act="ri-step" data-f="warmup" data-d="-1">−</button><span>${it.warmup}</span><button data-act="ri-step" data-f="warmup" data-d="1">+</button></span></div>
          <div class="row" style="gap:6px" aria-label="Working sets"><span class="set-badge mini-badge">${IC.sets}</span><span class="stepper"><button data-act="ri-step" data-f="working" data-d="-1">−</button><span>${it.working}</span><button data-act="ri-step" data-f="working" data-d="1">+</button></span></div>
        </div></div>`)).join('')}
      <div class="group-foot">
        <button data-act="rg-add" aria-label="${ss ? 'Add to superset' : 'Make superset'}">${IC.link}</button>
        <button data-act="rg-move" data-d="-1" aria-label="Move up">${IC.up}</button>
        <button data-act="rg-move" data-d="1" aria-label="Move down">${IC.down}</button>
      </div></section>`;
  }).join('')}
  <button class="btn primary block lg mt" data-act="r-add" aria-label="Add exercise">${IC.plus}</button>
  ${r.isNew ? '' : `<div class="row mt" style="justify-content:center"><button class="btn danger icon-only" data-act="r-delete" aria-label="Delete routine">${IC.trash}</button></div>`}`;
};

/* ============================== exercise picker / editor / detail ============================== */
function pickExercise(title = 'Add exercise') {
  return new Promise((res) => {
    let q = '';
    const sheet = openModal(`<h3>${esc(title)}</h3>
      <div class="row picker-top"><input class="input search grow" data-k="q" placeholder="Search exercises" autocomplete="off">
        <button class="plus-btn" data-m="create" aria-label="Create new exercise">${IC.plus}</button></div>
      <div data-k="list" class="mt-s"></div>`, { tall: true, onClose: (r) => res(r ?? null) });
    const listEl = sheet.querySelector('[data-k=list]');
    const listHtml = (xs) => `<div class="list">${xs.map((e) => `<button class="list-item" data-m="pick" data-id="${e.id}">
      <div class="grow"><div class="title">${esc(e.name)}</div></div></button>`).join('')}</div>`;
    const draw = () => {
      const ql = q.trim().toLowerCase();
      const all = S.exercises.filter((e) => !e.archived);
      let html = '';
      if (ql) {
        const m = all.filter((e) => e.name.toLowerCase().includes(ql)).sort(byName);
        if (m.length) html += listHtml(m);
      } else {
        const recent = recentExIds(8).map(exById).filter((e) => e && !e.archived);
        if (recent.length) html += `<div class="section-title">Recent</div>${listHtml(recent)}`;
        if (all.length) html += `<div class="section-title">${recent.length ? 'All exercises' : 'Exercises'}</div>${listHtml([...all].sort(byName))}`;
      }
      listEl.innerHTML = html;
    };
    sheet.querySelector('[data-k=q]').addEventListener('input', (e) => { q = e.target.value; draw(); });
    sheet.addEventListener('click', async (ev) => {
      const b = ev.target.closest('[data-m]');
      if (!b) return;
      if (b.dataset.m === 'pick') closeModal(b.dataset.id);
      if (b.dataset.m === 'create') { const id = await editExercise(null, q.trim()); if (id) closeModal(id); }
    });
    draw();
  });
}

function editExercise(id, prefillName = '') {
  const ex = id ? exById(id) : null;
  return new Promise((res) => {
    const v = ex || { name: prefillName, notes: '', type: 'wr' };
    let type = EX_TYPES[v.type] ? v.type : 'wr';
    const sheet = openModal(`<h3>${ex ? 'Edit exercise' : 'New exercise'}</h3>
      <div class="stack">
        <input class="input" data-k="name" value="${esc(v.name)}" placeholder="Name" autocomplete="off" aria-label="Name">
        <div class="type-grid" role="radiogroup" aria-label="Exercise type">${Object.entries(EX_TYPES).map(([k, t]) => `<button class="type-opt ${k === type ? 'on' : ''}" data-m="type" data-t="${k}" role="radio" aria-checked="${k === type}">${esc(t.label)}</button>`).join('')}</div>
        <label class="icon-field">${IC.note}<textarea class="input grow" data-k="notes" placeholder="Notes" aria-label="Notes">${esc(v.notes)}</textarea></label>
        <div class="row"><button class="btn primary lg grow" data-m="save" aria-label="Save">${IC.check}</button>
        ${ex ? `<button class="btn danger lg icon-only" data-m="del" aria-label="Delete exercise">${IC.trash}</button>` : ''}</div>
      </div>`, { onClose: (r) => res(r ?? null) });
    const val = (k) => sheet.querySelector(`[data-k=${k}]`).value;
    sheet.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-m]');
      if (!b) return;
      if (b.dataset.m === 'type') {
        type = b.dataset.t;
        sheet.querySelectorAll('[data-m=type]').forEach((x) => { const on = x.dataset.t === type; x.classList.toggle('on', on); x.setAttribute('aria-checked', on); });
        return;
      }
      if (b.dataset.m === 'save') {
        const name = val('name').trim();
        if (!name) return toast('Give the exercise a name');
        const dupe = S.exercises.find((x) => !x.archived && x.id !== id && x.name.toLowerCase() === name.toLowerCase());
        if (dupe) return toast('An exercise with that name already exists');
        const data = { name, notes: val('notes').trim(), type };
        let target = ex;
        if (target) {
          const renamed = target.name !== name || (target.type || 'wr') !== type;
          Object.assign(target, data);
          if (renamed) for (const w of S.workouts) if (exIdsOf(w).includes(id)) w.dirty = true;
        } else {
          target = { id: uid(), ...data };
          S.exercises.push(target);
        }
        markExDirty([target.id]);
        save();
        closeModal(target.id);
      }
      if (b.dataset.m === 'del') {
        const used = S.workouts.filter((w) => exIdsOf(w).includes(id)).length;
        const ok = await confirmBox(used ? `“${ex.name}” is in ${used} logged workout${used > 1 ? 's' : ''}. Hide it from your exercise list? Your history stays.` : `Delete “${ex.name}”?`, used ? 'Hide exercise' : 'Delete', true);
        if (!ok) return;
        if (used) ex.archived = true;
        else {
          S.exercises = S.exercises.filter((x) => x.id !== id);
          for (const r of S.routines) for (const g of r.groups) g.items = g.items.filter((i) => i.exId !== id);
          for (const r of S.routines) r.groups = r.groups.filter((g) => g.items.length);
        }
        save();
        closeModal(null);
        rerender();
      }
    });
  });
}

function showExercise(exId) {
  const ex = exById(exId);
  if (!ex) return;
  const hist = exHistory(exId);
  let best = null;
  for (const h of hist) { const b = bestSetOf(h.it.sets); if (b && (!best || b.v > best.v)) best = b; }
  const sheet = openModal(`
    <div class="row"><h3 class="grow" style="margin:0">${esc(ex.name)}</h3><button class="icon-btn sm" data-m="edit" aria-label="Edit exercise">${IC.edit}</button></div>
    ${ex.notes ? `<div class="prev-note mt-s iconval">${IC.note}${esc(ex.notes)}</div>` : ''}
    <div class="stat-grid two mt">
      <div class="stat"><div class="v">${hist.length}</div><div class="k">Sessions</div></div>
      <div class="stat"><div class="v" style="font-size:20px">${best ? esc(setStr({ ...best.s, type: 'N' }, exType(exId))) : '—'}</div><div class="k">Best set</div></div>
    </div>
    <div class="section-title">Log</div>
    ${hist.length ? `<div class="card">${hist.slice(0, 40).map((h) => {
    const labels = setLabels(h.it.sets);
    return `<div class="detail-ex"><div class="row"><span class="grow name">${fmtDay(h.w.start)}</span><span class="muted small">${esc(h.w.name)}</span></div>
        <div class="detail-sets">${h.it.sets.filter((s) => s.done).map((s) => `<span class="${s.type === 'W' ? 'w' : ''}">${labels[h.it.sets.indexOf(s)]} · ${esc(setStr({ ...s, type: 'N' }, exType(exId)))}</span>`).join('')}</div>
        ${h.it.notes ? `<div class="muted small mt-s">${esc(h.it.notes)}</div>` : ''}</div>`;
  }).join('')}</div>` : '<div class="card empty">No sessions logged yet.</div>'}
`, { tall: true });
  sheet.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-m]');
    if (!b) return;
    if (b.dataset.m === 'close') closeModal();
    if (b.dataset.m === 'edit') { closeModal(); await editExercise(exId); rerender(); }
  });
}

/* ============================== timers, sound, wake lock ============================== */
let actx = null;
function unlockAudio() {
  try {
    if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
  } catch { /* audio unavailable */ }
}
function beep() {
  if (!actx || !S.settings.sound) return;
  [0, 0.28, 0.56].forEach((t, i) => {
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = 'sine'; o.frequency.value = i === 2 ? 1320 : 880;
    o.connect(g); g.connect(actx.destination);
    const st = actx.currentTime + t;
    g.gain.setValueAtTime(0.0001, st);
    g.gain.exponentialRampToValueAtTime(0.5, st + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, st + 0.22);
    o.start(st); o.stop(st + 0.24);
  });
}
/* The workout timer: docked at the bottom on every tab while a workout is in progress.
   S.timer = { end, total, fired } while running, or { paused: msLeft, total } while paused. */
const TIMER_PRESETS = [30, 60, 90, 120, 180, 300];
function startTimer(sec) {
  unlockAudio();
  S.timer = { end: Date.now() + sec * 1000, total: sec * 1000, fired: false };
  save(); renderTimer();
}
function timerDone() {
  beep();
  navigator.vibrate?.([200, 100, 200]);
  const f = $('#flash');
  f.hidden = false; f.style.animation = 'none'; void f.offsetWidth; f.style.animation = '';
  setTimeout(() => { f.hidden = true; }, 1300);
}
function timerVisible() { return !!S.active && !(view.name === 'workout' && view.mode === 'edit'); }
let timerShape = '';
function timerState() {
  const t = S.timer;
  return !t ? 'idle' : t.paused != null ? 'paused' : t.end - Date.now() > 0 ? 'run' : 'over';
}
function timerLeftText() {
  const t = S.timer;
  if (!t) return fmtSec(S.settings.timerSec);
  const left = t.paused ?? (t.end - Date.now());
  return left > 0 ? fmtClock(left + 999) : `+${fmtClock(-left)}`;
}
/* Solid bar above the tabs: time (tap for settings), start/pause, reset. */
function renderTimer() {
  const bar = $('#timer-bar');
  const t = S.timer;
  if (t && t.paused == null) {
    const left = t.end - Date.now();
    if (left <= 0 && !t.fired) { t.fired = true; save(); timerDone(); }
    if (left < -30000) { S.timer = null; save(); }
  }
  const show = timerVisible() && S.settings.timerOpen !== false;
  document.body.classList.toggle('has-timer', show);
  document.querySelector('.wk-timer')?.classList.toggle('on', S.settings.timerOpen !== false);
  if (!show) { bar.hidden = true; timerShape = ''; }
  else {
    bar.hidden = false;
    const tabsH = $('#tabs')?.offsetHeight; if (tabsH) bar.style.bottom = `${tabsH}px`;   // sit flush on the tab bar
    const state = timerState();
    if (state !== timerShape) {
      timerShape = state;
      const running = state === 'run';
      bar.innerHTML = `<div class="tb-fill" data-b></div>
        <button class="tb-time" data-act="timer-settings" aria-label="Timer settings">${IC.timer}<span data-t></span></button>
        <button class="tb-btn ${running ? '' : 'go'}" data-act="timer-go" aria-label="${running ? 'Pause' : 'Start'}">${running ? IC.pause : IC.play}</button>
        <button class="tb-btn" data-act="timer-reset" ${state === 'idle' ? 'disabled' : ''} aria-label="Reset">${IC.reset}</button>`;
    }
    bar.className = `timer-${state}`;
    $('[data-t]', bar).textContent = timerLeftText();
    const left = t ? (t.paused ?? (t.end - Date.now())) : 0;
    $('[data-b]', bar).style.width = t ? `${Math.max(0, Math.min(100, (left / t.total) * 100))}%` : '0%';
  }
  const sh = document.querySelector('.timer-sheet [data-st]');
  if (sh) sh.textContent = timerLeftText();
}
function timerSheet() {
  const draw = () => {
    const sec = S.settings.timerSec;
    return `<div class="ts-big" data-st>${timerLeftText()}</div>
      <div class="ts-row">
        <button class="tbtn" data-ts="-15" aria-label="15 seconds less">−15</button>
        <button class="tbtn" data-ts="15" aria-label="15 seconds more">+15</button>
      </div>
      <div class="chips ts-chips">${TIMER_PRESETS.map((p) => `<button class="chip ${p === sec ? 'on' : ''}" data-tp="${p}">${fmtSec(p)}</button>`).join('')}</div>`;
  };
  const sheet = openModal(`<h3>${IC.timer}</h3><div class="timer-sheet">${draw()}</div>`);
  sheet.addEventListener('click', (e) => {
    const adj = e.target.closest('[data-ts]'), pre = e.target.closest('[data-tp]');
    if (!adj && !pre) return;
    if (adj) {
      const d = +adj.dataset.ts;
      if (S.timer) ACT['timer-adj']({ dataset: { d } });
      else { S.settings.timerSec = Math.max(15, Math.min(3600, S.settings.timerSec + d)); save(); }
    } else {
      S.settings.timerSec = +pre.dataset.tp; save();
      if (S.timer) startTimer(S.settings.timerSec);
    }
    sheet.querySelector('.timer-sheet').innerHTML = draw();
    renderTimer();
  });
}
function tick() {
  renderTimer();
  if (S.active) {
    const txt = fmtClock((S.active.end || Date.now()) - S.active.start);
    document.querySelectorAll('[data-elapsed]').forEach((el) => { if (view.mode !== 'edit') el.textContent = txt; });
  }
}
let wakeLock = null;
async function acquireWakeLock() {
  if (!S.settings.wakeLock || !S.active || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
  try { wakeLock = await navigator.wakeLock.request('screen'); } catch { /* not allowed */ }
}
function releaseWakeLock() { try { wakeLock?.release(); } catch { /* ignore */ } wakeLock = null; }
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { acquireWakeLock(); tick(); } else if (saveTimer) save();
});

/* ============================== actions ============================== */
function locate(el) {
  const w = curW();
  const gid = el.closest('[data-gid]')?.dataset.gid, iid = el.closest('[data-iid]')?.dataset.iid, sid = el.closest('[data-sid]')?.dataset.sid;
  const g = w?.groups.find((x) => x.id === gid);
  const it = g?.items.find((x) => x.id === iid);
  const s = it?.sets.find((x) => x.id === sid);
  return { w, g, it, s };
}
function rLocate(el) {
  const gid = el.closest('[data-gid]')?.dataset.gid, iid = el.closest('[data-iid]')?.dataset.iid;
  const g = rEdit?.groups.find((x) => x.id === gid);
  return { g, it: g?.items.find((x) => x.id === iid) };
}
function moveIn(arr, item, d) {
  const i = arr.indexOf(item), j = i + d;
  if (i < 0 || j < 0 || j >= arr.length) return;
  [arr[i], arr[j]] = [arr[j], arr[i]];
}

const ACT = {};
ACT['timer-pick'] = (el) => { S.settings.timerSec = +el.dataset.s; save(); renderTimer(); };
ACT['timer-set'] = (el) => { S.settings.timerSec = Math.max(15, Math.min(3600, S.settings.timerSec + +el.dataset.d)); save(); renderTimer(); };
ACT['timer-start'] = () => startTimer(S.settings.timerSec);
ACT['timer-toggle'] = () => { S.settings.timerOpen = S.settings.timerOpen === false; save(); renderTimer(); };
ACT['timer-settings'] = () => timerSheet();
ACT['timer-go'] = () => {
  const st = timerState();
  if (st === 'idle' || st === 'over') startTimer(S.settings.timerSec);
  else ACT['timer-pause']();
};
ACT['timer-pause'] = () => {
  const t = S.timer; if (!t) return;
  if (t.paused != null) { S.timer = { end: Date.now() + t.paused, total: t.total, fired: false }; }
  else S.timer = { paused: Math.max(0, t.end - Date.now()), total: t.total };
  save(); renderTimer();
};
ACT['timer-reset'] = () => { S.timer = null; save(); renderTimer(); };
ACT['timer-adj'] = (el) => {
  const t = S.timer; if (!t) return;
  const d = +el.dataset.d * 1000;
  if (t.paused != null) { t.paused = Math.max(1000, t.paused + d); t.total = Math.max(t.total, t.paused); }
  else { t.end = Math.max(Date.now() + 1000, t.end + d); t.total = Math.max(t.total, t.end - Date.now()); }
  save(); renderTimer();
};
ACT.tab = (el) => { if (el.dataset.tab === 'exercises') exSearch = ''; go(el.dataset.tab); };
ACT.resume = () => { go('workout'); acquireWakeLock(); };
ACT.start = async (el) => {
  if (S.active) { toast('Finish or discard your current workout first'); return go('workout'); }
  const r = S.routines.find((x) => x.id === el.dataset.id);
  S.active = newWorkout(r);
  save();
  go('workout');
  unlockAudio();
  acquireWakeLock();
};
ACT.finish = async () => {
  const w = S.active;
  for (const it of allItems(w)) for (const s of it.sets) s.done = isFilled(s, exType(it.exId));
  const st2 = wStats(w);
  const partial = allItems(w).flatMap((it) => it.sets).filter((s) => !s.done && ['kg', 'reps', 'time', 'dist'].some((f) => (s[f] ?? '') !== '')).length;
  if (st2.sets === 0) {
    if (await confirmBox('No sets are filled in yet. Discard this workout?', 'Discard workout', true)) {
      S.active = null; S.timer = null; save(); releaseWakeLock(); go('train');
    }
    return;
  }
  const empty = st2.total - st2.sets - partial;
  const msg = `Finish workout? ${st2.sets} set${st2.sets === 1 ? '' : 's'} will be saved.${partial ? ` ${partial} set${partial > 1 ? 's are' : ' is'} only half filled in and will be removed.` : ''}${empty ? ` ${empty} empty set${empty > 1 ? 's' : ''} will be removed.` : ''}`;
  if (!(await confirmBox(msg, 'Finish & save'))) return;
  for (const g of w.groups) {
    for (const it of g.items) {
      it.sets = it.sets.filter((s) => s.done);
    }
    g.items = g.items.filter((it) => it.sets.length);
  }
  w.groups = w.groups.filter((g) => g.items.length);
  if (!w.end) w.end = Date.now();
  w.noteName = uniqueNoteName(w);
  w.dirty = true;
  S.workouts.push(w);
  markExDirty(exIdsOf(w));
  markDay(w.start);
  S.active = null; S.timer = null;
  save();
  releaseWakeLock();
  go('detail', { id: w.id });
  toast('Workout saved 💪');
  if (S.settings.autoSync) sync();
};
ACT.discard = async () => {
  if (!(await confirmBox('Discard this workout? Nothing will be saved.', 'Discard', true))) return;
  S.active = null; S.timer = null; save(); releaseWakeLock(); go('train');
};
ACT['w-rename'] = async () => {
  const w = curW();
  const name = await promptBox('Workout name', w.name);
  if (name) { w.name = name; persistW(); rerender(); }
};
/* Date, start and end time of a workout. While a workout is running the end can stay empty (it ends when you finish). */
ACT['w-times'] = () => {
  const w = curW();
  if (!w) return;
  const live = view.mode !== 'edit';
  const st = new Date(w.start), en = w.end ? new Date(w.end) : null;
  const sheet = openModal(`<h3>${esc(w.name)}</h3>
    <div class="stack">
      <label class="icon-field">${IC.cal}<input class="input grow" type="date" data-k="d" value="${ymd(st)}" aria-label="Date"></label>
      <div class="time-row">
        <label class="icon-field grow">${IC.play}<input class="input grow" type="time" data-k="s" value="${hm(st)}" aria-label="Start time"></label>
        <label class="icon-field grow">${IC.check}<input class="input grow" type="time" data-k="e" value="${en ? hm(en) : ''}" aria-label="End time"></label>
      </div>
      ${live && en ? `<button class="btn block" data-m="clear" aria-label="Clear end time">${IC.reset}</button>` : ''}
      <button class="btn primary lg block" data-m="ok" aria-label="Save">${IC.check}</button>
    </div>`);
  sheet.addEventListener('click', (e) => {
    const b = e.target.closest('[data-m]');
    if (!b) return;
    if (b.dataset.m === 'clear') { w.end = null; persistW(); closeModal(); rerender(); return; }
    const d = sheet.querySelector('[data-k=d]').value, sv = sheet.querySelector('[data-k=s]').value, ev = sheet.querySelector('[data-k=e]').value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !/^\d{2}:\d{2}/.test(sv)) return toast('Pick a date and start time');
    const ns = parseYmd(d); ns.setHours(+sv.slice(0, 2), +sv.slice(3, 5), 0, 0);
    let ne = null;
    if (ev) {
      ne = parseYmd(d); ne.setHours(+ev.slice(0, 2), +ev.slice(3, 5), 0, 0);
      if (ne <= ns) ne.setDate(ne.getDate() + 1);   // past midnight
    } else if (!live) return toast('Pick an end time');
    if (live && ns.getTime() > Date.now()) return toast('Start time is in the future');
    w.start = ns.getTime(); w.end = ne ? ne.getTime() : null;
    persistW(); closeModal(); rerender();
  });
};
ACT['ex-add'] = async () => {
  const w = curW();
  const id = await pickExercise();
  if (!id) return;
  w.groups.push({ id: uid(), items: [makeItem(id)] });
  persistW(); rerender();
  const ng = document.querySelector(`[data-gid="${w.groups[w.groups.length - 1].id}"]`);
  enterAnim(ng);
  requestAnimationFrame(() => ng?.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'center' }));
};
ACT['ss-add'] = async (el) => {
  const { g } = locate(el);
  const id = await pickExercise('Add to superset');
  if (!id) return;
  const it = makeItem(id);
  const n = g.items[0].sets.filter((s) => s.type !== 'W').length;
  if (!previousFor(id)) it.sets = [...Array(Math.max(1, n))].map(() => mkSet('N'));
  g.items.push(it);
  persistW(); rerender();
};
ACT['g-move'] = (el) => { const { w, g } = locate(el); moveIn(w.groups, g, +el.dataset.d); persistW(); rerender(); };
ACT['set-add'] = (el) => {
  const { it } = locate(el);
  const ns = mkSet('N');
  it.sets.push(ns);
  persistW(); rerender();
  enterAnim(document.querySelector(`[data-sid="${ns.id}"]`));
};
ACT['set-copy'] = (el) => {
  const { it, s } = locate(el);
  const fs = EX_TYPES[exType(it.exId)].f;
  if (!s || fs.some((f) => (s[f] ?? '') !== '')) return;
  const prev = previousFor(it.exId, curW().start);
  const p = prev?.it.sets.find((x) => x.id === el.dataset.pid);
  if (!p) return;
  for (const f of fs) s[f] = p[f] ?? '';
  setChanged(it, s, true);
  persistW(); rerender();
};
/* Live update after typing in a set: done state and progress bar. No re-render, so focus stays put. */
function setChanged(it, s) {
  s.done = isFilled(s, exType(it.exId));
  const w = curW();
  if (!w) return;
  const st = wStats(w);
  const bar = document.querySelector('[data-stat=bar]');
  if (bar) bar.style.width = `${st.total ? (st.sets / st.total) * 100 : 0}%`;
}
function deleteSetWithUndo(it, s) {
  const idx = it.sets.indexOf(s);
  if (idx < 0) return;
  it.sets.splice(idx, 1);
  persistW(); rerender();
  toast('Set deleted', 4000, { label: 'Undo', fn: () => { it.sets.splice(Math.min(idx, it.sets.length), 0, s); persistW(); rerender(); } });
}
ACT['set-menu'] = (el) => {
  const { it, s } = locate(el);
  const setType = (k) => () => { s.type = k; persistW(); rerender(); };
  actionSheet(`Set ${setLabels(it.sets)[it.sets.indexOf(s)]}`, [
    { label: 'Warm-up set', on: s.type === 'W', fn: setType('W') },
    { label: 'Working set', on: s.type !== 'W', fn: setType('N') },
    { label: 'Delete set', icon: 'trash', danger: true, fn: () => deleteSetWithUndo(it, s) },
  ]);
};
function exNotesSheet(it) {
  const w = curW();
  const ex = exById(it.exId);
  const prev = previousFor(it.exId, w.start);
  const sheet = openModal(`<h3>${esc(ex?.name || 'Notes')}</h3>
    <textarea class="input" data-k="n" rows="3" placeholder="Today" aria-label="Notes for this session">${esc(it.notes)}</textarea>
    ${it.plan?.trim() ? `<div class="note-block" aria-label="From your routine"><div class="k">${IC.list}</div><div>${esc(it.plan)}</div></div>` : ''}
    ${ex?.notes?.trim() ? `<div class="note-block" aria-label="Exercise notes"><div class="k">${IC.sets}</div><div>${esc(ex.notes)}</div></div>` : ''}
    ${prev?.it.notes?.trim() ? `<div class="note-block" aria-label="Last time"><div class="k">${IC.hist}</div><div><span class="faint small">${fmtDay(prev.w.start)}</span><br>${esc(prev.it.notes)}</div></div>` : ''}`, { onClose: () => rerender() });
  const ta = sheet.querySelector('[data-k=n]');
  ta.addEventListener('input', () => { it.notes = ta.value; persistW(); });
  sheet.addEventListener('click', (e) => { if (e.target.closest('[data-m=done]')) closeModal(); });
}
ACT['ex-menu'] = (el) => {
  const { w, g, it } = locate(el);
  const gi = w.groups.indexOf(g);
  const next = w.groups[gi + 1];
  const ii = g.items.indexOf(it);
  const move = (d) => () => { if (g.items.length > 1) moveIn(g.items, it, d); else moveIn(w.groups, g, d); persistW(); rerender(); };
  const canUp = g.items.length > 1 ? ii > 0 : gi > 0;
  const canDown = g.items.length > 1 ? ii < g.items.length - 1 : gi < w.groups.length - 1;
  actionSheet(exName(it.exId), [
    { label: 'Notes', icon: 'note', fn: () => exNotesSheet(it) },
    { label: 'Edit exercise', icon: 'edit', fn: async () => { await editExercise(it.exId); rerender(); } },
    { label: 'Replace exercise', icon: 'swap', fn: async () => { const id = await pickExercise('Replace with'); if (id) { it.exId = id; persistW(); rerender(); } } },
    g.items.length > 1
      ? { label: 'Remove from superset', icon: 'link', fn: () => { g.items = g.items.filter((x) => x !== it); w.groups.splice(gi + 1, 0, { id: uid(), items: [it] }); persistW(); rerender(); } }
      : next ? { label: `Superset with ${exName(next.items[0].exId)}`, icon: 'link', fn: () => { g.items.push(...next.items); w.groups.splice(gi + 1, 1); persistW(); rerender(); } } : null,
    canUp ? { label: 'Move up', icon: 'up', fn: move(-1) } : null,
    canDown ? { label: 'Move down', icon: 'down', fn: move(1) } : null,
    { label: g.items.length > 1 ? 'Add to superset' : 'Make superset', icon: 'link', fn: () => ACT['ss-add'](el) },
    { label: 'Log', icon: 'chart', fn: () => showExercise(it.exId) },
    { label: 'Delete exercise', icon: 'trash', danger: true, fn: async () => {
      if (it.sets.some((s) => s.done) && !(await confirmBox(`Remove ${exName(it.exId)} and its logged sets?`, 'Remove', true))) return;
      g.items = g.items.filter((x) => x !== it);
      if (!g.items.length) w.groups = w.groups.filter((x) => x !== g);
      persistW(); rerender();
    } },
  ]);
};
/* Workout ⋯ menu: reorder exercises, save as routine, delete. */
ACT['w-menu'] = () => {
  const w = curW(); if (!w) return;
  const edit = view.mode === 'edit';
  actionSheet('', [
    w.groups.length > 1 ? { label: 'Reorder exercises', icon: 'list', fn: () => reorderSheet(w) } : null,
    w.groups.length ? { label: 'Save as routine', icon: 'save', fn: () => ACT['w-to-routine']() } : null,
    { label: edit ? 'Delete workout' : 'Discard workout', icon: 'trash', danger: true, fn: () => (edit ? ACT['w-delete']() : ACT.discard()) },
  ]);
};
function reorderSheet(w) {
  const list = () => w.groups.map((g, gi) => `<div class="ro-row" data-gi="${gi}">
      <span class="ro-name">${g.items.map((it) => esc(exName(it.exId))).join(' <span class="faint">+</span> ')}</span>
      <button class="icon-btn" data-ro="-1" ${gi === 0 ? 'disabled' : ''} aria-label="Move up">${IC.up}</button>
      <button class="icon-btn" data-ro="1" ${gi === w.groups.length - 1 ? 'disabled' : ''} aria-label="Move down">${IC.down}</button>
    </div>`).join('');
  const sheet = openModal(`<h3>${IC.list}</h3><div class="ro-list">${list()}</div>`, { onClose: () => rerender() });
  sheet.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ro]'); if (!b) return;
    moveIn(w.groups, w.groups[+b.closest('[data-gi]').dataset.gi], +b.dataset.ro);
    persistW();
    sheet.querySelector('.ro-list').innerHTML = list();
  });
}
ACT.detail = (el) => go('detail', { id: el.dataset.id });
ACT['w-edit'] = () => {
  const w = S.workouts.find((x) => x.id === view.id);
  editing = clone(w);
  go('workout', { mode: 'edit', id: w.id });
};
ACT['edit-cancel'] = () => { const id = editing?.id; editing = null; go('detail', { id }); };
ACT['edit-save'] = () => {
  const i = S.workouts.findIndex((x) => x.id === editing.id);
  if (i < 0) return;
  const old = S.workouts[i];
  for (const g of editing.groups) {
    for (const it of g.items) { for (const s of it.sets) s.done = isFilled(s, exType(it.exId)); it.sets = it.sets.filter((s) => s.done); }
    g.items = g.items.filter((it) => it.sets.length);
  }
  editing.groups = editing.groups.filter((g) => g.items.length);
  markExDirty([...new Set([...exIdsOf(old), ...exIdsOf(editing)])]);
  markDay(old.start, editing.start);
  editing.noteName = uniqueNoteName(editing);
  editing.dirty = true;
  S.workouts[i] = editing;
  const id = editing.id;
  editing = null;
  save();
  go('detail', { id });
  toast('Workout updated');
  if (S.settings.autoSync && !S.active) sync();
};
ACT['w-delete'] = async () => {
  const id = view.mode === 'edit' ? editing.id : view.id;
  const w = S.workouts.find((x) => x.id === id);
  if (!w || !(await confirmBox(`Delete “${w.name}” from ${fmtDay(w.start)}?${w.fileId ? ' Its note in Drive goes to the Drive trash.' : ''}`, 'Delete', true))) return;
  if (w.fileId) S.trash.push(w.fileId);
  markExDirty(exIdsOf(w));
  markDay(w.start);
  S.workouts = S.workouts.filter((x) => x.id !== id);
  editing = null;
  save();
  go('history');
  if (S.settings.autoSync && !S.active) sync();
};
ACT['w-share'] = async () => {
  const w = S.workouts.find((x) => x.id === view.id);
  await shareText(`${w.noteName || noteSafe(w.name)}.md`, workoutMd(w));
};
ACT['w-to-routine'] = async () => {
  const w = view.name === 'workout' ? curW() : S.workouts.find((x) => x.id === view.id);
  const name = await promptBox('Routine name', w.name);
  if (!name) return;
  S.routines.push({
    id: uid(), name, notes: '',
    groups: w.groups.map((g) => ({
      id: uid(),
      items: g.items.map((it) => {
        const work = it.sets.filter((s) => s.type !== 'W');
        const reps = work.map((s) => num(s.reps)).filter((r) => r != null);
        return { id: uid(), exId: it.exId, warmup: it.sets.length - work.length, working: work.length,
          reps: reps.length ? (Math.min(...reps) === Math.max(...reps) ? String(reps[0]) : `${Math.min(...reps)}-${Math.max(...reps)}`) : '' };
      }),
    })),
  });
  save();
  toast(`Routine “${name}” saved`);
};

ACT['routine-new'] = () => { rEdit = { id: uid(), name: '', notes: '', groups: [], isNew: true }; go('routine'); };
ACT['routine-edit'] = (el) => { const r = S.routines.find((x) => x.id === el.dataset.id); rEdit = clone(r); go('routine'); };
ACT['r-cancel'] = () => { rEdit = null; go('train'); };
ACT['r-save'] = () => {
  const r = rEdit;
  r.name = r.name.trim() || 'Routine';
  r.groups = r.groups.filter((g) => g.items.length);
  const isNew = r.isNew; delete r.isNew;
  if (isNew) S.routines.push(r);
  else S.routines[S.routines.findIndex((x) => x.id === r.id)] = r;
  rEdit = null; save(); go('train'); toast('Routine saved');
};
ACT['r-delete'] = async () => {
  if (!(await confirmBox(`Delete routine “${rEdit.name}”? Logged workouts are kept.`, 'Delete', true))) return;
  S.routines = S.routines.filter((x) => x.id !== rEdit.id);
  rEdit = null; save(); go('train');
};
const newRItem = (exId) => ({ id: uid(), exId, warmup: 0, working: 3, reps: '', notes: '' });
ACT['r-add'] = async () => { const id = await pickExercise(); if (id) { rEdit.groups.push({ id: uid(), items: [newRItem(id)] }); rerender(); } };
ACT['rg-add'] = async (el) => { const { g } = rLocate(el); const id = await pickExercise('Add to superset'); if (id) { g.items.push({ ...newRItem(id), working: g.items[0].working }); rerender(); } };
ACT['rg-move'] = (el) => { const { g } = rLocate(el); moveIn(rEdit.groups, g, +el.dataset.d); rerender(); };
ACT['ri-remove'] = (el) => { const { g, it } = rLocate(el); g.items = g.items.filter((x) => x !== it); if (!g.items.length) rEdit.groups = rEdit.groups.filter((x) => x !== g); rerender(); };
ACT['ri-step'] = (el) => { const { it } = rLocate(el); const f = el.dataset.f; it[f] = Math.max(f === 'working' ? 1 : 0, Math.min(10, it[f] + +el.dataset.d)); rerender(); };

ACT['ex-new'] = async () => { const id = await editExercise(null); if (id) rerender(); };
ACT['ex-show'] = (el) => showExercise(el.dataset.id);

ACT['body-log'] = () => openBodyEditor(S.body.find((b) => b.date === ymd()) || null);
ACT['body-day'] = (el) => { const d = el.dataset.date; openBodyEditor(S.body.find((b) => b.date === d) || null, d); };
ACT['body-mode'] = (el) => { bodyMode = bodyMode === el.dataset.m ? 'list' : el.dataset.m; calOff = 0; rerender(); };
ACT['open-cal'] = (el) => { calOff = 0; go(el.dataset.v); };
function calSlide(d) {
  const g = document.querySelector('.calpage .cal-grid'); if (!g) return;
  g.animate(reduceMotion() ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: `translateX(${d > 0 ? -24 : 24}px)` }, { opacity: 1, transform: 'translateX(0)' }], { duration: 200, easing: EASE_OUT });
}
ACT['cal-nav'] = (el) => { const d = +el.dataset.d; if (calOff + d < 0) return; calOff += d; rerender(); calSlide(d); };
ACT['cal-day'] = (el) => {
  const ws = trainedDays()[el.dataset.date] || [];
  if (ws.length === 1) return go('detail', { id: ws[0].id });
  actionSheet(fmtDay(parseYmd(el.dataset.date).getTime()), ws.map((w) => ({ label: w.name, fn: () => go('detail', { id: w.id }) })));
};
ACT.noop = () => {};
ACT['graph-range'] = (el) => { S.settings.graphRange = el.dataset.r; save(); rerender(); };
ACT['body-edit'] = (el) => openBodyEditor(S.body.find((b) => b.id === el.dataset.id));
async function openBodyEditor(b, forDate = null) {
  const res = await checkInSheet({ title: b ? 'Edit check-in' : 'Check-in', ok: 'Save', weight: b?.weight ?? null, notes: b?.notes ?? '', date: b?.date || forDate || ymd(), del: !!b });
  if (!res) return;
  if (res.delete) {
    S.body = S.body.filter((x) => x !== b);
    markDay(b.date);
  } else {
    const date = res.date || ymd();
    const clash = S.body.find((x) => x.date === date && x !== b);
    if (clash) return toast('There is already a check-in for that date');
    if (b) markDay(b.date);
    const target = b || upsertBody(date, {});
    target.date = date;
    markDay(date);
    Object.assign(target, { weight: res.weight, notes: (res.notes || '').trim(), dirty: true });
  }
  save(); rerender();
  if (S.settings.autoSync && !S.active) sync();
}

ACT.connect = () => { S.pendingSync = true; save(); startAuth(true); };
ACT.sync = () => sync({ interactive: true });
ACT.disconnect = async () => {
  if (!(await confirmBox('Disconnect Google Drive? Your notes stay in Drive and your data stays on this phone.', 'Disconnect'))) return;
  const tok = getToken();
  if (tok) fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(tok)}`, { method: 'POST' }).catch(() => {});
  localStorage.removeItem(TOKEN_KEY);
  S.drive.email = null;
  save(); rerender();
};
ACT.restore = () => restoreFromDrive();
ACT['test-sound'] = () => { unlockAudio(); setTimeout(beep, 50); };
ACT.export = async () => {
  await shareText(`training-backup-${ymd()}.json`, JSON.stringify(backupData(), null, 1), 'application/json');
};
ACT.import = () => {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'application/json,.json';
  inp.onchange = async () => {
    try {
      const data = JSON.parse(await inp.files[0].text());
      await applyBackup(data);
    } catch (e) { toast(`Could not read that file: ${e.message}`); }
  };
  inp.click();
};
ACT.erase = async () => {
  if (!(await confirmBox('Erase every workout, exercise and setting on this phone? Notes already in Google Drive are not touched.', 'Erase everything', true))) return;
  if (!(await confirmBox('This cannot be undone. Really erase?', 'Yes, erase', true))) return;
  localStorage.removeItem(STORE_KEY); localStorage.removeItem(TOKEN_KEY);
  S = defaultState(); save(); go('train');
};

/* ---------- text bindings (no re-render while typing) ---------- */
const BIND = {};
BIND['set-f'] = (el) => {
  const { it, s } = locate(el);
  if (!s) return;
  const f = el.dataset.f;
  s[f] = f === 'time' ? el.value.trim() : el.value.trim().replace(',', '.');
  setChanged(it, s, false); persistW();
};
BIND['set-notes'] = (el) => { const { it, s } = locate(el); if (s) { s.notes = el.value; if (exType(it.exId) === 'n') setChanged(it, s, false); persistW(); } autoGrow(el); };
BIND['w-name'] = (el) => { const w = curW(); if (w) { w.name = el.value.trim() || 'Workout'; persistW(); } };
BIND['w-time'] = () => {
  const w = curW(); const box = document.querySelector('.wk-box'); if (!w || !box) return;
  const live = view.mode !== 'edit';
  const d = box.querySelector('[data-k=d]')?.value || ymd(new Date(w.start));
  const sv = box.querySelector('[data-k=s]').value, ev = box.querySelector('[data-k=e]').value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !/^\d{2}:\d{2}/.test(sv)) return;
  const ns = parseYmd(d); ns.setHours(+sv.slice(0, 2), +sv.slice(3, 5), 0, 0);
  if (live && ns.getTime() > Date.now()) { toast('Start time is in the future'); box.querySelector('[data-k=s]').value = hm(new Date(w.start)); return; }
  let ne = null;
  if (/^\d{2}:\d{2}/.test(ev)) { ne = parseYmd(d); ne.setHours(+ev.slice(0, 2), +ev.slice(3, 5), 0, 0); if (ne <= ns) ne.setDate(ne.getDate() + 1); }
  else if (!live) ne = w.end ? new Date(w.end) : null;
  // keep the exact start (with seconds) unless the date or start time was actually changed
  if (ymd(ns) !== ymd(new Date(w.start)) || sv.slice(0, 5) !== hm(new Date(w.start))) w.start = ns.getTime();
  w.end = ne ? ne.getTime() : null;
  box.querySelector('.wk-end-clear')?.toggleAttribute('hidden', !w.end);
  persistW(); tick();
};
ACT['w-end-clear'] = () => {
  const w = curW(); if (!w) return;
  w.end = null; persistW();
  const box = document.querySelector('.wk-box');
  box.querySelector('[data-k=e]').value = ''; box.querySelector('.wk-end-clear').hidden = true; tick();
};
BIND['w-notes'] = (el) => { const w = curW(); if (w) { w.notes = el.value; persistW(); } autoGrow(el); };
BIND['r-name'] = (el) => { rEdit.name = el.value; };
BIND['r-notes'] = (el) => { rEdit.notes = el.value; };
BIND['ri-notes'] = (el) => { const { it } = rLocate(el); if (it) it.notes = el.value; autoGrow(el); };
BIND['ex-search'] = (el) => { exSearch = el.value; $('#ex-list').innerHTML = exListHtml(); };
BIND.setting = (el) => { S.settings[el.dataset.k] = el.checked; save(); if (el.dataset.k === 'wakeLock') (el.checked ? acquireWakeLock() : releaseWakeLock()); };
BIND['setting-text'] = (el) => {
  S.settings[el.dataset.k] = el.value.trim(); saveSoon();
  const btn = document.querySelector('[data-act=connect]');
  if (btn && el.dataset.k === 'clientId') btn.disabled = !el.value.trim();
};
BIND['setting-num'] = (el) => { S.settings[el.dataset.k] = +el.value; save(); };
function autoGrow(el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight + 2}px`; }

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.closest('.sheet')) return;
  const fn = ACT[el.dataset.act];
  if (fn) { e.preventDefault(); fn(el, e); }
});
document.addEventListener('input', (e) => { const b = e.target.dataset?.bind; if (b && BIND[b]) BIND[b](e.target, e); });
document.addEventListener('pointerdown', unlockAudio, { passive: true });

/* Swipe the calendar sideways to change month. */
let calSwipe = null;
document.addEventListener('pointerdown', (e) => { if (e.target.closest('.calpage .cal-grid')) calSwipe = { x: e.clientX, y: e.clientY }; });
document.addEventListener('pointerup', (e) => {
  if (!calSwipe) return;
  const dx = e.clientX - calSwipe.x, dy = e.clientY - calSwipe.y; calSwipe = null;
  if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
  const d = dx > 0 ? 1 : -1;
  if (calOff + d < 0) return;
  swallowClick = true; setTimeout(() => { swallowClick = false; }, 50);
  calOff += d; rerender(); calSlide(d);
});

/* Swipe left to delete (sets, exercises, workouts, check-ins, routines, library). Deletes right away with Undo.
   The row follows the finger 1:1; vertical drags still scroll the page. */
let swipe = null, swallowClick = false;
const undoToast = (msg, undo) => toast(msg, 4500, { label: 'Undo', fn: () => { undo(); save(); rerender(); } });
const SWIPE_DEL = {
  set: (body) => { const { it, s } = locate(body); if (it && s) deleteSetWithUndo(it, s); },
  item: (body) => {
    const { w, g, it } = locate(body); if (!w || !g || !it) return;
    const gi = w.groups.indexOf(g), ii = g.items.indexOf(it);
    g.items.splice(ii, 1);
    const dropped = !g.items.length; if (dropped) w.groups.splice(gi, 1);
    persistW(); rerender();
    toast('Exercise removed', 4500, { label: 'Undo', fn: () => { if (dropped) w.groups.splice(gi, 0, g); g.items.splice(ii, 0, it); persistW(); rerender(); } });
  },
  workout: (body, id) => {
    const i = S.workouts.findIndex((x) => x.id === id); if (i < 0) return;
    const [w] = S.workouts.splice(i, 1);
    if (w.fileId) S.trash.push(w.fileId);
    markExDirty(exIdsOf(w)); markDay(w.start); save(); rerender();
    undoToast('Workout deleted', () => {
      if (w.fileId && S.trash.includes(w.fileId)) S.trash = S.trash.filter((x) => x !== w.fileId);
      else if (w.fileId) { delete w.fileId; w.dirty = true; }   // already trashed in Drive: write it again
      S.workouts.splice(Math.min(i, S.workouts.length), 0, w); markExDirty(exIdsOf(w)); markDay(w.start);
    });
  },
  body: (body, id) => {
    const i = S.body.findIndex((x) => x.id === id); if (i < 0) return;
    const [b] = S.body.splice(i, 1); markDay(b.date); save(); rerender();
    undoToast('Check-in deleted', () => { S.body.splice(Math.min(i, S.body.length), 0, b); markDay(b.date); });
  },
  routine: (body, id) => {
    const i = S.routines.findIndex((x) => x.id === id); if (i < 0) return;
    const [r] = S.routines.splice(i, 1); save(); rerender();
    undoToast('Routine deleted', () => S.routines.splice(Math.min(i, S.routines.length), 0, r));
  },
  ritem: (body) => {
    const { g, it } = rLocate(body); if (!g || !it) return;
    const gi = rEdit.groups.indexOf(g), ii = g.items.indexOf(it);
    g.items.splice(ii, 1);
    const dropped = !g.items.length; if (dropped) rEdit.groups.splice(gi, 1);
    rerender();
    toast('Exercise removed', 4500, { label: 'Undo', fn: () => { if (dropped) rEdit.groups.splice(gi, 0, g); g.items.splice(ii, 0, it); rerender(); } });
  },
  exercise: (body, id) => {
    const ex = exById(id); if (!ex) return;
    const used = S.workouts.some((w) => exIdsOf(w).includes(id));
    if (used) {   // keep history: hide it from the list instead
      ex.archived = true; save(); rerender();
      return undoToast('Exercise hidden', () => { ex.archived = false; });
    }
    const i = S.exercises.indexOf(ex), before = clone(S.routines);
    S.exercises.splice(i, 1);
    for (const r of S.routines) { for (const g of r.groups) g.items = g.items.filter((x) => x.exId !== id); r.groups = r.groups.filter((g) => g.items.length); }
    save(); rerender();
    undoToast('Exercise deleted', () => { S.exercises.splice(Math.min(i, S.exercises.length), 0, ex); S.routines = before; });
  },
};
document.addEventListener('pointerdown', (e) => {
  const wrap = e.target.closest('.swipe');
  if (!wrap || (e.pointerType === 'mouse' && e.button !== 0)) return;
  if (e.target.matches('input, textarea, select') && e.target === document.activeElement) return;   // let a focused field select text
  const body = wrap.querySelector(':scope > .swipe-body'); if (!body) return;
  swipe = { wrap, body, x: e.clientX, y: e.clientY, dx: 0, horiz: null, id: e.pointerId, lx: e.clientX, lt: e.timeStamp, v: 0,
    limit: Math.min(110, wrap.offsetWidth * 0.32) };
});
document.addEventListener('pointermove', (e) => {
  if (!swipe || e.pointerId !== swipe.id) return;
  const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
  if (swipe.horiz === null && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
    swipe.horiz = Math.abs(dx) > Math.abs(dy) && dx < 0;
    if (swipe.horiz) { swipe.wrap.classList.add('dragging'); document.activeElement?.blur?.(); }
  }
  if (!swipe.horiz) return;
  const dt = e.timeStamp - swipe.lt; if (dt > 0) { swipe.v = (e.clientX - swipe.lx) / dt; swipe.lx = e.clientX; swipe.lt = e.timeStamp; }
  swipe.dx = dx < 0 ? dx : dx * 0.2;   // a little give to the right, none past it
  swipe.body.style.transition = 'none';
  swipe.body.style.transform = `translateX(${swipe.dx}px)`;
  swipe.wrap.classList.toggle('armed', swipe.dx < -swipe.limit);
});
const endSwipe = (e) => {
  if (!swipe || e.pointerId !== swipe.id) return;
  const sw = swipe; swipe = null;
  if (!sw.horiz) return;
  swallowClick = true; setTimeout(() => { swallowClick = false; }, 60);
  sw.wrap.classList.remove('dragging');
  const commit = e.type === 'pointerup' && (sw.dx < -sw.limit || (sw.v < -0.6 && sw.dx < -40));
  if (!commit) {
    sw.body.style.transition = `transform 220ms ${EASE_OUT}`;
    sw.body.style.transform = '';
    sw.wrap.classList.remove('armed');
    return;
  }
  // slide out, close the gap, then delete
  sw.wrap.classList.add('armed');
  const done = () => SWIPE_DEL[sw.wrap.dataset.del]?.(sw.body, sw.wrap.dataset.delId);
  if (reduceMotion()) return done();
  sw.body.style.transition = `transform 180ms ${EASE_OUT}`;
  sw.body.style.transform = 'translateX(-105%)';
  setTimeout(() => {
    const h = sw.wrap.offsetHeight;
    sw.wrap.animate([{ height: `${h}px`, opacity: 1 }, { height: '0px', opacity: 0, marginTop: '0px', marginBottom: '0px' }], { duration: 180, easing: EASE_OUT, fill: 'forwards' })
      .finished.then(done, done);
  }, 160);
};
document.addEventListener('pointerup', endSwipe);
document.addEventListener('pointercancel', endSwipe);
document.addEventListener('touchstart', () => {}, { passive: true });   // lets :active press states show on iOS

/* Block iOS's swipe-from-the-left-edge "go back". Only touches that start inside the 16px page
   margin are stopped, and nothing tappable sits there. */
const EDGE_PX = 16;
document.addEventListener('touchstart', (e) => {
  const t = e.touches[0];
  if (!t || t.clientX >= EDGE_PX || e.touches.length !== 1) return;
  if (e.target.closest?.('#tabs, #timer-bar')) return;   // these reach the edge: keep their taps
  e.preventDefault();
}, { passive: false });

/* iPhone home-screen app: after the keyboard closes, iOS can leave the page shifted and the
   bottom bars (tabs, timer) lifted off the bottom edge. Put the page back and re-pin the bars. */
function reanchorBars() {
  if (document.activeElement?.matches?.('input, textarea, select')) return;   // keyboard still open
  const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  window.scrollTo(0, Math.min(window.scrollY, max));
  for (const el of [$('#tabs'), $('#timer-bar')]) {
    if (!el) continue;
    el.style.display = 'none'; void el.offsetHeight; el.style.display = '';   // force iOS to recompute its position
  }
}
let reanchorT;
const reanchorSoon = (ms = 120) => { clearTimeout(reanchorT); reanchorT = setTimeout(reanchorBars, ms); };
/* While the keyboard is up, the bottom bars step aside (they'd otherwise ride on top of the keyboard)
   and the extra bottom space reserved for them goes away, so the page can't scroll past its end. */
const isTypingField = (el) => el?.matches?.('input:not([type=checkbox]):not([type=radio]):not([type=button]), textarea, select');
document.addEventListener('focusin', (e) => { if (isTypingField(e.target)) document.body.classList.add('kb-open'); });
document.addEventListener('focusout', () => {
  setTimeout(() => { if (!isTypingField(document.activeElement)) { document.body.classList.remove('kb-open'); reanchorBars(); } }, 60);
});
window.visualViewport?.addEventListener('resize', () => reanchorSoon(80));
window.addEventListener('orientationchange', () => reanchorSoon(300));
document.addEventListener('click', (e) => { if (swallowClick) { e.stopPropagation(); e.preventDefault(); } }, true);
document.addEventListener('focusin', (e) => { if (e.target.classList?.contains('set-in')) setTimeout(() => e.target.select(), 0); });

/* ============================== sharing / backup ============================== */
async function shareText(filename, text, type = 'text/markdown') {
  try {
    const file = new File([text], filename, { type });
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: filename }); return; }
  } catch (e) { if (e.name === 'AbortError') return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
function backupData() {
  return { app: 'training-log', v: 1, exportedAt: new Date().toISOString(), exercises: S.exercises, routines: S.routines, workouts: S.workouts, body: S.body, drive: { ...S.drive, email: undefined, needsInteractive: undefined } };
}
async function applyBackup(data) {
  if (data?.app !== 'training-log' || !Array.isArray(data.workouts)) throw new Error('not a Training Log backup');
  const ok = await confirmBox(`Replace the data on this phone with this backup? It has ${data.workouts.length} workouts, ${data.exercises.length} exercises and ${data.body?.length || 0} check-ins.`, 'Replace data', true);
  if (!ok) return;
  S.exercises = data.exercises; S.routines = data.routines || []; S.workouts = data.workouts; S.body = data.body || [];
  if (data.drive) S.drive = { ...S.drive, ...data.drive, email: S.drive.email, needsInteractive: S.drive.needsInteractive };
  S.active = null; S.timer = null;
  migrateToDayNotes(true);
  save(); go('train'); toast('Backup restored');
}

/* ============================== Markdown for Obsidian ============================== */
const yq = (s) => JSON.stringify(String(s));           // a JSON string is a valid YAML scalar
const cell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');
const link = (name, alias) => `[[${noteSafe(name)}${alias ? `\\|${alias}` : ''}]]`;

function workoutMd(w) {
  const st = wStats(w);
  const start = new Date(w.start), end = w.end ? new Date(w.end) : null;
  const routine = S.routines.find((r) => r.id === w.routineId);
  const fm = ['---', 'type: workout', `date: ${ymd(start)}`, `start: ${ymd(start)}T${hm(start)}`,
    end ? `end: ${ymd(end)}T${hm(end)}` : null, `name: ${yq(w.name)}`, routine ? `routine: ${yq(routine.name)}` : null,
    `duration_min: ${st.mins}`,
    'exercises:', ...exIdsOf(w).map((id) => `  - ${yq(`[[${noteSafe(exName(id))}]]`)}`),
    `day: ${yq(`[[${dayNoteName(ymd(start))}]]`)}`, 'tags:', '  - workout', '---'];
  const out = [...fm.filter((l) => l !== null), '', `# ${w.name}`, '',
    `Part of [[${dayNoteName(ymd(start))}]]`, '',
    `${fmtDayLong(w.start)} · ${hm(start)}${end ? `–${hm(end)}` : ''} · ${fmtDur(st.mins)}`, ''];
  if (w.notes.trim()) out.push(...w.notes.trim().split('\n').map((l) => `> ${l}`), '');
  const table = (it) => {
    const et = exType(it.exId);
    const labels = setLabels(it.sets);
    const cols = { kg: 'kg', reps: 'Reps', time: 'Time', dist: 'Distance (m)' };
    const fs = EX_TYPES[et].f;
    const head = ['Set', ...fs.map((f) => cols[f]), 'Notes'];
    const rows = [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`];
    it.sets.forEach((s, i) => {
      const type = s.type === 'W' ? 'W (warm-up)' : s.type === 'D' ? 'D (drop)' : s.type === 'F' ? `${labels[i]} (failure)` : labels[i];
      const vals = fs.map((f) => (f === 'time' ? fmtTime(parseTime(s.time)) : num(s[f]) ?? ''));
      rows.push(`| ${[type, ...vals, cell(s.notes || '')].join(' | ')} |`);
    });
    return rows;
  };
  w.groups.forEach((g, gi) => {
    const L = String.fromCharCode(65 + (gi % 26));
    const sub = (it, h) => {
      out.push(h, '');
      if (it.notes.trim()) out.push(...it.notes.trim().split('\n').map((l) => `> ${l}`), '');
      out.push(...table(it), '');
    };
    if (g.items.length > 1) {
      out.push(`## Superset ${L}: ${g.items.map((it) => exName(it.exId)).join(' + ')}`, '');
      g.items.forEach((it, ii) => sub(it, `### ${L}${ii + 1}. ${link(exName(it.exId))}`));
    } else sub(g.items[0], `## ${link(exName(g.items[0].exId))}`);
  });
  out.push('%% Written by the Training Log app. Edits made here are replaced if you edit this workout in the app. %%', '');
  return out.join('\n');
}

function exerciseMd(ex, hist) {
  let best = null;
  for (const h of hist) { const b = bestSetOf(h.it.sets); if (b && (!best || b.v > best.v)) best = b; }
  const fm = ['---', 'type: exercise',
    `sessions: ${hist.length}`, hist[0] ? `last_done: ${ymd(new Date(hist[0].w.start))}` : null,
    best?.v ? `best_set: ${yq(setStr({ ...best.s, type: 'N' }))}` : null,
    `measures: ${yq(EX_TYPES[EX_TYPES[ex.type] ? ex.type : 'wr'].label)}`,
    'tags:', '  - exercise', '---'].filter((l) => l !== null);
  const out = [...fm, '', `# ${ex.name}`, ''];
  if (ex.notes) out.push(`> **Notes:** ${ex.notes.replace(/\n/g, ' ')}`, '');
  const et = EX_TYPES[ex.type] ? ex.type : 'wr';
  out.push('## History', '', '| Date | Sets | Notes |', '|---|---|---|');
  for (const h of hist) {
    const sets = h.it.sets.filter((s) => s.done && s.type !== 'W').map((s) => setStr(s, et)).join(', ');
    const when = new Date(h.w.start).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
    const dl = h.w.noteName ? `[[${h.w.noteName}\\|${when}]]` : when;
    out.push(`| ${dl} | ${cell(sets)} | ${cell(h.it.notes)} |`);
  }
  out.push('', '%% Written by the Training Log app and rewritten on every sync. Keep your own notes in a separate note. %%', '');
  return out.join('\n');
}

function dayMd(date, b, ws) {
  const stats = ws.map(wStats);
  const weight = b?.weight ?? null;
  const fm = ['---', 'type: day', `date: ${date}`, weight != null ? `weight_kg: ${weight}` : null,
    `trained: ${ws.length > 0}`, `workout_count: ${ws.length}`];
  if (ws.length) {
    fm.push('workouts:', ...ws.map((w) => `  - ${yq(`[[${w.noteName}]]`)}`),
      `duration_min: ${stats.reduce((n, x) => n + x.mins, 0)}`);
  }
  fm.push('tags:', '  - day', '  - body', '---');
  const out = [...fm.filter((l) => l !== null), '', `# ${parseYmd(date).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}`, '',
    [weight != null ? `**Weight** ${fmtN(weight)} kg` : '**Weight** –',
      ws.length ? `**Trained** ${ws.length > 1 ? `${ws.length} sessions` : 'yes'}` : '**Rest day**'].join(' · '), ''];
  if (b?.notes?.trim()) out.push('## Check-in notes', '', b.notes.trim(), '');
  if (ws.length) {
    out.push('## Training', '');
    ws.forEach((w) => out.push(`![[${w.noteName}]]`, ''));
  }
  out.push('%% Written by the Training Log app and rewritten whenever this day changes in the app. Keep your own notes in a separate note. %%', '');
  return out.join('\n');
}

/* Version 1.0 wrote check-ins to Body/<date>.md. Move them into day notes once, and bin the old files. */
function migrateToDayNotes(force = false) {
  if (S.daysV >= 1 && !force) return;
  const dates = new Set([...S.body.map((b) => b.date), ...S.workouts.map((w) => ymd(new Date(w.start)))]);
  for (const b of S.body) { if (b.fileId) { S.trash.push(b.fileId); delete b.fileId; } }
  if (S.drive.folders?.body) { S.trash.push(S.drive.folders.body); delete S.drive.folders.body; }
  S.workouts.forEach((w) => { w.dirty = true; });   // adds the day link to each workout note
  markDay(...dates);
  S.daysV = 1;
}

function dashboardMd() {
  const q = (s) => ['```dataview', s, '```', ''].join('\n');
  return ['---', 'tags:', '  - training', '---', '', '# Training Dashboard', '',
    'These tables need the **Dataview** community plugin (Settings → Community plugins → Browse → Dataview). The app creates this note once and never overwrites it, so edit it as you like.', '',
    '## Recent workouts', '',
    q('TABLE WITHOUT ID file.link AS Workout, date AS Date, start AS Start, end AS End, duration_min AS Min\nFROM #workout\nSORT date DESC\nLIMIT 20'),
    '## Workouts per week', '',
    q('TABLE WITHOUT ID Week, length(rows) AS Workouts, sum(rows.duration_min) AS Minutes\nFROM #workout\nGROUP BY dateformat(date, "kkkk-\'W\'WW") AS Week\nSORT Week DESC\nLIMIT 12'),
    '## Days: bodyweight & training', '',
    q('TABLE WITHOUT ID file.link AS Day, weight_kg AS "Weight kg", choice(trained, "✓", "rest") AS Trained\nFROM #day\nSORT date DESC\nLIMIT 30'),
    '## Exercises', '',
    q('TABLE WITHOUT ID file.link AS Exercise, measures AS Type, sessions AS Sessions, last_done AS "Last done"\nFROM #exercise\nSORT file.name ASC'),
  ].join('\n');
}

/* ============================== Google Drive sync ============================== */
function redirectUri() { return location.origin + location.pathname.replace(/index\.html$/, ''); }
function getToken() {
  try { const t = JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null'); if (t && t.exp > Date.now() + 60000) return t.token; } catch { /* ignore */ }
  return null;
}
function startAuth(interactive) {
  if (!S.settings.clientId) { toast('Add your Google Client ID in Settings first'); return go('settings'); }
  if (location.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(location.hostname)) { toast('Google sign-in only works when the app is opened from an https:// address'); return; }
  const nonce = uid();
  localStorage.setItem(AUTH_TRY_KEY, JSON.stringify({ nonce, at: Date.now(), interactive }));
  localStorage.setItem(VIEW_KEY, JSON.stringify(view.name === 'workout' || view.name === 'routine' ? { name: view.name === 'workout' && view.mode !== 'edit' ? 'workout' : 'train' } : view));
  const p = new URLSearchParams({ client_id: S.settings.clientId, redirect_uri: redirectUri(), response_type: 'token', scope: DRIVE_SCOPE, include_granted_scopes: 'true', state: nonce });
  if (!interactive) { p.set('prompt', 'none'); if (S.drive.email) p.set('login_hint', S.drive.email); }
  save();
  location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${p}`);
}
function handleAuthReturn() {
  const h = location.hash;
  if (!h.includes('access_token=') && !h.includes('error=')) return null;
  const p = new URLSearchParams(h.slice(1));
  history.replaceState(null, '', location.pathname + location.search);
  let tryInfo = null;
  try { tryInfo = JSON.parse(localStorage.getItem(AUTH_TRY_KEY) || 'null'); } catch { /* ignore */ }
  try { const v = JSON.parse(localStorage.getItem(VIEW_KEY) || 'null'); if (v?.name && VIEWS[v.name]) view = v; } catch { /* ignore */ }
  localStorage.removeItem(VIEW_KEY);
  if (!tryInfo || p.get('state') !== tryInfo.nonce) return { error: 'state_mismatch' };
  if (p.get('access_token')) {
    if (!(p.get('scope') || DRIVE_SCOPE).includes('drive.file')) return { error: 'drive_permission_not_granted' };
    localStorage.setItem(TOKEN_KEY, JSON.stringify({ token: p.get('access_token'), exp: Date.now() + (+p.get('expires_in') || 3600) * 1000 }));
    S.drive.needsInteractive = false;
    return { ok: true };
  }
  return { error: p.get('error') || 'unknown_error', silent: !tryInfo.interactive };
}

async function gfetch(path, opts = {}) {
  const tok = getToken();
  if (!tok) throw Object.assign(new Error('Not signed in'), { status: 401 });
  const url = path.startsWith('http') ? path : `https://www.googleapis.com/drive/v3/${path}`;
  const headers = { Authorization: `Bearer ${tok}`, ...(typeof opts.body === 'string' && !opts.headers ? { 'Content-Type': 'application/json' } : {}), ...(opts.headers || {}) };
  const res = await fetch(url, { ...opts, headers });
  if (!res.ok) {
    let msg = res.statusText;
    try { const j = await res.json(); msg = j.error?.message || msg; } catch { /* ignore */ }
    throw Object.assign(new Error(msg || `HTTP ${res.status}`), { status: res.status });
  }
  if (opts.text) return res.text();
  return res.status === 204 ? null : res.json();
}
const qstr = (s) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
async function ensureFolder(name, parentId, cachedId) {
  if (cachedId) {
    try { const f = await gfetch(`files/${cachedId}?fields=id,trashed`); if (!f.trashed) return cachedId; } catch (e) { if (e.status !== 404) throw e; }
  }
  const q = `name='${qstr(name)}' and mimeType='${FOLDER_MIME}' and trashed=false${parentId ? ` and '${parentId}' in parents` : ''}`;
  const r = await gfetch(`files?q=${encodeURIComponent(q)}&fields=files(id)&spaces=drive`);
  if (r.files?.length) return r.files[0].id;
  const f = await gfetch('files?fields=id', { method: 'POST', body: JSON.stringify({ name, mimeType: FOLDER_MIME, ...(parentId ? { parents: [parentId] } : {}) }) });
  return f.id;
}
/* Id of a file this app already made with that name in that folder (e.g. by another phone), or null. */
async function findFile(name, parent) {
  const q = `name='${qstr(name)}' and '${parent}' in parents and trashed=false`;
  const r = await gfetch(`files?q=${encodeURIComponent(q)}&fields=files(id)&orderBy=modifiedTime desc&spaces=drive`);
  return r.files?.[0]?.id || null;
}
async function upsertFile({ id, name, parent, content, mime = 'text/markdown', reuse = false }) {
  if (!id && reuse) id = await findFile(name, parent);
  const meta = id ? { name } : { name, parents: [parent], mimeType: mime };
  const boundary = `tl${uid()}`;
  const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n`
    + `--${boundary}\r\nContent-Type: ${mime}; charset=UTF-8\r\n\r\n${content}\r\n--${boundary}--`;
  const url = `https://www.googleapis.com/upload/drive/v3/files${id ? `/${id}` : ''}?uploadType=multipart&fields=id`;
  try {
    const r = await gfetch(url, { method: id ? 'PATCH' : 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body });
    return r.id;
  } catch (e) {
    if (id && e.status === 404) return upsertFile({ name, parent, content, mime });
    throw e;
  }
}

async function sync({ interactive = false } = {}) {
  if (syncing) return;
  if (!S.settings.clientId) { if (interactive) { toast('Add your Google Client ID in Settings first'); go('settings'); } return; }
  if (!navigator.onLine) { S.pendingSync = true; save(); if (interactive) toast('You are offline. It will sync when you are back online.'); return; }
  if (!getToken()) {
    S.pendingSync = true; save();
    let last = null;
    try { last = JSON.parse(localStorage.getItem(AUTH_TRY_KEY) || 'null'); } catch { /* ignore */ }
    const recentTry = last && Date.now() - last.at < 120000;
    if (interactive) startAuth(!S.drive.email || S.drive.needsInteractive);
    else if (S.drive.email && !S.drive.needsInteractive && !recentTry && !S.active) startAuth(false);
    else rerender();
    return;
  }
  syncing = true; rerender();
  try {
    const about = await gfetch('about?fields=user(emailAddress)');
    S.drive.email = about.user?.emailAddress || S.drive.email;
    const root = S.drive.rootId = await ensureFolder(S.settings.folderName || 'Training', null, S.drive.rootId);
    const folder = async (k, name) => (S.drive.folders[k] = await ensureFolder(name, root, S.drive.folders[k]));
    const fW = await folder('workouts', 'Workouts');
    const fD = await folder('days', 'Days');
    const fE = await folder('exercises', 'Exercises');
    save();
    for (const id of [...S.trash]) {
      try { await gfetch(`files/${id}`, { method: 'PATCH', body: JSON.stringify({ trashed: true }) }); } catch (e) { if (e.status !== 404 && e.status !== 403) throw e; }
      S.trash = S.trash.filter((x) => x !== id); save();
    }
    let n = 0;
    for (const w of S.workouts.filter((x) => x.dirty)) {
      if (!w.noteName) w.noteName = uniqueNoteName(w);
      w.fileId = await upsertFile({ id: w.fileId, name: `${w.noteName}.md`, parent: fW, content: workoutMd(w) });
      w.dirty = false; n++; save();
    }
    for (const date of [...S.dirtyDays]) {
      const b = S.body.find((x) => x.date === date), ws = workoutsOn(date), id = S.drive.dayFiles[date];
      if (b || ws.length) {
        ws.forEach((w) => { if (!w.noteName) w.noteName = uniqueNoteName(w); });
        S.drive.dayFiles[date] = await upsertFile({ id, name: `${dayNoteName(date)}.md`, parent: fD, content: dayMd(date, b, ws), reuse: true });
      } else if (id) {
        try { await gfetch(`files/${id}`, { method: 'PATCH', body: JSON.stringify({ trashed: true }) }); } catch (e) { if (e.status !== 404 && e.status !== 403) throw e; }
        delete S.drive.dayFiles[date];
      }
      if (b) b.dirty = false;
      S.dirtyDays = S.dirtyDays.filter((x) => x !== date); save();
    }
    for (const exId of [...S.dirtyEx]) {
      const ex = exById(exId);
      if (ex) {
        const hist = exHistory(exId);
        if (hist.length || S.drive.exFiles[exId]) {
          S.drive.exFiles[exId] = await upsertFile({ id: S.drive.exFiles[exId], name: `${noteSafe(ex.name)}.md`, parent: fE, content: exerciseMd(ex, hist), reuse: true });
        }
      }
      S.dirtyEx = S.dirtyEx.filter((x) => x !== exId); save();
    }
    if (!S.drive.dashboardId) {
      // Never overwrite a dashboard that already exists: the user may have edited it in Obsidian.
      S.drive.dashboardId = await findFile('Training Dashboard.md', root)
        || await upsertFile({ name: 'Training Dashboard.md', parent: root, content: dashboardMd() });
    }
    S.drive.backupId = await upsertFile({ id: S.drive.backupId, name: 'training-data.json', parent: root, content: JSON.stringify(backupData()), mime: 'application/json', reuse: true });
    S.drive.lastSync = Date.now();
    S.pendingSync = false; authProblem = null;
    save();
    toast(n ? `Synced ${n} workout${n > 1 ? 's' : ''} to Google Drive` : 'Synced to Google Drive');
  } catch (e) {
    console.error(e);
    S.pendingSync = true; save();
    if (e.status === 401) {
      localStorage.removeItem(TOKEN_KEY);
      syncing = false;
      if (interactive) return startAuth(false);
    } else toast(`Sync failed: ${e.message}`, 4000);
  } finally {
    syncing = false;
    rerender();
  }
}

async function restoreFromDrive() {
  if (!getToken()) { S.pendingSync = true; save(); return startAuth(!S.drive.email); }
  try {
    const root = await ensureFolder(S.settings.folderName || 'Training', null, S.drive.rootId);
    const q = `name='training-data.json' and '${root}' in parents and trashed=false`;
    const r = await gfetch(`files?q=${encodeURIComponent(q)}&fields=files(id,modifiedTime)&orderBy=modifiedTime desc`);
    if (!r.files?.length) return toast('No backup found in your Drive folder yet');
    const data = JSON.parse(await gfetch(`files/${r.files[0].id}?alt=media`, { text: true }));
    await applyBackup(data);
  } catch (e) {
    if (e.status === 401) { localStorage.removeItem(TOKEN_KEY); return startAuth(false); }
    toast(`Restore failed: ${e.message}`, 4000);
  }
}

/* Remove the starter exercises (and the example routine) from older installs.
   Anything already logged, used in one of your routines, or synced to Drive is kept. */
function removeOldPresets() {
  if (S.presetsV >= 1) return;
  S.presetsV = 1;
  S.routines = S.routines.filter((r) => r.name !== 'Example – Upper');
  const names = new Set(OLD_PRESETS.map((x) => x[0]));
  const used = new Set();
  for (const w of [...S.workouts, ...(S.active ? [S.active] : [])]) for (const it of allItems(w)) used.add(it.exId);
  for (const r of S.routines) for (const g of r.groups) for (const it of g.items) used.add(it.exId);
  const drop = S.exercises.filter((e) => names.has(e.name) && !used.has(e.id) && !S.drive.exFiles[e.id]).map((e) => e.id);
  S.exercises = S.exercises.filter((e) => !drop.includes(e.id));
  S.dirtyEx = S.dirtyEx.filter((id) => !drop.includes(id));
  if (drop.length) S.pendingSync = true;
}

/* ============================== start ============================== */
function init() {
  if (!localStorage.getItem(STORE_KEY) || !S.presetsV) { removeOldPresets(); save(); }
  if (!S.daysV) { migrateToDayNotes(); save(); }
  const auth = handleAuthReturn();
  if (auth?.error) {
    const quiet = ['interaction_required', 'login_required', 'consent_required', 'access_denied'];
    if (auth.silent && quiet.includes(auth.error)) S.drive.needsInteractive = true;
    authProblem = auth.error;
    if (!(auth.silent && quiet.includes(auth.error))) toast(`Google sign-in did not finish (${auth.error.replace(/_/g, ' ')})`, 4000);
    save();
  }
  render();
  setInterval(tick, 250);
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
  navigator.storage?.persist?.().catch?.(() => {});
  if (auth?.ok) { authProblem = null; sync(); }
  else if (!auth && S.pendingSync && !S.active) sync();
  window.addEventListener('online', () => { if (S.pendingSync && !S.active) sync(); });
  if (S.active) acquireWakeLock();
}
init();
