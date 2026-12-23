// Saved meals and "repeat a meal": pure helpers, kept apart from the store so they can be tested.
import { itemTotals, sumItems } from './calc.js';
import { addDays } from './dates.js';

const KEEP = ['name', 'brand', 'store', 'source', 'product', 'base', 'baseQty', 'qty', 'unit', 'parts'];

/** A logged item minus its id, meal and time: what a saved meal stores for each food. */
export function templateOf(item) {
  const t = {};
  for (const k of KEEP) if (item[k] !== undefined) t[k] = JSON.parse(JSON.stringify(item[k])); // also unwraps state proxies
  return t;
}

/** Calorie and macro totals of a list of items or templates. */
export function mealTotals(list) {
  return sumItems(list);
}

/** The foods logged in `meal` on the day before `date`, in the order they were eaten. */
export function yesterdaysMeal(days, date, meal) {
  return (days[addDays(date, -1)] || []).filter((x) => x.meal === meal).slice().sort((a, b) => (a.time < b.time ? -1 : 1));
}

const foodKey = (x) => x.product?.code || `${x.source || ''}|${x.name}`;

/** Are all these foods already among `logged`? Amounts may differ; a food that is twice in the list must be there twice. */
export function alreadyLogged(logged, foods) {
  const left = new Map();
  for (const x of logged) left.set(foodKey(x), (left.get(foodKey(x)) || 0) + 1);
  return foods.every((x) => {
    const n = left.get(foodKey(x)) || 0;
    left.set(foodKey(x), n - 1);
    return n > 0;
  });
}

const plain = (s) => s.trim().toLocaleLowerCase();

/** The saved meal that already has this name, if any. */
export function sameName(saved, name) {
  return saved.find((m) => plain(m.name) === plain(name));
}

/** The name with the first free number after it: "Lunch (2)". */
export function freeName(saved, name) {
  for (let n = 2; ; n++) {
    const next = `${name.trim().slice(0, 54)} (${n})`;
    if (!sameName(saved, next)) return next;
  }
}

/** Saved meals that contain every word of the query, in any order, in their name or their foods. Best matches first. */
export function searchSaved(saved, query) {
  const q = plain(query);
  if (!q) return saved;
  const words = q.split(/\s+/);
  const score = (m) => {
    const name = m.name.toLocaleLowerCase();
    if (name.startsWith(q)) return 4;
    if (name.includes(q)) return 3;
    if (words.every((w) => name.includes(w))) return 2;
    const foods = m.items.map((i) => i.name.toLocaleLowerCase());
    return words.every((w) => name.includes(w) || foods.some((f) => f.includes(w))) ? 1 : 0;
  };
  return saved.map((m) => [m, score(m)]).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1]).map(([m]) => m);
}

export { itemTotals };
