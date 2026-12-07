'use strict';
/* Training Log: an offline workout tracker that syncs Markdown notes to Google Drive for Obsidian.
   Everything is stored on the phone (localStorage) first; Drive is a copy for Obsidian and backup. */

const VERSION = '1.1.0';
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
const fmtDay = (ts) => new Date(ts).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const fmtDayLong = (ts) => new Date(ts).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const fmtClock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return h ? `${h}:${pad(m)}:${pad(x)}` : `${m}:${pad(x)}`; };
const fmtSec = (sec) => `${Math.floor(sec / 60)}:${pad(sec % 60)}`;
const clone = (o) => JSON.parse(JSON.stringify(o));
const byName = (a, b) => a.name.localeCompare(b.name);
const e1rm = (kg, reps) => (!kg || !reps ? 0 : reps === 1 ? kg : kg * (1 + reps / 30));

/* ============================== seed data ============================== */
const MUSCLES = ['Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Quads', 'Hamstrings', 'Glutes', 'Calves', 'Core', 'Full body', 'Cardio', 'Other'];
const EQUIPMENT = ['Barbell', 'Dumbbell', 'Cable', 'Machine', 'Bodyweight', 'Kettlebell', 'Band', 'Smith machine', 'Other'];
const REST_OPTIONS = [30, 45, 60, 75, 90, 120, 150, 180, 240, 300];
const SEED = [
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
  const exercises = SEED.map(([name, muscle, equipment, rest]) => ({ id: uid(), name, muscle, equipment, rest, notes: '' }));
  const idOf = (n) => exercises.find((e) => e.name === n).id;
  const item = (n, warmup, working, reps) => ({ exId: idOf(n), warmup, working, reps });
  return {
    v: 1,
    settings: { clientId: '', folderName: 'Training', autoRest: true, sound: true, wakeLock: true, autoSync: true, defaultRest: 120 },
    exercises,
    routines: [{
      id: uid(), name: 'Example – Upper', notes: 'Edit or delete me. Pull-ups and dips are a superset.',
      groups: [
        { id: uid(), items: [item('Bench Press', 2, 3, '6-8')] },
        { id: uid(), items: [item('Pull-up', 0, 3, '8-10'), item('Dips', 0, 3, '8-10')] },
        { id: uid(), items: [item('Lateral Raise', 0, 3, '12-15')] },
      ],
    }],
    workouts: [], body: [], active: null, timer: null,
    drive: { email: null, rootId: null, folders: {}, backupId: null, dashboardId: null, exFiles: {}, dayFiles: {}, lastSync: null, needsInteractive: false },
    dirtyEx: [], dirtyDays: [], daysV: 1, trash: [], pendingSync: false,
  };
}

/* ============================== state ============================== */
function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const s = JSON.parse(raw);
      const d = defaultState();
      return { ...d, daysV: 0, ...s, settings: { ...d.settings, ...s.settings }, drive: { ...d.drive, ...s.drive } };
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
const restOf = (id) => exById(id)?.rest ?? S.settings.defaultRest;
const SET_TYPES = { W: 'Warm-up', N: 'Working', D: 'Drop set', F: 'To failure' };
const setClass = (t) => (t === 'F' ? 'N' : t);
const mkSet = (type = 'N') => ({ id: uid(), type, kg: '', reps: '', done: false });

function setLabels(sets) {
  let n = 0;
  return sets.map((s) => (s.type === 'W' ? 'W' : s.type === 'D' ? 'D' : (n++, s.type === 'F' ? 'F' : String(n))));
}
function setStr(s) {
  const kg = num(s.kg), reps = num(s.reps);
  let t = kg != null && reps != null ? `${fmtN(kg)}×${fmtN(reps)}` : reps != null ? `${fmtN(reps)} reps` : kg != null ? `${fmtN(kg)} kg` : '—';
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
  return { id: uid(), exId, notes: '', target: tpl?.reps || '', sets: sets.length ? sets : [mkSet('N')] };
}
function newWorkout(r) {
  const w = { id: uid(), name: r ? r.name : 'Workout', routineId: r?.id || null, start: Date.now(), end: null, energy: null, bodyweight: null, notes: '', groups: [] };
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

/* ============================== UI infrastructure ============================== */
let view = { name: 'train' };
let editing = null;   // copy of a past workout being edited
let rEdit = null;     // copy of a routine being edited
let exSearch = '';
let syncing = false;
let authProblem = null;

function go(name, params = {}) { view = { name, ...params }; render(); window.scrollTo(0, 0); }
function render() {
  const fn = VIEWS[view.name] || VIEWS.train;
  $('#app').innerHTML = fn();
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
const TAB_OF = { train: 'train', workout: 'train', routine: 'train', history: 'history', detail: 'history', exercises: 'exercises', body: 'body', settings: 'settings' };
function renderTabs() {
  const cur = TAB_OF[view.name] || 'train';
  const pending = unsyncedCount() > 0 && S.settings.clientId;
  const tabs = [['train', 'Train'], ['history', 'History'], ['exercises', 'Exercises'], ['body', 'Body'], ['settings', 'Settings']];
  $('#tabs').innerHTML = tabs.map(([k, l]) => `
    <button data-act="tab" data-tab="${k}" class="${cur === k ? 'on' : ''}" aria-label="${l}">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg>
      ${k === 'settings' && pending ? '<i class="dot"></i>' : ''}${l}
    </button>`).join('');
}

const modals = [];
function openModal(html, { tall = false, onClose } = {}) {
  const ov = document.createElement('div');
  ov.className = 'overlay';
  ov.innerHTML = `<div class="sheet ${tall ? 'tall' : ''}" role="dialog" aria-modal="true"><div class="grab"></div>${html}</div>`;
  ov.addEventListener('click', (e) => { if (e.target === ov) closeModal(); });
  $('#modal-root').appendChild(ov);
  modals.push({ ov, onClose });
  return ov.firstElementChild;
}
function closeModal(result) {
  const m = modals.pop();
  if (!m) return;
  m.ov.remove();
  m.onClose?.(result);
}
function actionSheet(title, actions) {
  const sheet = openModal(`${title ? `<h3>${esc(title)}</h3>` : ''}<div class="sheet-actions">
    ${actions.filter(Boolean).map((a, i) => `<button class="btn ${a.danger ? 'danger' : ''} ${a.on ? 'primary' : ''}" data-i="${i}">${esc(a.label)}</button>`).join('')}
    <button class="btn" data-i="cancel" style="justify-content:center">Cancel</button></div>`);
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
function toast(msg, ms = 2400) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, ms);
}

/* Energy + bodyweight check-in (used when starting a workout and on the Body tab). */
function checkInSheet({ title, ok, energy = null, weight = null, notes = null, date = null, del = false }) {
  return new Promise((res) => {
    let e = energy;
    const last = latestBodyweight();
    const sheet = openModal(`<h3>${esc(title)}</h3>
      ${date !== null ? `<label class="field">Date<input class="input" type="date" data-k="date" value="${esc(date)}"></label>` : ''}
      <div class="field mt" style="display:block;margin-bottom:6px;font-size:13px;font-weight:600;color:var(--muted)">Energy <span class="faint">(1 = drained · 10 = flying)</span></div>
      <div class="energy-row">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `<button data-m="e" data-v="${n}" class="${n === e ? 'on' : ''}">${n}</button>`).join('')}</div>
      <label class="field mt">Bodyweight (kg)
        <input class="input" data-k="weight" inputmode="decimal" value="${weight != null ? esc(weight) : ''}" placeholder="${last != null ? `Last: ${fmtN(last)} kg` : 'Optional'}"></label>
      ${notes !== null ? `<label class="field mt">Notes<textarea class="input" data-k="notes" placeholder="Sleep, soreness, stress…">${esc(notes)}</textarea></label>` : ''}
      <div class="stack mt"><button class="btn primary lg block" data-m="ok">${esc(ok)}</button>
      ${del ? '<button class="btn danger block" data-m="del">Delete entry</button>' : ''}</div>`, { onClose: (r) => res(r ?? null) });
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
    <defs><linearGradient id="g" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#d4ff4f" stop-opacity=".22"/><stop offset="1" stop-color="#d4ff4f" stop-opacity="0"/></linearGradient></defs>
    <line x1="${L}" x2="${W - R}" y1="${y(hi - pd)}" y2="${y(hi - pd)}" stroke="#2c3039" stroke-dasharray="3 4"/>
    <line x1="${L}" x2="${W - R}" y1="${y(lo + pd)}" y2="${y(lo + pd)}" stroke="#2c3039" stroke-dasharray="3 4"/>
    <text x="${L - 6}" y="${y(hi - pd) + 4}" text-anchor="end">${fmtN(round(hi - pd))}</text>
    <text x="${L - 6}" y="${y(lo + pd) + 4}" text-anchor="end">${fmtN(round(lo + pd))}</text>
    <path class="ar" d="${area}"/><path class="ln" d="${d}"/>
    <circle class="pt" cx="${x(points.length - 1)}" cy="${y(last.y)}" r="4"/>
    <text x="${L}" y="${H - 4}">${esc(points[0].label)}</text>
    <text x="${W - R}" y="${H - 4}" text-anchor="end">${esc(last.label)}</text>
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

VIEWS.train = () => {
  const a = S.active;
  const last = latestWorkout();
  const ws = weekStart();
  const week = S.workouts.filter((w) => w.start >= ws);
  const weekSets = week.reduce((n, w) => n + wStats(w).working, 0);
  const bw = latestBodyweight();
  const routineSub = (r) => r.groups.map((g) => g.items.map((i) => exName(i.exId)).join(' + ')).join(' · ') || 'No exercises yet';
  return `
  <div class="topbar"><h1>Train</h1><button class="icon-btn" data-act="timer-tool" aria-label="Open timer">⏱</button></div>
  ${syncBanner()}
  ${a ? `<div class="hero">
      <div class="muted small">In progress · <span class="elapsed" data-elapsed>${fmtClock(Date.now() - a.start)}</span></div>
      <div class="big mt-s">${esc(a.name)}</div>
      <div class="muted small mt-s">${wStats(a).sets} of ${wStats(a).total} sets done</div>
      <button class="btn primary lg block mt" data-act="resume">Resume workout</button></div>`
    : `<div class="hero">
      <div class="big">Ready to train?</div>
      <div class="muted small mt-s">${last ? `Last session: ${esc(last.name)} · ${fmtDay(last.start)}` : 'Pick a routine below or start from scratch.'}</div>
      <button class="btn primary lg block mt" data-act="start" data-id="">Start empty workout</button></div>`}
  <div class="stat-grid mt">
    <div class="stat"><div class="v">${week.length}</div><div class="k">Workouts this week</div></div>
    <div class="stat"><div class="v">${weekSets}</div><div class="k">Working sets this week</div></div>
    <div class="stat"><div class="v">${bw != null ? fmtN(bw) : '—'}</div><div class="k">Bodyweight (kg)</div></div>
  </div>
  <div class="section-title row"><span class="grow">Routines</span><button class="btn ghost small" data-act="routine-new">+ New routine</button></div>
  ${S.routines.length ? `<div class="list">${S.routines.map((r) => `
    <div class="list-item">
      <button class="plain grow" data-act="routine-edit" data-id="${r.id}">
        <div class="title">${esc(r.name)}</div><div class="sub">${esc(routineSub(r))}</div></button>
      <button class="btn small primary" data-act="start" data-id="${r.id}">Start</button>
    </div>`).join('')}</div>`
    : '<div class="card empty">No routines yet. Create one to start workouts faster.</div>'}`;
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
    <div class="topbar">
      <button class="icon-btn" data-act="${edit ? 'edit-cancel' : 'tab'}" data-tab="train" aria-label="Back">‹</button>
      <h2><button class="plain" data-act="w-rename" style="font-weight:700;font-size:19px">${esc(w.name)} <span class="faint" style="font-size:14px">✎</span></button></h2>
      ${edit ? '<button class="btn primary small" data-act="edit-save">Save</button>'
    : '<button class="btn primary small" data-act="finish">Finish</button>'}
    </div>
    <div class="wk-meta">
      ${edit ? `<button data-act="w-date">${fmtDay(w.start)}</button>`
    : `<button data-act="timer-tool"><span class="elapsed" data-elapsed>${fmtClock(Date.now() - w.start)}</span></button>`}
      <button data-act="w-checkin">Energy <b>${w.energy ?? '–'}</b></button>
      <button data-act="w-checkin">BW <b>${w.bodyweight != null ? fmtN(w.bodyweight) : '–'}</b></button>
      <button>Sets <b>${st.sets}/${st.total}</b></button>
      <button>Vol <b>${fmtInt(st.volume)}</b></button>
    </div>
  </div>
  ${w.groups.length ? w.groups.map((g, gi) => groupHtml(w, g, gi)).join('') : '<div class="card empty">Add your first exercise.</div>'}
  <button class="btn primary block lg mt" data-act="ex-add">+ Add exercise</button>
  <label class="field mt">Workout notes
    <textarea class="input" data-bind="w-notes" placeholder="How did it go?">${esc(w.notes)}</textarea></label>
  <div class="stack mt">
    ${edit ? '<button class="btn danger block" data-act="w-delete">Delete workout</button>'
    : '<button class="btn danger block" data-act="discard">Discard workout</button>'}
  </div>`;
};

function groupHtml(w, g, gi) {
  const ss = g.items.length > 1;
  const L = String.fromCharCode(65 + (gi % 26));
  return `<section class="group ${ss ? 'superset' : ''}" data-gid="${g.id}">
    ${ss ? `<div class="ss-label">Superset ${L} <span class="faint" style="text-transform:none;letter-spacing:0;font-weight:600">· rest after ${L}${g.items.length}</span></div>` : ''}
    ${g.items.map((it, ii) => exHtml(w, g, it, ss ? `${L}${ii + 1}` : '')).join('')}
    <div class="group-foot">
      <button data-act="ss-add">${ss ? '+ Add to superset' : '+ Make superset'}</button>
      <button data-act="g-move" data-d="-1" aria-label="Move up">↑</button>
      <button data-act="g-move" data-d="1" aria-label="Move down">↓</button>
    </div>
  </section>`;
}

function exHtml(w, g, it, tag) {
  const ex = exById(it.exId);
  const prev = previousFor(it.exId, w.start);
  const labels = setLabels(it.sets);
  const meta = [ex?.muscle, `rest ${fmtSec(restOf(it.exId))}`, it.target ? `target ${it.target}` : '', prev ? `last ${fmtDay(prev.w.start)}` : 'first time'].filter(Boolean).join(' · ');
  const rows = it.sets.map((s, si) => {
    const p = prev ? prevSetFor(prev.it.sets, it.sets, si) : null;
    // Placeholder: last session's matching set, else the previous set in this session.
    const earlier = it.sets.slice(0, si).reverse().find((x) => setClass(x.type) === setClass(s.type) && (x.kg !== '' || x.reps !== ''));
    const phKg = p && num(p.kg) != null ? fmtN(num(p.kg)) : earlier ? earlier.kg : '';
    const targetReps = s.type !== 'W' && it.target ? (String(it.target).match(/\d+/) || [''])[0] : '';
    const phReps = p && num(p.reps) != null ? fmtN(num(p.reps)) : earlier?.reps || targetReps;
    return `<div class="set-row ${s.done ? 'done' : ''}" data-sid="${s.id}">
      <button class="set-badge t-${s.type}" data-act="set-menu" aria-label="${SET_TYPES[s.type]} set, options">${labels[si]}</button>
      <div class="prev">${p ? esc(setStr(p)) : '—'}</div>
      <input class="set-in" inputmode="decimal" data-bind="set-kg" value="${esc(s.kg)}" placeholder="${esc(phKg)}" aria-label="Weight in kg">
      <input class="set-in" inputmode="numeric" data-bind="set-reps" value="${esc(s.reps)}" placeholder="${esc(phReps)}" aria-label="Reps">
      <button class="check" data-act="set-done" aria-label="Mark set done" aria-pressed="${s.done}">✓</button>
    </div>`;
  }).join('');
  return `<div class="ex" data-iid="${it.id}">
    <div class="ex-head">
      <button class="ex-name" data-act="ex-menu">${tag ? `<span class="tag">${tag}</span>` : ''}${esc(ex?.name || 'Unknown')}<span class="meta">${esc(meta)}</span></button>
    </div>
    ${ex?.notes ? `<div class="prev-note"><b>Cues:</b> ${esc(ex.notes)}</div>` : ''}
    ${prev?.it.notes ? `<div class="prev-note"><b>Last time:</b> ${esc(prev.it.notes)}</div>` : ''}
    <div class="sets">
      <div class="set-head"><span>Set</span><span>Previous</span><span>kg</span><span>Reps</span><span></span></div>
      ${rows}
    </div>
    <div class="ex-actions">
      <button class="btn small" data-act="set-add" data-type="W">+ Warm-up</button>
      <button class="btn small" data-act="set-add" data-type="N">+ Set</button>
    </div>
    <textarea class="ex-notes" rows="1" data-bind="it-notes" placeholder="Notes for ${esc(ex?.name || 'this exercise')}…">${esc(it.notes)}</textarea>
  </div>`;
}

VIEWS.history = () => {
  const ws = [...S.workouts].sort((a, b) => b.start - a.start);
  let month = '';
  const parts = [];
  for (const w of ws) {
    const m = new Date(w.start).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    if (m !== month) { if (month) parts.push('</div>'); parts.push(`<div class="section-title">${esc(m)}</div><div class="list">`); month = m; }
    const st = wStats(w);
    parts.push(`<button class="list-item" data-act="detail" data-id="${w.id}">
      <div class="grow"><div class="title">${esc(w.name)}</div>
      <div class="sub">${fmtDay(w.start)} · ${st.mins} min · ${st.working} sets · ${fmtInt(st.volume)} kg${w.energy != null ? ` · energy ${w.energy}` : ''}</div></div>
      ${S.settings.clientId ? (w.dirty ? '<span class="pill warm">not synced</span>' : '<span class="pill accent">synced</span>') : ''}
      <span class="chev">›</span></button>`);
  }
  if (month) parts.push('</div>');
  return `<div class="topbar"><h1>History</h1></div>${syncBanner()}
    ${ws.length ? parts.join('') : '<div class="card empty">No workouts yet. Finished sessions show up here.</div>'}`;
};

VIEWS.detail = () => {
  const w = S.workouts.find((x) => x.id === view.id);
  if (!w) { view = { name: 'history' }; return VIEWS.history(); }
  const st = wStats(w);
  const end = w.end ? new Date(w.end) : null;
  return `
  <div class="topbar"><button class="icon-btn" data-act="tab" data-tab="history" aria-label="Back">‹</button><h2>${esc(w.name)}</h2>
    <button class="btn small" data-act="w-edit">Edit</button></div>
  <div class="muted">${fmtDayLong(w.start)} · ${hm(new Date(w.start))}${end ? `–${hm(end)}` : ''}</div>
  <div class="stat-grid mt">
    <div class="stat"><div class="v">${st.mins}</div><div class="k">Minutes</div></div>
    <div class="stat"><div class="v">${st.working}</div><div class="k">Working sets</div></div>
    <div class="stat"><div class="v">${fmtInt(st.volume)}</div><div class="k">Volume (kg)</div></div>
    <div class="stat"><div class="v">${w.energy ?? '–'}</div><div class="k">Energy</div></div>
    <div class="stat"><div class="v">${w.bodyweight != null ? fmtN(w.bodyweight) : '–'}</div><div class="k">Bodyweight</div></div>
    <div class="stat"><div class="v">${st.sets - st.working}</div><div class="k">Warm-up sets</div></div>
  </div>
  ${w.notes ? `<div class="prev-note mt" style="font-size:15px;color:var(--text)">${esc(w.notes)}</div>` : ''}
  <div class="card mt">
    ${w.groups.map((g, gi) => {
    const L = String.fromCharCode(65 + (gi % 26));
    return g.items.map((it, ii) => {
      const labels = setLabels(it.sets);
      const best = bestSetOf(it.sets);
      return `<div class="detail-ex">
        <div class="row"><span class="grow name">${g.items.length > 1 ? `<span class="faint">${L}${ii + 1}</span> ` : ''}${esc(exName(it.exId))}</span>
        ${best?.v && !isBW(it.exId) ? `<span class="pill">e1RM ${fmtN(round(best.v))}</span>` : ''}</div>
        <div class="detail-sets">${it.sets.map((s, si) => `<span class="${s.type === 'W' ? 'w' : ''}">${labels[si]} · ${esc(setStr({ ...s, type: 'N' }))}</span>`).join('')}</div>
        ${it.notes ? `<div class="muted small mt-s">${esc(it.notes)}</div>` : ''}
      </div>`;
    }).join('');
  }).join('')}
  </div>
  <div class="stack mt">
    ${S.settings.clientId ? `<div class="muted small center">${w.dirty ? 'Not synced to Drive yet' : 'Synced to Google Drive'}</div>` : ''}
    <button class="btn block" data-act="w-share">Share as Markdown note</button>
    <button class="btn block" data-act="w-to-routine">Save as routine</button>
    <button class="btn danger block" data-act="w-delete">Delete workout</button>
  </div>`;
};

VIEWS.exercises = () => `
  <div class="topbar"><h1>Exercises</h1><button class="btn small primary" data-act="ex-new">+ New</button></div>
  <input class="input search" data-bind="ex-search" value="${esc(exSearch)}" placeholder="Search exercises" autocomplete="off">
  <div id="ex-list">${exListHtml()}</div>`;

function exListHtml() {
  const q = exSearch.trim().toLowerCase();
  const xs = S.exercises.filter((e) => !e.archived && (!q || e.name.toLowerCase().includes(q) || e.muscle.toLowerCase().includes(q) || e.equipment.toLowerCase().includes(q)));
  if (!xs.length) return '<div class="card empty mt">No exercises match. Tap “+ New” to create one.</div>';
  const muscles = [...MUSCLES, ...new Set(xs.map((e) => e.muscle).filter((m) => !MUSCLES.includes(m)))];
  return muscles.map((m) => {
    const list = xs.filter((e) => e.muscle === m).sort(byName);
    if (!list.length) return '';
    return `<div class="section-title">${esc(m)}</div><div class="list">${list.map((e) => {
      const h = exHistory(e.id);
      return `<button class="list-item" data-act="ex-show" data-id="${e.id}"><div class="grow">
        <div class="title">${esc(e.name)}</div><div class="sub">${esc(e.equipment)} · rest ${fmtSec(e.rest)}${h.length ? ` · ${h.length} session${h.length > 1 ? 's' : ''}, last ${fmtDay(h[0].w.start)}` : ''}</div>
        </div><span class="chev">›</span></button>`;
    }).join('')}</div>`;
  }).join('');
}

VIEWS.body = () => {
  const list = [...S.body].sort((a, b) => b.date.localeCompare(a.date));
  const pts = [...S.body].filter((b) => b.weight != null).sort((a, b) => a.date.localeCompare(b.date)).slice(-60)
    .map((b) => ({ label: parseYmd(b.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }), y: b.weight }));
  const today = S.body.find((b) => b.date === ymd());
  return `
  <div class="topbar"><h1>Body</h1></div>
  <button class="btn primary lg block" data-act="body-log">${today ? 'Update today’s check-in' : 'Log today’s weight & energy'}</button>
  ${pts.length >= 2 ? `<div class="section-title">Bodyweight trend</div><div class="card">${lineChart(pts)}</div>` : ''}
  <div class="section-title">Check-ins</div>
  ${list.length ? `<div class="list">${list.map((b) => `
    <button class="list-item" data-act="body-edit" data-id="${b.id}"><div class="grow">
      <div class="title">${parseYmd(b.date).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</div>
      <div class="sub">${b.weight != null ? `${fmtN(b.weight)} kg` : 'No weight'}${b.energy != null ? ` · energy ${b.energy}/10` : ''}${b.notes ? ` · ${esc(b.notes)}` : ''}</div>
    </div>${S.settings.clientId && b.dirty ? '<span class="pill warm">not synced</span>' : ''}<span class="chev">›</span></button>`).join('')}</div>`
    : '<div class="card empty">No check-ins yet. Your bodyweight and energy are also saved when you start a workout.</div>'}`;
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
    <div class="muted small">The app creates a <b>${esc(st.folderName)}</b> folder in your Drive with <i>Days</i> (weight, energy and that day's workouts on one note), <i>Workouts</i> and <i>Exercises</i> notes, plus a <i>Training Dashboard</i>. It can only see files it creates. You can move the folder into your Obsidian vault in Drive and it will keep syncing.</div>
  </div>

  <div class="section-title">Workout</div>
  <div class="card">
    ${tog('autoRest', 'Start rest timer when a set is ticked', 'Supersets rest after the last exercise in the round')}
    ${tog('sound', 'Beep when rest is over', 'iPhone silent mode mutes this')}
    ${tog('wakeLock', 'Keep screen on during workouts')}
    ${tog('autoSync', 'Sync to Drive after each workout')}
    <label class="field mt-s">Default rest for new exercises
      <select class="input" data-bind="setting-num" data-k="defaultRest">${REST_OPTIONS.map((s) => `<option value="${s}" ${s === st.defaultRest ? 'selected' : ''}>${fmtSec(s)}</option>`).join('')}</select></label>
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
    <button class="icon-btn" data-act="r-cancel" aria-label="Cancel">‹</button>
    <h2>${r.isNew ? 'New routine' : 'Edit routine'}</h2>
    <button class="btn primary small" data-act="r-save">Save</button></div></div>
  <label class="field">Name<input class="input" data-bind="r-name" value="${esc(r.name)}" placeholder="e.g. Push Day"></label>
  <label class="field mt">Notes<textarea class="input" data-bind="r-notes" placeholder="Focus, progression scheme…">${esc(r.notes)}</textarea></label>
  ${r.groups.map((g, gi) => {
    const ss = g.items.length > 1, L = String.fromCharCode(65 + (gi % 26));
    return `<section class="group ${ss ? 'superset' : ''}" data-gid="${g.id}">
      ${ss ? `<div class="ss-label">Superset ${L}</div>` : ''}
      ${g.items.map((it, ii) => `<div class="ex" data-iid="${it.id || (it.id = uid())}">
        <div class="ex-head"><div class="ex-name" style="color:var(--text)">${ss ? `<span class="tag">${L}${ii + 1}</span>` : ''}${esc(exName(it.exId))}</div>
          <button class="icon-btn" data-act="ri-remove" aria-label="Remove exercise" style="width:36px;height:36px;font-size:16px">✕</button></div>
        <div class="row mt-s" style="flex-wrap:wrap;gap:12px">
          <div class="row" style="gap:6px"><span class="muted small">Warm-up</span><span class="stepper"><button data-act="ri-step" data-f="warmup" data-d="-1">−</button><span>${it.warmup}</span><button data-act="ri-step" data-f="warmup" data-d="1">+</button></span></div>
          <div class="row" style="gap:6px"><span class="muted small">Working</span><span class="stepper"><button data-act="ri-step" data-f="working" data-d="-1">−</button><span>${it.working}</span><button data-act="ri-step" data-f="working" data-d="1">+</button></span></div>
          <input class="input" data-bind="ri-reps" value="${esc(it.reps)}" placeholder="Reps e.g. 8-10" style="width:130px;min-height:38px;padding:6px 10px">
        </div></div>`).join('')}
      <div class="group-foot">
        <button data-act="rg-add">${ss ? '+ Add to superset' : '+ Make superset'}</button>
        <button data-act="rg-move" data-d="-1" aria-label="Move up">↑</button>
        <button data-act="rg-move" data-d="1" aria-label="Move down">↓</button>
      </div></section>`;
  }).join('')}
  <button class="btn primary block lg mt" data-act="r-add">+ Add exercise</button>
  ${r.isNew ? '' : '<button class="btn danger block mt" data-act="r-delete">Delete routine</button>'}`;
};

/* ============================== exercise picker / editor / detail ============================== */
function pickExercise(title = 'Add exercise') {
  return new Promise((res) => {
    let q = '';
    const sheet = openModal(`<h3>${esc(title)}</h3>
      <input class="input search" data-k="q" placeholder="Search or create…" autocomplete="off">
      <div data-k="list" class="mt-s"></div>`, { tall: true, onClose: (r) => res(r ?? null) });
    const listEl = sheet.querySelector('[data-k=list]');
    const listHtml = (xs) => `<div class="list">${xs.map((e) => `<button class="list-item" data-m="pick" data-id="${e.id}">
      <div class="grow"><div class="title">${esc(e.name)}</div><div class="sub">${esc(e.muscle)} · ${esc(e.equipment)}</div></div></button>`).join('')}</div>`;
    const draw = () => {
      const ql = q.trim().toLowerCase();
      const all = S.exercises.filter((e) => !e.archived);
      let html = '';
      if (ql) {
        const m = all.filter((e) => e.name.toLowerCase().includes(ql) || e.muscle.toLowerCase().includes(ql)).sort(byName);
        if (!all.some((e) => e.name.toLowerCase() === ql)) html += `<button class="btn block" data-m="create">+ Create “${esc(q.trim())}”</button><div class="mt-s"></div>`;
        if (m.length) html += listHtml(m);
      } else {
        const recent = recentExIds(8).map(exById).filter((e) => e && !e.archived);
        if (recent.length) html += `<div class="section-title">Recent</div>${listHtml(recent)}`;
        const muscles = [...MUSCLES, ...new Set(all.map((e) => e.muscle).filter((x) => !MUSCLES.includes(x)))];
        for (const mu of muscles) {
          const xs = all.filter((e) => e.muscle === mu).sort(byName);
          if (xs.length) html += `<div class="section-title">${esc(mu)}</div>${listHtml(xs)}`;
        }
        html += '<button class="btn block mt" data-m="create">+ Create new exercise</button>';
      }
      listEl.innerHTML = html || '<div class="empty">No matches</div>';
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
    const v = ex || { name: prefillName, muscle: 'Chest', equipment: 'Barbell', rest: S.settings.defaultRest, notes: '' };
    const muscles = MUSCLES.includes(v.muscle) ? MUSCLES : [...MUSCLES, v.muscle];
    const rests = REST_OPTIONS.includes(v.rest) ? REST_OPTIONS : [...REST_OPTIONS, v.rest].sort((a, b) => a - b);
    const sheet = openModal(`<h3>${ex ? 'Edit exercise' : 'New exercise'}</h3>
      <div class="stack">
        <label class="field">Name<input class="input" data-k="name" value="${esc(v.name)}" placeholder="e.g. Incline Bench Press" autocomplete="off"></label>
        <div class="row">
          <label class="field grow">Muscle group<select class="input" data-k="muscle">${muscles.map((m) => `<option ${m === v.muscle ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></label>
          <label class="field grow">Equipment<select class="input" data-k="equipment">${EQUIPMENT.map((m) => `<option ${m === v.equipment ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></label>
        </div>
        <label class="field">Rest timer<select class="input" data-k="rest">${rests.map((s) => `<option value="${s}" ${s === v.rest ? 'selected' : ''}>${fmtSec(s)}</option>`).join('')}</select></label>
        <label class="field">Form cues / setup notes<textarea class="input" data-k="notes" placeholder="Seat height 4, elbows tucked…">${esc(v.notes)}</textarea></label>
        <button class="btn primary lg block" data-m="save">Save</button>
        ${ex ? '<button class="btn danger block" data-m="del">Delete exercise</button>' : ''}
      </div>`, { onClose: (r) => res(r ?? null) });
    const val = (k) => sheet.querySelector(`[data-k=${k}]`).value;
    sheet.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-m]');
      if (!b) return;
      if (b.dataset.m === 'save') {
        const name = val('name').trim();
        if (!name) return toast('Give the exercise a name');
        const dupe = S.exercises.find((x) => !x.archived && x.id !== id && x.name.toLowerCase() === name.toLowerCase());
        if (dupe) return toast('An exercise with that name already exists');
        const data = { name, muscle: val('muscle'), equipment: val('equipment'), rest: +val('rest'), notes: val('notes').trim() };
        let target = ex;
        if (target) {
          const renamed = target.name !== name;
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
  const pts = hist.slice(0, 40).reverse().map((h) => ({ label: new Date(h.w.start).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }), y: bestSetOf(h.it.sets)?.v || 0 })).filter((p) => p.y > 0).map((p) => ({ ...p, y: round(p.y) }));
  const sheet = openModal(`
    <div class="row"><h3 class="grow" style="margin:0">${esc(ex.name)}</h3><button class="btn small" data-m="edit">Edit</button></div>
    <div class="muted small mt-s">${esc(ex.muscle)} · ${esc(ex.equipment)} · rest ${fmtSec(ex.rest)}</div>
    ${ex.notes ? `<div class="prev-note mt-s"><b>Cues:</b> ${esc(ex.notes)}</div>` : ''}
    <div class="stat-grid mt">
      <div class="stat"><div class="v">${hist.length}</div><div class="k">Sessions</div></div>
      <div class="stat"><div class="v" style="font-size:16px">${best ? esc(setStr({ ...best.s, type: 'N' })) : '—'}</div><div class="k">Best set</div></div>
      <div class="stat"><div class="v">${best?.v ? fmtN(round(best.v)) : '—'}</div><div class="k">Est. 1RM (kg)</div></div>
    </div>
    ${pts.length >= 2 ? `<div class="section-title">Estimated 1RM per session</div><div class="card">${lineChart(pts)}</div>` : ''}
    <div class="section-title">History</div>
    ${hist.length ? `<div class="card">${hist.slice(0, 40).map((h) => {
    const labels = setLabels(h.it.sets);
    return `<div class="detail-ex"><div class="row"><span class="grow name">${fmtDay(h.w.start)}</span><span class="muted small">${esc(h.w.name)}</span></div>
        <div class="detail-sets">${h.it.sets.filter((s) => s.done).map((s) => `<span class="${s.type === 'W' ? 'w' : ''}">${labels[h.it.sets.indexOf(s)]} · ${esc(setStr({ ...s, type: 'N' }))}</span>`).join('')}</div>
        ${h.it.notes ? `<div class="muted small mt-s">${esc(h.it.notes)}</div>` : ''}</div>`;
  }).join('')}</div>` : '<div class="card empty">No sessions logged yet.</div>'}
    <button class="btn block mt" data-m="close">Close</button>`, { tall: true });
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
function startTimer(sec, label) {
  unlockAudio();
  S.timer = { end: Date.now() + sec * 1000, total: sec * 1000, label, fired: false };
  save();
  renderTimer();
}
function timerDone() {
  beep();
  navigator.vibrate?.([200, 100, 200]);
  const f = $('#flash');
  f.hidden = false; f.style.animation = 'none'; void f.offsetWidth; f.style.animation = '';
  setTimeout(() => { f.hidden = true; }, 1300);
}
function renderTimer() {
  const bar = $('#timer-bar');
  const t = S.timer;
  if (!t) { bar.hidden = true; return; }
  const left = t.end - Date.now();
  if (left <= 0 && !t.fired) { t.fired = true; save(); timerDone(); }
  if (left < -15000) { S.timer = null; save(); bar.hidden = true; return; }
  if (!bar.dataset.built) {
    bar.innerHTML = `<div class="row"><div class="grow"><div class="t" data-t></div><div class="lbl" data-l></div></div>
      <button class="btn small" data-act="timer-adj" data-d="-15">−15</button>
      <button class="btn small" data-act="timer-adj" data-d="15">+15</button>
      <button class="btn small" data-act="timer-skip">${'Skip'}</button></div><div class="bar" data-b></div>`;
    bar.dataset.built = '1';
  }
  bar.hidden = false;
  bar.classList.toggle('over', left <= 0);
  $('[data-t]', bar).textContent = left > 0 ? fmtClock(left + 999) : `+${fmtClock(-left)}`;
  $('[data-l]', bar).textContent = left > 0 ? `Rest · ${t.label || ''}` : 'Rest over. Next set!';
  $('[data-b]', bar).style.width = `${Math.max(0, Math.min(100, (left / t.total) * 100))}%`;
  $('[data-act=timer-skip]', bar).textContent = left > 0 ? 'Skip' : 'Done';
}
function tick() {
  renderTimer();
  if (S.active) {
    const txt = fmtClock(Date.now() - S.active.start);
    document.querySelectorAll('[data-elapsed]').forEach((el) => { if (view.mode !== 'edit') el.textContent = txt; });
  }
}
function timerTool() {
  const presets = [30, 45, 60, 90, 120, 150, 180, 240, 300];
  const sheet = openModal(`<h3>Timer</h3>
    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px">${presets.map((s) => `<button class="btn lg" data-m="go" data-s="${s}">${fmtSec(s)}</button>`).join('')}</div>
    <div class="row mt"><input class="input grow" data-k="min" inputmode="numeric" placeholder="min"><span class="muted">:</span>
      <input class="input grow" data-k="sec" inputmode="numeric" placeholder="sec"><button class="btn primary" data-m="custom">Start</button></div>
    ${S.timer ? '<button class="btn danger block mt" data-m="stop">Stop current timer</button>' : ''}`);
  sheet.addEventListener('click', (e) => {
    const b = e.target.closest('[data-m]');
    if (!b) return;
    if (b.dataset.m === 'go') { startTimer(+b.dataset.s, 'Timer'); closeModal(); }
    if (b.dataset.m === 'custom') {
      const s = (num(sheet.querySelector('[data-k=min]').value) || 0) * 60 + (num(sheet.querySelector('[data-k=sec]').value) || 0);
      if (s > 0) { startTimer(Math.round(s), 'Timer'); closeModal(); }
    }
    if (b.dataset.m === 'stop') { S.timer = null; save(); renderTimer(); closeModal(); }
  });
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
ACT.tab = (el) => { if (el.dataset.tab === 'exercises') exSearch = ''; go(el.dataset.tab); };
ACT['timer-tool'] = () => timerTool();
ACT['timer-adj'] = (el) => { if (!S.timer) return; S.timer.end += +el.dataset.d * 1000; S.timer.total = Math.max(S.timer.total, S.timer.end - Date.now()); if (S.timer.end > Date.now()) S.timer.fired = false; save(); renderTimer(); };
ACT['timer-skip'] = () => { S.timer = null; save(); renderTimer(); };
ACT.resume = () => { go('workout'); acquireWakeLock(); };
ACT.start = async (el) => {
  if (S.active) { toast('Finish or discard your current workout first'); return go('workout'); }
  const r = S.routines.find((x) => x.id === el.dataset.id);
  const res = await checkInSheet({ title: r ? `Start ${r.name}` : 'Start workout', ok: 'Start workout' });
  if (!res) return;
  const w = newWorkout(r);
  w.energy = res.energy; w.bodyweight = res.weight;
  if (res.weight != null || res.energy != null) upsertBody(ymd(), { weight: res.weight, energy: res.energy });
  S.active = w;
  save();
  go('workout');
  unlockAudio();
  acquireWakeLock();
};
ACT.finish = async () => {
  const w = S.active;
  const st = wStats(w);
  const loose = allItems(w).flatMap((it) => it.sets).filter((s) => !s.done && s.reps !== '').length;
  if (st.sets + loose === 0) {
    if (await confirmBox('No sets are ticked off yet. Discard this workout?', 'Discard workout', true)) {
      S.active = null; S.timer = null; save(); releaseWakeLock(); go('train');
    }
    return;
  }
  const emptyUnticked = st.total - st.sets - loose;
  const msg = `Finish workout? ${st.sets + loose} sets will be saved${loose ? ` (${loose} with reps entered but not ticked)` : ''}${emptyUnticked ? `; ${emptyUnticked} empty set${emptyUnticked > 1 ? 's' : ''} will be removed` : ''}.`;
  if (!(await confirmBox(msg, 'Finish & save'))) return;
  for (const g of w.groups) {
    for (const it of g.items) {
      for (const s of it.sets) if (!s.done && s.reps !== '') s.done = true;
      it.sets = it.sets.filter((s) => s.done);
    }
    g.items = g.items.filter((it) => it.sets.length);
  }
  w.groups = w.groups.filter((g) => g.items.length);
  w.end = Date.now();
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
ACT['w-checkin'] = async () => {
  const w = curW();
  const res = await checkInSheet({ title: 'Energy & bodyweight', ok: 'Save', energy: w.energy, weight: w.bodyweight });
  if (!res) return;
  w.energy = res.energy; w.bodyweight = res.weight;
  if (view.mode !== 'edit') upsertBody(ymd(new Date(w.start)), { weight: res.weight, energy: res.energy });
  markDay(w.start);
  persistW(); save(); rerender();
};
ACT['w-date'] = async () => {
  const w = curW();
  const v = await promptBox('Workout date (YYYY-MM-DD)', ymd(new Date(w.start)));
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return;
  const old = new Date(w.start), nd = parseYmd(v);
  nd.setHours(old.getHours(), old.getMinutes());
  const dur = (w.end || w.start) - w.start;
  w.start = nd.getTime(); w.end = w.start + dur;
  rerender();
};
ACT['ex-add'] = async () => {
  const w = curW();
  const id = await pickExercise();
  if (!id) return;
  w.groups.push({ id: uid(), items: [makeItem(id)] });
  persistW(); rerender();
  requestAnimationFrame(() => document.querySelector(`[data-gid="${w.groups[w.groups.length - 1].id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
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
  const type = el.dataset.type;
  if (type === 'W') {
    const lastW = it.sets.map((s) => s.type).lastIndexOf('W');
    it.sets.splice(lastW + 1, 0, mkSet('W'));
  } else it.sets.push(mkSet('N'));
  persistW(); rerender();
};
ACT['set-done'] = (el) => {
  const { g, it, s } = locate(el);
  if (!s) return;
  s.done = !s.done;
  if (s.done) {
    const row = el.closest('.set-row');
    const kgIn = row.querySelector('[data-bind=set-kg]'), rIn = row.querySelector('[data-bind=set-reps]');
    if (s.kg === '' && kgIn.placeholder) s.kg = kgIn.placeholder;
    if (s.reps === '' && rIn.placeholder) s.reps = rIn.placeholder;
    if (view.mode !== 'edit' && S.settings.autoRest && g.items[g.items.length - 1] === it) {
      const rest = Math.max(...g.items.map((i) => restOf(i.exId)));
      startTimer(s.type === 'W' ? Math.min(rest, 60) : rest, g.items.length > 1 ? 'Superset' : exName(it.exId));
    }
  }
  persistW(); rerender();
};
ACT['set-menu'] = (el) => {
  const { it, s } = locate(el);
  actionSheet('Set options', [
    ...Object.entries(SET_TYPES).map(([k, label]) => ({ label: `${s.type === k ? '✓ ' : ''}${label}`, on: s.type === k, fn: () => { s.type = k; persistW(); rerender(); } })),
    { label: 'Duplicate set', fn: () => { it.sets.splice(it.sets.indexOf(s) + 1, 0, { ...mkSet(s.type), kg: s.kg, reps: s.reps }); persistW(); rerender(); } },
    { label: 'Delete set', danger: true, fn: () => { it.sets = it.sets.filter((x) => x !== s); persistW(); rerender(); } },
  ]);
};
ACT['ex-menu'] = (el) => {
  const { w, g, it } = locate(el);
  const gi = w.groups.indexOf(g);
  const next = w.groups[gi + 1];
  actionSheet(exName(it.exId), [
    { label: 'History & progress', fn: () => showExercise(it.exId) },
    { label: 'Edit exercise (rest, cues)', fn: async () => { await editExercise(it.exId); rerender(); } },
    { label: 'Replace exercise', fn: async () => { const id = await pickExercise('Replace with'); if (id) { it.exId = id; persistW(); rerender(); } } },
    g.items.length > 1
      ? { label: 'Remove from superset', fn: () => { g.items = g.items.filter((x) => x !== it); w.groups.splice(gi + 1, 0, { id: uid(), items: [it] }); persistW(); rerender(); } }
      : next ? { label: `Superset with next (${exName(next.items[0].exId)})`, fn: () => { g.items.push(...next.items); w.groups.splice(gi + 1, 1); persistW(); rerender(); } } : null,
    g.items.length > 1 && g.items.indexOf(it) > 0 ? { label: 'Move up in superset', fn: () => { moveIn(g.items, it, -1); persistW(); rerender(); } } : null,
    { label: 'Remove exercise', danger: true, fn: async () => {
      if (it.sets.some((s) => s.done) && !(await confirmBox(`Remove ${exName(it.exId)} and its logged sets?`, 'Remove', true))) return;
      g.items = g.items.filter((x) => x !== it);
      if (!g.items.length) w.groups = w.groups.filter((x) => x !== g);
      persistW(); rerender();
    } },
  ]);
};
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
  for (const g of editing.groups) g.items = g.items.filter((it) => it.sets.length);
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
  const w = S.workouts.find((x) => x.id === view.id);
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
const newRItem = (exId) => ({ id: uid(), exId, warmup: 0, working: 3, reps: '' });
ACT['r-add'] = async () => { const id = await pickExercise(); if (id) { rEdit.groups.push({ id: uid(), items: [newRItem(id)] }); rerender(); } };
ACT['rg-add'] = async (el) => { const { g } = rLocate(el); const id = await pickExercise('Add to superset'); if (id) { g.items.push({ ...newRItem(id), working: g.items[0].working }); rerender(); } };
ACT['rg-move'] = (el) => { const { g } = rLocate(el); moveIn(rEdit.groups, g, +el.dataset.d); rerender(); };
ACT['ri-remove'] = (el) => { const { g, it } = rLocate(el); g.items = g.items.filter((x) => x !== it); if (!g.items.length) rEdit.groups = rEdit.groups.filter((x) => x !== g); rerender(); };
ACT['ri-step'] = (el) => { const { it } = rLocate(el); const f = el.dataset.f; it[f] = Math.max(f === 'working' ? 1 : 0, Math.min(10, it[f] + +el.dataset.d)); rerender(); };

ACT['ex-new'] = async () => { const id = await editExercise(null); if (id) rerender(); };
ACT['ex-show'] = (el) => showExercise(el.dataset.id);

ACT['body-log'] = () => openBodyEditor(S.body.find((b) => b.date === ymd()) || null);
ACT['body-edit'] = (el) => openBodyEditor(S.body.find((b) => b.id === el.dataset.id));
async function openBodyEditor(b) {
  const res = await checkInSheet({ title: b ? 'Edit check-in' : 'Daily check-in', ok: 'Save', energy: b?.energy ?? null, weight: b?.weight ?? null, notes: b?.notes ?? '', date: b?.date || ymd(), del: !!b });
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
    Object.assign(target, { weight: res.weight, energy: res.energy, notes: (res.notes || '').trim(), dirty: true });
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
BIND['set-kg'] = (el) => { const { s } = locate(el); if (s) { s.kg = el.value.trim(); persistW(); } };
BIND['set-reps'] = (el) => { const { s } = locate(el); if (s) { s.reps = el.value.trim(); persistW(); } };
BIND['it-notes'] = (el) => { const { it } = locate(el); if (it) { it.notes = el.value; persistW(); } autoGrow(el); };
BIND['w-notes'] = (el) => { const w = curW(); if (w) { w.notes = el.value; persistW(); } };
BIND['r-name'] = (el) => { rEdit.name = el.value; };
BIND['r-notes'] = (el) => { rEdit.notes = el.value; };
BIND['ri-reps'] = (el) => { const { it } = rLocate(el); if (it) it.reps = el.value.trim(); };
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
    `duration_min: ${st.mins}`, w.energy != null ? `energy: ${w.energy}` : null, w.bodyweight != null ? `bodyweight_kg: ${w.bodyweight}` : null,
    `sets: ${st.sets}`, `working_sets: ${st.working}`, `volume_kg: ${Math.round(st.volume)}`,
    'exercises:', ...exIdsOf(w).map((id) => `  - ${yq(`[[${noteSafe(exName(id))}]]`)}`),
    `day: ${yq(`[[${dayNoteName(ymd(start))}]]`)}`, 'tags:', '  - workout', '---'];
  const out = [...fm.filter((l) => l !== null), '', `# ${w.name}`, '',
    `Part of [[${dayNoteName(ymd(start))}]]`, '',
    `${fmtDayLong(w.start)} · ${hm(start)}${end ? `–${hm(end)}` : ''} · ${st.mins} min`, '',
    [w.energy != null ? `**Energy** ${w.energy}/10` : null, w.bodyweight != null ? `**Bodyweight** ${fmtN(w.bodyweight)} kg` : null,
      `**Working sets** ${st.working}`, `**Volume** ${fmtInt(st.volume)} kg`].filter(Boolean).join(' · '), ''];
  if (w.notes.trim()) out.push(...w.notes.trim().split('\n').map((l) => `> ${l}`), '');
  const table = (it) => {
    const bw = isBW(it.exId);
    const labels = setLabels(it.sets);
    const rows = ['| Set | kg | Reps | e1RM |', '|---|---|---|---|'];
    it.sets.forEach((s, i) => {
      const kg = num(s.kg), reps = num(s.reps);
      const type = s.type === 'W' ? 'W (warm-up)' : s.type === 'D' ? 'D (drop)' : s.type === 'F' ? `${labels[i]} (failure)` : labels[i];
      rows.push(`| ${type} | ${kg ?? ''} | ${reps ?? ''} | ${!bw && s.type !== 'W' && kg && reps ? round(e1rm(kg, reps)) : ''} |`);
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
  const fm = ['---', 'type: exercise', `muscle: ${yq(ex.muscle)}`, `equipment: ${yq(ex.equipment)}`, `rest_sec: ${ex.rest}`,
    `sessions: ${hist.length}`, hist[0] ? `last_done: ${ymd(new Date(hist[0].w.start))}` : null,
    best?.v ? `best_set: ${yq(setStr({ ...best.s, type: 'N' }))}` : null, best?.v ? `best_e1rm_kg: ${round(best.v)}` : null,
    'tags:', '  - exercise', '---'].filter((l) => l !== null);
  const out = [...fm, '', `# ${ex.name}`, ''];
  if (ex.notes) out.push(`> **Cues:** ${ex.notes.replace(/\n/g, ' ')}`, '');
  out.push('## History', '', '| Date | Working sets | Best set | e1RM | Notes |', '|---|---|---|---|---|');
  for (const h of hist) {
    const b = bestSetOf(h.it.sets);
    const sets = h.it.sets.filter((s) => s.done && s.type !== 'W').map((s) => setStr(s)).join(', ');
    const when = new Date(h.w.start).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
    out.push(`| ${h.w.noteName ? `[[${h.w.noteName}\\|${when}]]` : when} | ${cell(sets)} | ${b ? cell(setStr({ ...b.s, type: 'N' })) : ''} | ${b?.v ? round(b.v) : ''} | ${cell(h.it.notes)} |`);
  }
  out.push('', '%% Written by the Training Log app and rewritten on every sync. Keep your own notes in a separate note. %%', '');
  return out.join('\n');
}

function dayMd(date, b, ws) {
  const stats = ws.map(wStats);
  const energy = b?.energy ?? ws.find((w) => w.energy != null)?.energy ?? null;
  const weight = b?.weight ?? ws.find((w) => w.bodyweight != null)?.bodyweight ?? null;
  const fm = ['---', 'type: day', `date: ${date}`, weight != null ? `weight_kg: ${weight}` : null, energy != null ? `energy: ${energy}` : null,
    `trained: ${ws.length > 0}`, `workout_count: ${ws.length}`];
  if (ws.length) {
    fm.push('workouts:', ...ws.map((w) => `  - ${yq(`[[${w.noteName}]]`)}`),
      `working_sets: ${stats.reduce((n, x) => n + x.working, 0)}`, `volume_kg: ${Math.round(stats.reduce((n, x) => n + x.volume, 0))}`,
      `duration_min: ${stats.reduce((n, x) => n + x.mins, 0)}`);
  }
  fm.push('tags:', '  - day', '  - body', '---');
  const out = [...fm.filter((l) => l !== null), '', `# ${parseYmd(date).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}`, '',
    [weight != null ? `**Weight** ${fmtN(weight)} kg` : '**Weight** –', energy != null ? `**Energy** ${energy}/10` : '**Energy** –',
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
    q('TABLE WITHOUT ID file.link AS Workout, date AS Date, energy AS Energy, bodyweight_kg AS "BW kg", duration_min AS Min, working_sets AS Sets, volume_kg AS "Volume kg"\nFROM #workout\nSORT date DESC\nLIMIT 20'),
    '## Weekly totals', '',
    q('TABLE WITHOUT ID Week, length(rows) AS Workouts, sum(rows.working_sets) AS "Working sets", sum(rows.volume_kg) AS "Volume kg", round(sum(rows.energy) / length(rows), 1) AS "Avg energy"\nFROM #workout\nGROUP BY dateformat(date, "kkkk-\'W\'WW") AS Week\nSORT Week DESC\nLIMIT 12'),
    '## Days: bodyweight, energy & training', '',
    q('TABLE WITHOUT ID file.link AS Day, weight_kg AS "Weight kg", energy AS Energy, choice(trained, "✓", "rest") AS Trained, working_sets AS Sets, volume_kg AS "Volume kg"\nFROM #day\nSORT date DESC\nLIMIT 30'),
    '## Exercise bests', '',
    q('TABLE WITHOUT ID file.link AS Exercise, muscle AS Muscle, best_set AS "Best set", best_e1rm_kg AS "e1RM kg", sessions AS Sessions, last_done AS "Last done"\nFROM #exercise\nSORT muscle ASC, file.name ASC'),
    '## Low-energy sessions', '',
    q('LIST "Energy " + energy + " · " + working_sets + " sets"\nFROM #workout\nWHERE energy AND energy <= 4\nSORT date DESC\nLIMIT 10'),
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

/* ============================== start ============================== */
function init() {
  if (!localStorage.getItem(STORE_KEY)) save();   // keep the starter exercises' ids stable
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
