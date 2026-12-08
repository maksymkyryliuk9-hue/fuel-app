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

/** Saved meals whose name (or any food in them) contains the query, best matches first. */
export function searchSaved(saved, query) {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return saved;
  const score = (m) => {
    const name = m.name.toLocaleLowerCase();
    if (name.startsWith(q)) return 3;
    if (name.includes(q)) return 2;
    return m.items.some((i) => i.name.toLocaleLowerCase().includes(q)) ? 1 : 0;
  };
  return saved.map((m) => [m, score(m)]).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1]).map(([m]) => m);
}

export { itemTotals };
