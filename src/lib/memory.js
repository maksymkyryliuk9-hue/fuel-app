// Food memory: what the user usually eats, built on the device from their own log.
// Sent with each photo scan so the estimate leans on their real products, portions and past corrections.

export const MAX_USUAL = 30;
export const MAX_CORRECTIONS = 15;

const DAY = 86400000;
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** A list of removed entries as key -> time of removal. */
function hiddenTimes(list) {
  return new Map((list || []).map((x) => (typeof x === 'string' ? [x, Infinity] : [x.key, x.at])));
}

const correctionKey = (title, portion, note) => JSON.stringify([(title || '').trim().toLowerCase(), portion, note]);

/**
 * What identifies a correction, so that every copy of a meal counts as one. Repeats and saved meals copy the
 * portion but not the note, so a correction with both also covers its copies without the note.
 */
export function correctionKeys(c) {
  const own = correctionKey(c.title, c.portion, c.note);
  return c.note && c.portion ? [own, correctionKey(c.title, c.portion, '')] : [own];
}

/**
 * days: { 'YYYY-MM-DD': [item, ...] } from the log.
 * hidden: what the user removed in Settings. products and notes are lists of { key, at }: a product code or a
 * correction (see correctionKeys), and when it was removed (ms). clearedAt is when they last cleared everything.
 * Items logged up to that time are skipped, later ones are learned again. Items without `at` count as older.
 * A plain string instead of { key, at } has no time and stays hidden.
 * Returns { usual, corrections }, best first.
 */
export function buildMemory(days, hidden = {}, today = new Date()) {
  const hideP = hiddenTimes(hidden.products);
  const hideN = hiddenTimes(hidden.notes);
  const isHidden = (times, key, it) => times.has(key) && (it.at || 0) <= times.get(key);
  const clearedAt = hidden.clearedAt || 0;
  const now = today.getTime();
  const byCode = new Map();
  const corrections = [];

  for (const [date, items] of Object.entries(days || {})) {
    if (!Array.isArray(items)) continue;
    const ageDays = Math.max(0, (now - Date.parse(date)) / DAY) || 0;
    for (const it of items) {
      if (!it || (clearedAt && (it.at || 0) <= clearedAt)) continue;
      if ((it.source === 'catalogue' || it.source === 'barcode') && it.product?.code && !isHidden(hideP, it.product.code, it)) {
        const p = it.product;
        let u = byCode.get(p.code);
        if (!u) {
          u = { code: p.code, name: p.name, brand: p.brand || '', store: it.store || '', per100: p.per100, unit: it.unit || 'g', count: 0, last: '', qtys: [], recency: 0 };
          byCode.set(p.code, u);
        }
        u.count++;
        if (Number.isFinite(it.qty) && it.qty > 0) u.qtys.push(it.qty);
        // Each pick counts for more when recent: full weight today, half after a month.
        u.recency += Math.pow(0.5, ageDays / 30);
        if (date >= u.last) {
          u.last = date;
          if (it.store) u.store = it.store;
        }
      }
      if (it.source === 'photo' && !hideN.has(it.id)) { // older versions removed corrections by item ID
        const portion = Number.isFinite(it.qty) && Math.abs(it.qty - 1) > 0.01 ? it.qty : null;
        if (it.clarify || portion) {
          const c = { id: it.id, date, title: it.name, guess: it.guess || '', note: it.clarify || '', portion };
          if (!correctionKeys(c).some((k) => isHidden(hideN, k, it))) corrections.push(c);
        }
      }
    }
  }

  const usual = [...byCode.values()]
    .map(({ qtys, recency, ...u }) => ({ ...u, typical: qtys.length ? Math.round(median(qtys) / 5) * 5 || Math.round(median(qtys)) : null, score: u.count + 2 * recency }))
    .sort((a, b) => b.score - a.score || (a.last < b.last ? 1 : -1))
    .slice(0, MAX_USUAL);

  corrections.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  // One line per correction: with its note where there is one, and dated by the newest copy.
  const unique = new Map();
  const withNote = new Map(corrections.filter((c) => c.note && c.portion).reverse().map((c) => [correctionKeys(c)[1], c]));
  for (const c of corrections) {
    const full = c.note ? c : withNote.get(correctionKeys(c)[0]) || c;
    const key = correctionKeys(full)[0];
    if (!unique.has(key)) unique.set(key, { ...full, date: c.date });
  }
  return { usual, corrections: [...unique.values()].slice(0, MAX_CORRECTIONS) };
}

/** The compact form sent to the server with a scan. */
export function memoryPayload(mem) {
  return {
    usual: mem.usual.map((u) => ({ name: u.name, brand: u.brand, store: u.store, count: u.count, typical: u.typical, unit: u.unit, per100: u.per100 })),
    corrections: mem.corrections.map((c) => ({ title: c.title, guess: c.guess, note: c.note, portion: c.portion }))
  };
}

/** One line describing what the AI guessed, kept with a clarified meal. */
export function guessSummary(items) {
  return (items || [])
    .slice(0, 8)
    .map((i) => `${i.name} ~${Math.round(i.grams)} g`)
    .join(', ');
}
