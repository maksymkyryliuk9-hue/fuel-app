// Two open tabs share one saved copy. When the other tab has saved, this puts its data and ours together.
//
// All three arguments are whole app states:
//   base    what both tabs last agreed on (the last state this tab loaded or saved)
//   mine    this tab now, perhaps with a change that isn't saved yet
//   theirs  what the other tab saved
// Knowing `base` tells "they deleted it" (in base, not in theirs) apart from "I just added it" (not in base),
// so deletions stay deleted and nothing just logged is lost.

/** Same content, whatever the order of the keys. */
export function same(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a).filter((k) => a[k] !== undefined);
  const kb = Object.keys(b).filter((k) => b[k] !== undefined);
  return ka.length === kb.length && ka.every((k) => same(a[k], b[k]));
}

/** A single value: ours when we changed it (it is about to be saved, so it is the newest), otherwise theirs. */
const pick = (base, mine, theirs) => (same(mine, base) ? theirs : mine);

/** Every key on its own, so a changed weight here and a changed height there both survive. */
function mergeFields(base = {}, mine = {}, theirs = {}) {
  const out = {};
  for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
    const v = pick(base[k], mine[k], theirs[k]);
    if (v !== undefined) out[k] = v;
  }
  return out;
}

function mergeList(base = [], mine = [], theirs = [], key, { newestFirst = false } = {}) {
  const inBase = new Map(base.map((x) => [key(x), x]));
  const inMine = new Map(mine.map((x) => [key(x), x]));
  const known = new Set(theirs.map(key));
  const kept = [];
  for (const x of theirs) {
    const k = key(x);
    if (inBase.has(k) && !inMine.has(k)) continue; // deleted here
    kept.push(inMine.has(k) ? pick(inBase.get(k), inMine.get(k), x) : x);
  }
  const added = mine.filter((x) => !known.has(key(x)) && !inBase.has(key(x))); // in base but not in theirs: deleted there
  return newestFirst ? [...added, ...kept] : [...kept, ...added];
}

const byDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
const id = (x) => x.id;
const date = (x) => x.date;
const entryKey = (x) => x.key;

export function mergeStates(base, mine, theirs) {
  const out = mergeFields(base, mine, theirs); // anything without a rule below: the newest write wins
  out.profile = mergeFields(base.profile, mine.profile, theirs.profile);
  out.settings = mergeFields(base.settings, mine.settings, theirs.settings);
  out.days = {};
  for (const d of new Set([...Object.keys(theirs.days), ...Object.keys(mine.days)])) {
    const items = mergeList(base.days[d], mine.days[d], theirs.days[d], id);
    if (items.length) out.days[d] = items;
  }
  out.weights = mergeList(base.weights, mine.weights, theirs.weights, date).sort(byDate);
  out.changes = mergeList(base.changes, mine.changes, theirs.changes, JSON.stringify).sort(byDate);
  out.targetLog = mergeList(base.targetLog, mine.targetLog, theirs.targetLog, date).sort(byDate);
  out.saved = mergeList(base.saved, mine.saved, theirs.saved, id, { newestFirst: true });
  const [b, m, t] = [base.memoryHidden, mine.memoryHidden, theirs.memoryHidden];
  out.memoryHidden = {
    ...mergeFields(b, m, t),
    products: mergeList(b.products, m.products, t.products, entryKey),
    notes: mergeList(b.notes, m.notes, t.notes, entryKey)
  };
  return out;
}
