// Checks stored data and backups entry by entry, so one damaged food or number can't break a screen.
// Broken entries are left out and counted. Fields this version doesn't know are kept as they are.
import { DEFAULT_PROFILE, MACROS, MAX_CUSTOM_DELTA, clamp, isMode } from './calc.js';
import { FIELDS } from './fields.js';
import { LANGS } from './i18n.js';
import { same } from './merge.js';

const MEALS = ['breakfast', 'lunch', 'snack', 'dinner'];
const CHOICES = { lang: Object.keys(LANGS), size: ['S', 'M', 'L', 'XL'], motion: ['auto', 'full', 'reduced'] };
const HUGE = 1e6;

const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const isNum = (x) => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= HUGE;
const text = (x) => (typeof x === 'string' ? x : '');
const hasMacros = (m) => isObj(m) && ['kcal', 'p', 'c', 'f'].every((k) => isNum(m[k]));

/** A real calendar day written as YYYY-MM-DD. */
export function isDay(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T12:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Can this code travel in a request header? Anything but plain printable characters makes the request fail. */
export function validAccessCode(code) {
  return /^[\x20-\x7e]*$/.test(code);
}

const isProduct = (p) => isObj(p) && !!text(p.code) && typeof p.name === 'string' && hasMacros(p.per100);

/** A recent product. How much was logged last time is only a shortcut, so a broken amount is dropped, not the product. */
function cleanRecent(p) {
  if (!isProduct(p)) return null;
  const { last, ...rest } = p;
  return isObj(last) && isNum(last.qty) && last.qty > 0 && text(last.unit) ? p : rest;
}

/** What a logged food and a food in a saved meal have in common. Null when its numbers can't be used. */
function cleanFood(x) {
  if (!isObj(x) || typeof x.name !== 'string' || !hasMacros(x.base)) return null;
  if (!isNum(x.qty) || x.qty < 0 || !isNum(x.baseQty) || x.baseQty <= 0) return null;
  const food = { ...x, unit: text(x.unit) || 'portion' };
  for (const k of ['brand', 'store', 'source', 'clarify', 'guess']) if (k in food && typeof food[k] !== 'string') delete food[k];
  if ('product' in food && !isProduct(food.product)) delete food.product;
  if ('parts' in food) {
    if (Array.isArray(food.parts)) food.parts = food.parts.filter((p) => isObj(p) && typeof p.name === 'string');
    else delete food.parts;
  }
  return food;
}

function cleanItem(x) {
  const food = cleanFood(x);
  if (!food) return null;
  if (!MEALS.includes(food.meal)) food.meal = 'snack';
  if (!/^\d{2}:\d{2}$/.test(food.time)) food.time = '12:00';
  if ('at' in food && !(typeof food.at === 'number' && Number.isFinite(food.at))) delete food.at;
  return food;
}

function cleanWeight(w) {
  if (!isObj(w) || !isDay(w.date) || !isNum(w.kg) || w.kg < 20 || w.kg > 500) return null;
  if (!('bf' in w) || (isNum(w.bf) && w.bf >= 0 && w.bf < 100)) return w;
  const { bf, ...rest } = w;
  return rest;
}

function cleanChange(c) {
  if (!isObj(c) || !isDay(c.date) || typeof c.kind !== 'string') return null;
  if (Object.values(c).some((v) => typeof v === 'number' && !isNum(v))) return null;
  if (c.kind === 'field') {
    const usable = (v) => isNum(v) || typeof v === 'string';
    return Object.hasOwn(DEFAULT_PROFILE, c.field) && usable(c.from) && usable(c.to) ? c : null;
  }
  if (!isNum(c.kcal)) return null;
  if (c.kind === 'mode' && !isMode(c.mode)) return null;
  if (c.kind === 'adjust' && !isNum(c.delta)) return null;
  return c;
}

const cleanTarget = (e) => (isObj(e) && (e.date === '' || isDay(e.date)) && ['kcal', 'protein', 'carbs', 'fat'].every((k) => isNum(e[k])) && e.kcal > 0 ? e : null);

/** A target the person set. A broken macro is dropped (the app works it out again); without a usable `delta` it is null. */
function cleanCustom(c) {
  if (!isObj(c) || !isNum(c.delta)) return null;
  const out = { delta: clamp(c.delta, -MAX_CUSTOM_DELTA, MAX_CUSTOM_DELTA) };
  const fixed = MACROS.filter((k) => isNum(c[k]) && c[k] >= 0).slice(0, 2);
  for (const k of fixed) out[k] = c[k];
  return out;
}

const byDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);

/**
 * data: parsed JSON with `v: 1`. base: a fresh state, for anything missing.
 * Returns { data, skipped }: `skipped` counts the entries and numbers that had to be left out or replaced.
 */
export function cleanData(data, base, now = Date.now()) {
  let skipped = 0;
  /** Clean a list, counting what is dropped. `key` also drops repeats: the later entry wins. */
  const list = (xs, clean, key) => {
    if (xs === undefined) return [];
    if (!Array.isArray(xs)) return skipped++, [];
    const out = [];
    const at = new Map();
    for (const x of xs) {
      const c = clean(x);
      if (!c) {
        skipped++;
        continue;
      }
      const k = key?.(c);
      if (key && at.has(k)) out[at.get(k)] = c;
      else {
        if (key) at.set(k, out.length);
        out.push(c);
      }
    }
    return out;
  };

  const profile = { ...base.profile };
  for (const [k, v] of Object.entries(isObj(data.profile) ? data.profile : {})) {
    const want = base.profile[k];
    let ok = want == null ? v !== null && (typeof v !== 'number' || isNum(v)) : typeof v === typeof want && (typeof v !== 'number' || isNum(v));
    if (k === 'mode') ok = ok && isMode(v);
    if (k === 'custom') {
      const custom = cleanCustom(v);
      if (custom) profile.custom = custom;
      if (!same(custom, v)) skipped++;
      continue;
    }
    if (k === 'sex') ok = v === 'male' || v === 'female';
    if (!ok) {
      skipped++;
      continue;
    }
    const range = FIELDS[k] || (k === 'adjust' ? { min: -3000, max: 3000 } : null);
    profile[k] = range && typeof v === 'number' ? clamp(v, range.min, range.max) : v;
    if (profile[k] !== v) skipped++;
  }

  if (profile.mode === 'custom' && !profile.custom) {
    profile.mode = base.profile.mode;
    skipped++;
  }

  const settings = { ...base.settings };
  for (const [k, v] of Object.entries(isObj(data.settings) ? data.settings : {})) {
    if (base.settings[k] != null && typeof v !== typeof base.settings[k]) continue;
    if (CHOICES[k] && !CHOICES[k].includes(v)) continue;
    if (k === 'accessCode' && !validAccessCode(v)) continue;
    settings[k] = v;
  }

  const days = {};
  if (data.days !== undefined && !isObj(data.days)) skipped++;
  for (const [date, items] of Object.entries(isObj(data.days) ? data.days : {})) {
    if (!isDay(date)) {
      skipped++;
      continue;
    }
    // An item without an ID gets one from its place in the day, so two open tabs agree on it.
    let i = 0;
    const kept = list(items, (x) => {
      const it = cleanItem(x);
      i++;
      return it && !text(it.id) ? { ...it, id: `${date}-${i}` } : it;
    }, (it) => it.id);
    if (kept.length) days[date] = kept;
  }

  const saved = list(data.saved, (m) => {
    if (!isObj(m) || !text(m.name).trim() || !Array.isArray(m.items)) return null;
    const items = m.items.map(cleanFood).filter(Boolean);
    skipped += items.length ? m.items.length - items.length : 0;
    return items.length ? { ...m, items } : null;
  });
  const ids = new Set();
  saved.forEach((m, i) => {
    if (!text(m.id) || ids.has(m.id)) saved[i] = { ...m, id: `saved-${i}` };
    ids.add(saved[i].id);
  });

  // Older versions stored only what was removed, not when. Counting it as removed now lets later logs be learned again.
  const forgotten = (xs) =>
    (Array.isArray(xs) ? xs : [])
      .map((x) => (typeof x === 'string' ? { key: x, at: now } : x))
      .filter((x) => isObj(x) && text(x.key) && Number.isFinite(x.at));
  const hidden = isObj(data.memoryHidden) ? data.memoryHidden : {};

  const changes = list(data.changes, cleanChange).sort(byDate);
  const targetLog = list(data.targetLog, cleanTarget, (e) => e.date).sort(byDate);
  const weights = list(data.weights, cleanWeight, (w) => w.date).sort(byDate);
  const recent = list(data.recent, cleanRecent, (p) => p.code).slice(0, 12);
  return {
    skipped,
    data: {
      profile,
      settings,
      days,
      weights,
      changes,
      targetLog,
      recent,
      memoryHidden: {
        products: forgotten(hidden.products),
        notes: forgotten(hidden.notes),
        clearedAt: Number.isFinite(hidden.clearedAt) ? hidden.clearedAt : 0
      },
      saved
    }
  };
}
