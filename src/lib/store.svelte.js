// App state, persisted on the device. The storage adapter is swappable so a sync backend
// (e.g. Supabase) can replace or mirror `localAdapter` later without touching the UI.
import { DEFAULT_PROFILE, maintenance, targets } from './calc.js';
import { iso, nowHM } from './dates.js';
import { templateOf } from './meals.js';

const KEY = 'fuel.v1';
export const VERSION = '1.0.0';
const MAX_SAVED = 50;

export const localAdapter = {
  load() {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },
  save(data) {
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
      return true;
    } catch {
      return false;
    }
  },
  clear() {
    try {
      localStorage.removeItem(KEY);
    } catch {}
  }
};

export const DEFAULT_SETTINGS = {
  lang: 'en',
  size: 'M',
  font: 'manrope',
  titleStyle: 'wide',
  labelFont: 'oswald',
  motion: 'auto',
  accessCode: '',
  store: 'lidl'
};

function targetEntry(date, profile) {
  const { kcal, protein, carbs, fat } = targets(profile);
  return { date, kcal, protein, carbs, fat };
}

function fresh() {
  const profile = { ...DEFAULT_PROFILE };
  return {
    v: 1,
    profile,
    settings: { ...DEFAULT_SETTINGS },
    days: {},
    weights: [],
    changes: [{ date: iso(), kind: 'start', kcal: maintenance(profile) }],
    targetLog: [targetEntry('', profile)], // the targets in force from each date; '' covers everything before the first change
    adjustedOn: '', // day of the last check-in adjustment; the next suggestion waits two weeks from it
    recent: [],
    memoryHidden: { products: [], notes: [], clearedAt: 0 },
    saved: [],
    setupDone: false
  };
}

/** Accept only data shaped like ours; fill anything missing from defaults. */
export function normalise(data) {
  if (!data || typeof data !== 'object' || data.v !== 1) return null;
  const base = fresh();
  const profile = { ...base.profile, ...(data.profile || {}) };
  const changes = Array.isArray(data.changes) ? data.changes : base.changes;
  return {
    v: 1,
    profile,
    settings: { ...base.settings, ...(data.settings || {}) },
    days: data.days && typeof data.days === 'object' ? data.days : {},
    weights: Array.isArray(data.weights) ? data.weights : [],
    changes,
    targetLog: Array.isArray(data.targetLog) && data.targetLog.length ? data.targetLog : [targetEntry('', profile)],
    adjustedOn: typeof data.adjustedOn === 'string' ? data.adjustedOn : changes.findLast((c) => c?.kind === 'adjust' || c?.kind === 'adjustReset')?.date || '',
    recent: Array.isArray(data.recent) ? data.recent.slice(0, 12) : [],
    memoryHidden: {
      products: Array.isArray(data.memoryHidden?.products) ? data.memoryHidden.products : [],
      notes: Array.isArray(data.memoryHidden?.notes) ? data.memoryHidden.notes : [],
      clearedAt: Number.isFinite(data.memoryHidden?.clearedAt) ? data.memoryHidden.clearedAt : 0
    },
    saved: Array.isArray(data.saved) ? data.saved.filter((m) => m && typeof m.name === 'string' && Array.isArray(m.items)).slice(0, MAX_SAVED) : [],
    // Someone who already changed their numbers has set the app up, even if they never closed the setup card.
    setupDone: !!data.setupDone || changes.length > 1
  };
}

let adapter = localAdapter;
const initial = normalise(adapter.load()) || fresh();
if (!initial.setupDone && typeof navigator !== 'undefined' && navigator.language?.startsWith('ru') && !adapter.load()) {
  initial.settings.lang = 'ru';
}

export const db = $state(initial);

// Debounced save. Snapshots only the persisted data, so UI state never triggers writes.
let timer;
$effect.root(() => {
  $effect(() => {
    const snap = $state.snapshot(db);
    clearTimeout(timer);
    timer = setTimeout(() => adapter.save(snap), 250);
  });
});

if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
  navigator.storage.persist().catch(() => {});
}

export function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

/* ---------- food log ---------- */

export function dayItems(date) {
  return db.days[date] || [];
}

export function addItem(date, item) {
  const it = { id: uid(), at: Date.now(), ...item }; // `at` tells the food memory what was logged after a clear
  if (!db.days[date]) db.days[date] = [];
  db.days[date].push(it);
  if (it.product?.code) {
    db.recent = [it.product, ...db.recent.filter((p) => p.code !== it.product.code)].slice(0, 12);
  }
  return it.id;
}

export function updateItem(date, id, patch) {
  const list = db.days[date];
  const it = list?.find((x) => x.id === id);
  if (it) Object.assign(it, patch);
}

/** Take an item out of the log. Returns what restoreItem needs to undo it. */
export function removeItem(date, id) {
  const list = db.days[date];
  const index = list ? list.findIndex((x) => x.id === id) : -1;
  if (index < 0) return null;
  const item = $state.snapshot(list[index]);
  list.splice(index, 1);
  if (!list.length) delete db.days[date];
  return { date, index, item };
}

/* ---------- food memory ---------- */

/** Stop using a product (by code) or a corrected meal (by item id) in the food memory. The log itself is untouched. */
export function forgetMemory(kind, key) {
  const list = db.memoryHidden[kind];
  if (list && !list.includes(key)) list.push(key);
}

/** Forget everything learned so far. Foods logged after this are remembered again; the log itself is untouched. */
export function clearMemory() {
  db.memoryHidden.clearedAt = Date.now();
}

/** Log several foods into one meal at once (a saved meal, or a repeat of yesterday's). */
export function logItems(date, meal, items) {
  const time = date === iso() ? nowHM() : '12:00';
  for (const x of items) addItem(date, { ...templateOf(x), meal, time });
  return items.length;
}

/* ---------- saved meals ---------- */

export function saveMeal(name, items) {
  const meal = { id: uid(), name: name.trim().slice(0, 60), items: items.map(templateOf), created: iso() };
  db.saved = [meal, ...db.saved].slice(0, MAX_SAVED);
  return meal.id;
}

export function deleteSaved(id) {
  db.saved = db.saved.filter((m) => m.id !== id);
}

/** Move a saved meal to the top when it is used, so the hub shows the ones in rotation. */
export function touchSaved(id) {
  const i = db.saved.findIndex((m) => m.id === id);
  if (i > 0) db.saved = [db.saved[i], ...db.saved.slice(0, i), ...db.saved.slice(i + 1)];
}

/** Put back an item that removeItem took out, in its old place. */
export function restoreItem({ date, index, item }) {
  if (!db.days[date]) db.days[date] = [];
  db.days[date].splice(index, 0, item);
}

/* ---------- profile, weights, plan changes ---------- */

/** The targets in force on a day: today's come from the profile, a past day keeps the ones it was lived with. */
export function targetsOn(date) {
  const now = targets(db.profile);
  if (date >= iso()) return now;
  let entry = db.targetLog[0];
  for (const e of db.targetLog) if (e.date <= date) entry = e;
  return entry || now;
}

/** Record a plan change and the targets it leads to. Before setup is finished the numbers are still a guess, so nothing is logged. */
function planChanged(change) {
  if (!db.setupDone) {
    if (db.changes.length <= 1) db.changes = [{ date: iso(), kind: 'start', kcal: maintenance(db.profile) }];
    db.targetLog = [targetEntry('', db.profile)];
    return;
  }
  const today = iso();
  db.targetLog = [...db.targetLog.filter((e) => e.date !== today), targetEntry(today, db.profile)];
  if (change) db.changes.push({ date: today, ...change, kcal: targets(db.profile).kcal });
}

export function finishSetup() {
  planChanged();
  db.setupDone = true;
}

export function setProfileField(field, value) {
  const from = db.profile[field];
  if (from === value) return;
  // Weight and body fat are measurements: a new number is today's weigh-in, and the profile follows it.
  if (field === 'w') {
    logWeight(iso(), value);
    return setBody(value, db.profile.bf);
  }
  if (field === 'bf') {
    logWeight(iso(), db.weights.find((w) => w.date === iso())?.kg ?? db.profile.w, value);
    return setBody(db.profile.w, value);
  }
  db.profile[field] = value;
  planChanged({ kind: 'field', field, from, to: value });
}

export function setMode(mode) {
  if (db.profile.mode === mode) return;
  db.profile.mode = mode;
  planChanged({ kind: 'mode', mode });
}

/** Move the daily target by `delta` kcal. Returns what undoAdjust needs to take it back. */
export function applyAdjust(delta) {
  const before = { adjust: db.profile.adjust || 0, adjustedOn: db.adjustedOn };
  const goal = targets(db.profile).kcal + delta;
  db.profile.adjust = before.adjust + delta;
  // A target held at its minimum hides part of an increase, so raise it until the change is real.
  for (let i = 0; delta > 0 && i < 200 && targets(db.profile).kcal < goal; i++) db.profile.adjust += 10;
  db.adjustedOn = iso();
  planChanged({ kind: 'adjust', delta });
  return before;
}

export function undoAdjust({ adjust, adjustedOn }) {
  db.profile.adjust = adjust;
  db.adjustedOn = adjustedOn;
  const i = db.changes.findLastIndex((c) => c.kind === 'adjust');
  if (i >= 0) db.changes.splice(i, 1);
  planChanged();
}

export function resetAdjust() {
  if (!db.profile.adjust) return;
  db.profile.adjust = 0;
  db.adjustedOn = iso();
  planChanged({ kind: 'adjustReset' });
}

/* ---------- weigh-ins ---------- */

/**
 * Save the weigh-in of a day; `from` moves an entry that was on another day.
 * bf: a number sets the body fat, null removes it, undefined keeps what the entry has.
 */
export function logWeight(date, kg, bf, from = date) {
  const before = db.weights.at(-1);
  const old = db.weights.find((w) => w.date === from);
  const fat = bf === undefined ? old?.bf : bf;
  putWeights([...db.weights.filter((w) => w.date !== date && w.date !== from), { date, kg, ...(fat != null ? { bf: fat } : {}) }]);
  if (db.weights.at(-1).date === date || before?.date === from) followNewest(before);
}

/** Delete a day's weigh-in. Returns what restoreWeight needs to undo it. */
export function removeWeight(date) {
  const before = db.weights.at(-1);
  const entry = db.weights.find((w) => w.date === date);
  if (!entry) return null;
  const token = { entry: $state.snapshot(entry), w: db.profile.w, bf: db.profile.bf };
  putWeights(db.weights.filter((w) => w.date !== date));
  if (before.date === date) followNewest(before);
  return token;
}

export function restoreWeight({ entry, w, bf }) {
  putWeights([...db.weights.filter((x) => x.date !== entry.date), entry]);
  if (db.weights.at(-1).date === entry.date) setBody(w, bf);
}

function putWeights(list) {
  db.weights = list.sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** The profile's weight and body fat come from the newest weigh-in. Call only when that one changed. */
function followNewest(before) {
  const now = db.weights.at(-1);
  if (!now) return;
  let bf = now.bf ?? db.profile.bf;
  // The reading the profile was using may be the one just removed: go back to the last one still logged.
  if (now.bf == null && before?.bf != null && before.bf === db.profile.bf) bf = db.weights.findLast((w) => w.bf != null)?.bf ?? bf;
  setBody(now.kg, bf);
}

/** Records the new targets for the day, but no plan change: a weigh-in is not a decision about the plan. */
function setBody(w, bf) {
  if (db.profile.w === w && db.profile.bf === bf) return;
  db.profile.w = w;
  db.profile.bf = bf;
  planChanged();
}

/* ---------- backup ---------- */

export function exportBackup() {
  return JSON.stringify({ app: 'fuel-tracker', exportedAt: new Date().toISOString(), ...$state.snapshot(db) }, null, 1);
}

export function importBackup(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return false;
  }
  if (parsed?.app !== 'fuel-tracker') return false;
  const next = normalise(parsed);
  if (!next) return false;
  Object.assign(db, next);
  return true;
}

export function eraseAll() {
  adapter.clear();
  const next = fresh();
  next.settings.lang = db.settings.lang;
  Object.assign(db, next);
}
