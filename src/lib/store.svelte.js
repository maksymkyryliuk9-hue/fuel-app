// App state, persisted on the device. The storage adapter is swappable so a sync backend
// (e.g. Supabase) can replace or mirror `localAdapter` later without touching the UI.
import { DEFAULT_PROFILE, maintenance, targets } from './calc.js';
import { iso, nowHM } from './dates.js';
import { templateOf } from './meals.js';
import { isNative, clearExports } from './native.js';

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

// The iOS app must not save until startNativeStorage has loaded its files.
let ready = $state(!isNative());

// Debounced save. Snapshots only the persisted data, so UI state never triggers writes.
let timer;
$effect.root(() => {
  $effect(() => {
    if (!ready) return;
    const snap = $state.snapshot(db);
    clearTimeout(timer);
    timer = setTimeout(() => adapter.save(snap), 250);
  });
});

/**
 * iOS app only, before the UI mounts: switch to files on the phone and load them. Anything already in
 * localStorage carries over when there are no files yet. Resolves to false when saved files exist but
 * can't be read; the app then runs on localStorage and leaves those files alone.
 */
export async function startNativeStorage() {
  let ok = true;
  clearExports(); // in case the app was closed while sharing a backup
  try {
    const { openSlots, documents } = await import('./nativeStorage.js');
    const slots = await openSlots(await documents());
    if (slots.data) {
      const saved = normalise(slots.data);
      if (!saved) throw new Error('unknown data version');
      Object.assign(db, saved);
    }
    adapter = {
      save: (data) => slots.save(data).then((done) => (done && localAdapter.clear(), done)),
      clear: () => (localAdapter.clear(), clearExports(), slots.clear())
    };
  } catch {
    ok = false;
  }
  ready = true;
  // iOS can end the app soon after it leaves the screen, so don't wait for the debounce.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') return;
    clearTimeout(timer);
    adapter.save($state.snapshot(db));
  });
  return ok;
}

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
  db.profile[field] = value;
  planChanged({ kind: 'field', field, from, to: value });
}

export function setMode(mode) {
  if (db.profile.mode === mode) return;
  db.profile.mode = mode;
  planChanged({ kind: 'mode', mode });
}

export function applyAdjust(delta) {
  db.profile.adjust = (db.profile.adjust || 0) + delta;
  planChanged({ kind: 'adjust', delta });
}

export function resetAdjust() {
  if (!db.profile.adjust) return;
  db.profile.adjust = 0;
  planChanged({ kind: 'adjustReset' });
}

export function logWeight(date, kg, bf) {
  const i = db.weights.findIndex((w) => w.date === date);
  const entry = { date, kg, ...(bf != null ? { bf } : {}) };
  if (i >= 0) db.weights[i] = { ...db.weights[i], ...entry };
  else db.weights.push(entry);
  db.weights.sort((a, b) => (a.date < b.date ? -1 : 1));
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
