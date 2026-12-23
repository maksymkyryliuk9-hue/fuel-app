// Store catalogue search backed by Open Food Facts (open database of product labels).
// 1. Find products sold at the chosen store in Ireland (falls back to the same store elsewhere).
// 2. Fetch label nutrition for the top matches in parallel.
import { cors, guard, method, RULES } from './_shared.js';
import { normaliseGtin } from '../src/lib/gtin.js';

const UA = 'FuelTracker/1.0 (personal calorie tracker; contact via app owner)';
const STORES = { lidl: 'lidl', tesco: 'tesco', dunnes: 'dunnes-stores', aldi: 'aldi', supervalu: 'supervalu' };
const MAX = 12;
const FIELDS = 'code,product_name,product_name_en,brands,quantity,serving_quantity,serving_quantity_unit,product_quantity_unit,nutriments';

export const config = { maxDuration: 20 };

export default async function handler(req, res) {
  // Product data is public and cached at the edge, so any origin may read it.
  if (cors(req, res, { open: true }) || !method(req, res, 'GET')) return;
  if (req.query.barcode != null) return barcodeLookup(req, res);
  const q = clean(req.query.q);
  const tag = STORES[req.query.store] || STORES.lidl;
  if (q.length < 2) return res.status(400).json({ error: 'query_too_short' });
  if (!(await guard(req, res, RULES.catalogue))) return;

  try {
    let codes = await search(`${q} stores:${tag} countries:"en:ireland"`);
    let broadened = false;
    if (codes.length < 5) {
      const more = await search(`${q} stores:${tag}`);
      broadened = more.length > codes.length;
      codes = [...new Set([...codes, ...more])];
    }
    const found = await Promise.allSettled(codes.slice(0, MAX).map((code) => productByCode(code, 6000)));
    const products = found.map((f) => f.value).filter(Boolean);
    const unread = found.filter((f) => f.status === 'rejected').length;
    // Products that could not be read are not "no results": say so, and never keep that answer at the edge.
    if (unread && !products.length) throw found.find((f) => f.status === 'rejected').reason;
    res.setHeader('Cache-Control', unread ? 'no-store' : 'public, s-maxage=86400, stale-while-revalidate=604800');
    return res.status(200).json({ products, broadened });
  } catch (e) {
    console.error('catalogue search failed', String(e?.message || e));
    return res.status(502).json({ error: 'catalogue_unavailable' });
  }
}

/** One product by its barcode: 200 { product }, 404 not_found, 400 bad_barcode. */
async function barcodeLookup(req, res) {
  const code = normaliseGtin(req.query.barcode);
  if (!code) return res.status(400).json({ error: 'bad_barcode' });
  if (!(await guard(req, res, RULES.catalogue))) return;
  try {
    const found = await productByCode(code);
    if (!found) {
      res.setHeader('Cache-Control', 'public, s-maxage=3600');
      return res.status(404).json({ error: found === false ? 'no_nutrition' : 'not_found', code });
    }
    res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=604800');
    return res.status(200).json({ product: found });
  } catch (e) {
    console.error('barcode lookup failed', String(e?.message || e));
    return res.status(502).json({ error: 'catalogue_unavailable' });
  }
}

/** Tells "not in the database, or no label nutrition" (null) apart from "could not reach it" (throws). */
async function productByCode(code, ms = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}?fields=${FIELDS}`, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: ctrl.signal
    });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error('http ' + r.status);
    const d = await r.json();
    if (d.status === 0 || !d.product) return null;
    return toProduct(d.product) || false; // false: listed, but without usable nutrition values
  } finally {
    clearTimeout(timer);
  }
}

/** Keep letters, digits, spaces and a few joiners; drop query syntax characters. */
export function clean(q) {
  return String(q || '')
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}\s'&-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
}

async function getJson(url, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: ctrl.signal });
    if (!r.ok) throw new Error('http ' + r.status);
    return await r.json();
  } finally {
    clearTimeout(timer);
  }
}

async function search(query) {
  const u = new URL('https://search.openfoodfacts.org/search');
  u.searchParams.set('q', query);
  u.searchParams.set('page_size', '24');
  u.searchParams.set('fields', 'code');
  const d = await getJson(u, 8000);
  return (d.hits || []).map((h) => h.code).filter((c) => /^\d{6,14}$/.test(String(c)));
}

export function toProduct(p) {
  if (!p) return null;
  const n = p.nutriments || {};
  const num = (v) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);
  let kcal = num(n['energy-kcal_100g']);
  if (!Number.isFinite(kcal) && Number.isFinite(num(n.energy_100g))) kcal = num(n.energy_100g) / 4.184;
  // Water and diet drinks are 0 kcal, often with the rest of the label left out: nothing there means 0.
  const macro = (v) => (kcal === 0 && !Number.isFinite(num(v)) ? 0 : num(v));
  const pr = macro(n.proteins_100g);
  const c = macro(n.carbohydrates_100g);
  const f = macro(n.fat_100g);
  if (kcal === 0 && (pr >= 1 || f >= 1)) return null; // protein or fat always has calories, so the 0 is a gap in the data
  const name = (p.product_name_en || p.product_name || '').trim();
  if (!name || ![kcal, pr, c, f].every(Number.isFinite) || kcal < 0 || kcal > 950) return null;
  const brands = (Array.isArray(p.brands) ? p.brands : String(p.brands || '').split(','))
    .map((b) => b.replace(/^[a-z]{2}:/, '').trim())
    .filter(Boolean);
  const unit = String(p.product_quantity_unit || p.serving_quantity_unit || '').toLowerCase();
  const liquid = unit === 'ml' || /\b\d+(\.\d+)?\s?(ml|cl|l)\b/i.test(String(p.quantity || ''));
  const serving = num(p.serving_quantity);
  return {
    code: String(p.code),
    name: titleCase(name),
    brand: brands[0] ? titleCase(brands[0]) : '',
    quantity: String(p.quantity || '').trim(),
    servingG: Number.isFinite(serving) && serving > 0 && serving < 2000 ? Math.round(serving) : null,
    liquid,
    per100: { kcal: round1(kcal), p: round1(pr), c: round1(c), f: round1(f) }
  };
}

const round1 = (v) => Math.round(v * 10) / 10;
function titleCase(s) {
  return s === s.toUpperCase() ? s.toLowerCase().replace(/(^|\s)\p{L}/gu, (m) => m.toUpperCase()) : s;
}
