// App state, persisted on the device. The storage adapter is swappable so a sync backend
// (e.g. Supabase) can replace or mirror `localAdapter` later without touching the UI.
import { DEFAULT_PROFILE, JOBS, maintenance, targets } from './calc.js';
import { iso, nowHM } from './dates.js';
import { templateOf } from './meals.js';
import { isNative, clearExports } from './native.js';
import { cleanData, isDay } from './validate.js';
import { mergeStates, same } from './merge.js';
import { correctionKeys } from './memory.js';
import { rememberRecent } from './recent.js';

const KEY = 'fuel.v1';
const KEPT = 'fuel.v1.unreadable.'; // followed by the time: stored data the app couldn't read, kept in case it can be rescued
export const VERSION = '1.0.0';
export const MAX_SAVED = 50;

/**
 * An adapter has load(), save(data) and clear(). save returns whether it worked, or a promise of that.
 * raw() is only for storage that other tabs can change: the stored text, null when there is none.
 */
export const localAdapter = {
  raw() {
    try {
      return localStorage.getItem(KEY);
    } catch {
      return undefined;
    }
  },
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
      for (const k of keptKeys()) localStorage.removeItem(k);
    } catch {}
  }
};

/** Remove the saved data but not the copies of unreadable data. */
function clearMain() {
  try {
    localStorage.removeItem(KEY);
  } catch {}
}

function keptKeys() {
  try {
    return Object.keys(localStorage).filter((k) => k.startsWith(KEPT)).sort();
  } catch {
    return [];
  }
}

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
  const { kcal, protein, carbs, fat, mode } = targets(profile);
  return { date, kcal, protein, carbs, fat, mode };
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
    setup: null, // first-run setup in progress: { draft, hidden }
    setupDone: false
  };
}

/** Accept only data shaped like ours; fill anything missing from defaults. Returns { state, skipped } or null. */
function readState(data) {
  if (!data || typeof data !== 'object' || data.v !== 1) return null;
  const base = fresh();
  const { data: clean, skipped } = cleanData(data, base);
  // Someone who already changed their numbers has set the app up, even if they never closed the setup card.
  const setupDone = !!data.setupDone || data.changes?.length > 1;
  // Before the job could be chosen, every work day counted as heavy work. Keep the numbers of people who use the app.
  if (!Object.hasOwn(JOBS, data.profile?.job ?? '')) clean.profile.job = setupDone || Object.keys(clean.days).length ? 'heavy' : base.profile.job;
  if (!clean.changes.length) clean.changes = [{ ...base.changes[0], kcal: maintenance(clean.profile) }];
  if (!clean.targetLog.length) clean.targetLog = [targetEntry('', clean.profile)];
  return {
    skipped,
    state: {
      v: 1,
      ...clean,
      adjustedOn: isDay(data.adjustedOn) ? data.adjustedOn : clean.changes.findLast((c) => c.kind === 'adjust' || c.kind === 'adjustReset')?.date || '',
      setup: data.setup && typeof data.setup === 'object' && !Array.isArray(data.setup) ? data.setup : null,
      setupDone
    }
  };
}

export function normalise(data) {
  return readState(data)?.state ?? null;
}

function readText(raw) {
  try {
    return readState(JSON.parse(raw));
  } catch {
    return null;
  }
}

/* ---------- loading and saving ---------- */

/**
 * What the user should know about their stored data.
 * failed: the last save didn't work. damaged: null, or { skipped } when stored data couldn't be read
 * (skipped 0: none of it, otherwise how many entries). kept: a copy of such data exists.
 */
export const health = $state({ failed: false, damaged: null, kept: keptKeys().length > 0 });

let adapter = localAdapter;
let blocked = false; // unreadable data is still in place and there was no room for a copy, so it must not be saved over

/** Put stored text that can't be fully read aside before it is saved over. */
function keepCopy(raw, skipped = 0) {
  health.damaged = { skipped };
  try {
    if (!keptKeys().some((k) => localStorage.getItem(k) === raw)) localStorage.setItem(KEPT + Date.now(), raw);
    health.kept = true;
  } catch {
    blocked = !skipped;
  }
}

/** The data that couldn't be read, for the user to save as a file. */
export function keptText() {
  return blocked ? adapter.raw() : keptKeys().map((k) => localStorage.getItem(k)).join('\n');
}

/** The user has the unreadable data as a file, so saving may go on even if there was no room for a copy. */
export function keptExported() {
  blocked = false;
  health.damaged = null;
  if (health.failed) persist();
}

let seen = adapter.raw(); // the stored text this tab last read or wrote; different text means another tab has saved
const first = seen ? readText(seen) : null;
if (seen && (!first || first.skipped)) keepCopy(seen, first?.skipped);

const initial = first?.state || fresh();
if (!first && typeof navigator !== 'undefined' && navigator.language?.startsWith('ru')) {
  initial.settings.lang = 'ru';
}

export const db = $state(initial);

// The iOS app must not save until startNativeStorage has loaded its files.
let ready = $state(!isNative());
let agreed = $state.snapshot(db); // the state behind `seen`: tells our unsaved changes apart from another tab's
let written = seen; // skip a save that would store the same text again
let timer;
let retry;
let saveNo = 0;

/** Save now, first taking in what another tab may have saved. */
function persist() {
  if (!ready) return;
  clearTimeout(timer);
  clearTimeout(retry);
  takeOver();
  const snap = $state.snapshot(db);
  const text = JSON.stringify(snap);
  if (text === written && !health.failed) return;
  const n = ++saveNo;
  const done = (ok) => {
    if (n !== saveNo) return; // a newer save will tell
    health.failed = !ok;
    if (ok) {
      written = text;
      agreed = snap;
      seen = adapter.raw?.();
    } else {
      clearTimeout(retry);
      retry = setTimeout(persist, 15000);
    }
  };
  const result = blocked ? false : adapter.save(snap);
  if (typeof result?.then === 'function') result.then((ok) => done(ok !== false), () => done(false));
  else done(result !== false);
}

/** If another tab has saved, bring its data in without losing a change here that isn't saved yet. */
function takeOver() {
  const raw = adapter.raw?.();
  if (!raw || raw === seen) return;
  seen = raw;
  const theirs = readText(raw);
  if (!theirs) return keepCopy(raw);
  const merged = mergeStates(agreed, $state.snapshot(db), theirs.state);
  const nothingToAdd = same(merged, theirs.state);
  agreed = theirs.state;
  Object.assign(db, structuredClone(merged));
  // Saving the same data back would make the two tabs answer each other for ever.
  written = nothingToAdd ? JSON.stringify($state.snapshot(db)) : null;
}

/** The stored data was removed in another tab: start over here too instead of saving the old data back. */
function startOver() {
  Object.assign(db, fresh(), { settings: { ...DEFAULT_SETTINGS, lang: db.settings.lang } });
  agreed = $state.snapshot(db);
  written = JSON.stringify(agreed);
  seen = null;
}

// Debounced save. Snapshots only the persisted data, so UI state never triggers writes.
$effect.root(() => {
  $effect(() => {
    if (!ready) return;
    $state.snapshot(db);
    clearTimeout(timer);
    timer = setTimeout(persist, 250);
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
      const saved = readState(slots.data);
      if (!saved) throw new Error('unknown data version');
      if (saved.skipped) keepCopy(JSON.stringify(slots.data), saved.skipped);
      Object.assign(db, saved.state);
    }
    // No raw(): nothing else writes these files, so there are no other tabs to merge with.
    adapter = {
      save: (data) => slots.save(data).then((done) => (done && clearMain(), done)),
      clear: () => (localAdapter.clear(), clearExports(), slots.clear())
    };
    written = null;
  } catch {
    ok = false;
  }
  ready = true;
  return ok;
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (!ready || (e.key !== KEY && e.key !== null)) return; // null: everything was cleared
    if (adapter.raw?.() === null) startOver();
    else takeOver();
  });
  // The app may be closed before the delay is over, and a page in the background can miss the other tab's saves.
  window.addEventListener('pagehide', persist);
  document.addEventListener('visibilitychange', () => (document.visibilityState === 'hidden' ? persist() : takeOver()));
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
  if (it.product?.code) db.recent = rememberRecent(db.recent, it);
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

/**
 * Stop using a product or a correction from buildMemory in the food memory, until it is logged again.
 * The log itself is untouched. Returns a function that undoes it.
 */
export function forgetMemory(kind, entry) {
  const keys = kind === 'products' ? [entry.code] : correctionKeys(entry);
  const at = Date.now();
  const before = $state.snapshot(db.memoryHidden[kind]).filter((x) => keys.includes(x.key));
  const others = () => db.memoryHidden[kind].filter((x) => !keys.includes(x.key));
  db.memoryHidden[kind] = [...others(), ...keys.map((key) => ({ key, at }))];
  return () => {
    db.memoryHidden[kind] = [...others(), ...before];
  };
}

/** Forget everything learned so far. Foods logged after this are remembered again; the log itself is untouched. */
export function clearMemory() {
  db.memoryHidden.clearedAt = Date.now();
}

/** Log several foods into one meal at once (a saved meal, or a repeat of an earlier one). Returns what unlogItems needs. */
export function logItems(date, meal, items) {
  const time = date === iso() ? nowHM() : '12:00';
  return { date, ids: items.map((x) => addItem(date, { ...templateOf(x), meal, time })) };
}

/** Take out exactly the foods that one logItems call added. */
export function unlogItems({ date, ids }) {
  for (const id of ids) removeItem(date, id);
}

/* ---------- saved meals ---------- */

/**
 * Save foods as a meal. `replace` is the ID of a saved meal that makes room for it.
 * Returns { id, replaced } for unsaveMeal, or null when the list is full and nothing makes room.
 */
export function saveMeal(name, items, { replace } = {}) {
  const replaced = replace ? deleteSaved(replace) : null;
  if (db.saved.length >= MAX_SAVED) {
    if (replaced) restoreSaved(replaced);
    return null;
  }
  const meal = { id: uid(), name: name.trim().slice(0, 60), items: items.map(templateOf), created: iso() };
  db.saved = [meal, ...db.saved];
  return { id: meal.id, replaced };
}

export function unsaveMeal({ id, replaced }) {
  deleteSaved(id);
  if (replaced) restoreSaved(replaced);
}

export function renameSaved(id, name) {
  const m = db.saved.find((x) => x.id === id);
  if (m && name.trim()) m.name = name.trim().slice(0, 60);
}

/** Returns what restoreSaved needs to undo it. */
export function deleteSaved(id) {
  const index = db.saved.findIndex((m) => m.id === id);
  if (index < 0) return null;
  const meal = $state.snapshot(db.saved[index]);
  db.saved.splice(index, 1);
  return { index, meal };
}

export function restoreSaved({ index, meal }) {
  db.saved.splice(index, 0, meal);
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

/** Follow a target the person set: { delta, protein?, carbs?, fat? } (see calc.js). It stays stored when a preset is picked later. */
export function setCustom(custom) {
  if (db.profile.mode === 'custom' && same($state.snapshot(db.profile.custom), custom)) return;
  db.profile.custom = custom;
  db.profile.mode = 'custom';
  planChanged({ kind: 'mode', mode: 'custom' });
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

/** What a state holds, to compare a backup with what is on the phone. */
export function contents(state) {
  return { days: Object.keys(state.days).filter((d) => state.days[d].length).length, weights: state.weights.length, saved: state.saved.length };
}

/**
 * Check a backup without changing anything.
 * Returns { state, skipped, exportedAt } or { error: 'invalid' | 'newer' | 'empty' | 'damaged' }.
 */
export function readBackup(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { error: 'invalid' };
  }
  if (parsed?.app !== 'fuel-tracker') return { error: 'invalid' };
  if (parsed.v > 1) return { error: 'newer' };
  const read = readState(parsed);
  if (!read) return { error: 'invalid' };
  const has = contents(read.state);
  // Body numbers alone are worth restoring once setup is finished.
  if (!has.days && !has.weights && !has.saved && !read.state.setupDone) return { error: read.skipped ? 'damaged' : 'empty' };
  const when = new Date(parsed.exportedAt);
  return { ...read, exportedAt: typeof parsed.exportedAt === 'string' && !Number.isNaN(when.getTime()) ? when : null };
}

/** Replace everything with a state from readBackup. Returns a function that undoes it. */
export function applyBackup(state) {
  const before = $state.snapshot(db);
  Object.assign(db, state);
  return () => Object.assign(db, before);
}

export function eraseAll() {
  clearTimeout(timer);
  adapter.clear();
  blocked = false;
  Object.assign(health, { damaged: null, kept: false });
  startOver();
  seen = adapter.raw?.();
  written = null;
  persist(); // at once, so another open tab sees the erased data rather than a gap
}
