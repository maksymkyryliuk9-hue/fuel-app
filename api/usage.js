// Owner-only: daily scan counts and token totals, to work out what a scan costs.
// Needs APP_ACCESS_CODE (sent as x-access-code). Totals are kept in Upstash Redis for 400 days;
// without Redis they cover only the current server instance.
import { accessCode, checkAccess, cors, limiterKind, method, readUsage } from './_shared.js';

export default async function handler(req, res) {
  if (cors(req, res) || !method(req, res, 'GET')) return;
  res.setHeader('Cache-Control', 'no-store');
  if (!accessCode()) return res.status(403).json({ error: 'owner_only' });
  if (!checkAccess(req, res)) return;

  const days = Math.min(400, Math.max(1, Number.parseInt(req.query?.days, 10) || 30));
  try {
    const rows = await readUsage(days);
    return res.status(200).json({ store: limiterKind(), days: rows, models: summarise(rows) });
  } catch (e) {
    console.error('usage read failed', String(e?.message || e));
    return res.status(502).json({ error: 'usage_unavailable' });
  }
}

/** Per-model totals and average tokens per call across the period. */
export function summarise(rows) {
  const out = {};
  for (const row of rows) {
    for (const [field, n] of Object.entries(row)) {
      const i = field.lastIndexOf(':');
      if (i < 0) continue;
      const model = field.slice(0, i);
      const m = (out[model] ||= { calls: 0, in: 0, out: 0, cacheRead: 0, cacheWrite: 0 });
      m[field.slice(i + 1)] = (m[field.slice(i + 1)] || 0) + Number(n);
    }
  }
  for (const m of Object.values(out)) {
    m.avgIn = m.calls ? Math.round(m.in / m.calls) : 0;
    m.avgOut = m.calls ? Math.round(m.out / m.calls) : 0;
  }
  return out;
}
