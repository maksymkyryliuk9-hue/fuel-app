// Foods typed in by hand (Quick add, and editing them later): text fields in, a checked food out.
import { macroKcal } from './calc.js';
import { parseNum, toInput } from './num.js';

export const LIMITS = { kcal: { min: 1, max: 10000 }, p: { min: 0, max: 1000 }, c: { min: 0, max: 1000 }, f: { min: 0, max: 1000 } };
const KEYS = ['kcal', 'p', 'c', 'f'];

export const emptyManual = () => ({ name: '', kcal: '', p: '', c: '', f: '' });
export const isEmpty = (m) => Object.values(m).every((v) => !v.trim());

/**
 * Check the typed fields.
 * bad: the number fields that can't be used · missing: 'name' or 'energy' when that is all that's lacking
 * typed: calories were typed, so they win over `fromMacros` · base: what to log · ok: ready to log
 */
export function readManual(m) {
  const bad = [];
  const n = {};
  for (const k of KEYS) {
    const blank = !m[k].trim();
    const v = parseNum(m[k], { whole: k === 'kcal' });
    n[k] = blank ? 0 : v;
    if (!blank && !(v >= LIMITS[k].min && v <= LIMITS[k].max)) bad.push(k);
  }
  const typed = !!m.kcal.trim();
  const fromMacros = macroKcal(n);
  const base = { kcal: typed ? n.kcal : fromMacros, p: n.p, c: n.c, f: n.f };
  const missing = bad.length ? null : !(base.kcal > 0) ? 'energy' : !m.name.trim() ? 'name' : null;
  return { name: m.name.trim(), base, typed, fromMacros, bad, missing, ok: !bad.length && !missing };
}

/** A logged food as editable text. Calories stay blank when they simply follow from the macros. */
export function manualText(item, lang) {
  const { kcal, p, c, f } = item.base;
  const own = Math.abs(kcal - macroKcal(item.base)) >= 0.5;
  const num = (v) => (v ? toInput(v, 2, lang) : own ? '' : '0');
  return { name: item.name, kcal: own ? toInput(kcal, 0, lang) : '', p: num(p), c: num(c), f: num(f) };
}

/** The changes to store after editing `before` (from manualText) into `after`. Untouched numbers keep their exact stored value. */
export function manualPatch(item, before, after) {
  const patch = {};
  const read = readManual(after);
  if (after.name !== before.name) patch.name = read.name;
  if (KEYS.some((k) => after[k] !== before[k])) {
    const base = { ...read.base };
    for (const k of ['p', 'c', 'f']) if (after[k] === before[k]) base[k] = item.base[k];
    base.kcal = !read.typed ? macroKcal(base) : after.kcal === before.kcal ? item.base.kcal : read.base.kcal;
    patch.base = base;
  }
  return patch;
}
