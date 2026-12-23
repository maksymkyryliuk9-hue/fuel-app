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

/**
 * days: { 'YYYY-MM-DD': [item, ...] } from the log.
 * hidden: { products: [code], notes: [itemId] } the user removed in Settings.
 * Returns { usual, corrections }, best first and capped, plus `all`: the keys of everything remembered,
 * including what the caps leave out, so clearing the memory can't let the next items take their place.
 */
export function buildMemory(days, hidden = {}, today = new Date()) {
  const hideP = new Set(hidden.products || []);
  const hideN = new Set(hidden.notes || []);
  const now = today.getTime();
  const byCode = new Map();
  const corrections = [];

  for (const [date, items] of Object.entries(days || {})) {
    if (!Array.isArray(items)) continue;
    const ageDays = Math.max(0, (now - Date.parse(date)) / DAY) || 0;
    for (const it of items) {
      if (!it) continue;
      if ((it.source === 'catalogue' || it.source === 'barcode') && it.product?.code && !hideP.has(it.product.code)) {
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
      if (it.source === 'photo' && !hideN.has(it.id)) {
        const portion = Number.isFinite(it.qty) && Math.abs(it.qty - 1) > 0.01 ? it.qty : null;
        if (it.clarify || portion) {
          corrections.push({ id: it.id, date, title: it.name, guess: it.guess || '', note: it.clarify || '', portion });
        }
      }
    }
  }

  const usual = [...byCode.values()]
    .map(({ qtys, recency, ...u }) => ({ ...u, typical: qtys.length ? Math.round(median(qtys) / 5) * 5 || Math.round(median(qtys)) : null, score: u.count + 2 * recency }))
    .sort((a, b) => b.score - a.score || (a.last < b.last ? 1 : -1))
    .slice(0, MAX_USUAL);

  corrections.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const all = { products: [...byCode.keys()], notes: corrections.map((c) => c.id) };
  return { usual, corrections: corrections.slice(0, MAX_CORRECTIONS), all };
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
