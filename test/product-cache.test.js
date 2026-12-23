// How catalogue searches and barcode lookups stay within Open Food Facts' request limits.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import catalogue from '../api/catalogue.js';
import { _resetMemory } from '../api/_shared.js';

const DAY = 86400000;
const CODES = ['4006381333931', '5449000000996', '3017620422003', '96385074', '0036000291452', '5057008003583'];
const label = (code) => ({ code, product_name: `Food ${code}`, nutriments: { 'energy-kcal_100g': 60, proteins_100g: 11, carbohydrates_100g: 4, fat_100g: 0 } });
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

/** Open Food Facts and Upstash, each of which can be switched off. */
function world() {
  const w = { codes: CODES, off: true, search: true, redis: true, single: [], searches: [], stored: new Map(), sets: [] };
  w.hit = label;
  w.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.hostname === 'redis.test') {
      if (!w.redis) return json({}, 500);
      return json(JSON.parse(init.body).map(([cmd, key, ...a]) => {
        if (cmd === 'MGET') return { result: [key, ...a].map((k) => w.stored.get(k) ?? null) };
        if (cmd === 'SET') {
          w.stored.set(key, a[0]);
          w.sets.push([key, ...a]);
          return { result: 'OK' };
        }
        return { result: 1 };
      }));
    }
    if (url.hostname === 'search.openfoodfacts.org') {
      const q = url.searchParams.get('q');
      w.searches.push(q);
      if (!w.search) return json({}, 503);
      return json({ hits: w.codes.filter((c) => !q.startsWith('code:') || q === `code:${c}`).map(w.hit) });
    }
    const code = url.pathname.split('/').pop();
    w.single.push(code);
    return w.off ? json({ status: 1, product: label(code) }) : json({}, 429);
  };
  return w;
}

const get = async (query) => {
  const res = { headers: {} };
  res.status = (c) => ((res.code = c), res);
  res.json = (o) => ((res.body = o), res);
  res.setHeader = (k, v) => (res.headers[k] = v);
  await catalogue({ method: 'GET', headers: { 'x-device-id': 'device-eeeeeeeeeeeeeeee' }, query }, res);
  return res;
};
const search = () => get({ q: 'food', store: 'lidl' });

let w;
beforeEach(() => {
  _resetMemory();
  process.env.KV_REST_API_URL = 'https://redis.test';
  process.env.KV_REST_API_TOKEN = 't';
  w = world();
  vi.stubGlobal('fetch', w.fetch);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete process.env.KV_REST_API_URL;
  delete process.env.KV_REST_API_TOKEN;
});

describe('catalogue search', () => {
  it('takes nutrition from the search reply, without reading each product', async () => {
    const res = await search();
    expect(res.body.products.map((p) => p.code)).toEqual(CODES);
    expect(res.body.products[0].per100).toEqual({ kcal: 60, p: 11, c: 4, f: 0 });
    expect(w.searches).toHaveLength(1);
    expect(w.single).toEqual([]);
  });

  it('leaves out results without usable nutrition', async () => {
    w.hit = (code) => (code === CODES[0] ? { code, product_name: 'No label' } : label(code));
    expect((await search()).body.products.map((p) => p.code)).toEqual(CODES.slice(1));
  });

  it('also looks abroad when Ireland has few usable products, without repeating any', async () => {
    w.codes = CODES.slice(0, 3);
    const res = await search();
    expect(w.searches).toHaveLength(2);
    expect(res.body.products).toHaveLength(3);
  });

  it('works without Redis, connected or not', async () => {
    w.redis = false;
    expect((await search()).body.products).toHaveLength(6);
    delete process.env.KV_REST_API_URL;
    expect((await search()).body.products).toHaveLength(6);
  });
});

describe('barcode lookup', () => {
  it('answers from a product saved by an earlier search', async () => {
    await search();
    const res = await get({ barcode: CODES[1] });
    expect(res.body.product.code).toBe(CODES[1]);
    expect(w.single).toEqual([]);
  });

  it('remembers that a product has no usable nutrition', async () => {
    w.stored.set(`off:1:${CODES[1]}`, JSON.stringify({ at: Date.now(), p: false }));
    const res = await get({ barcode: CODES[1] });
    expect(res.code).toBe(404);
    expect(res.body.error).toBe('no_nutrition');
    expect(w.single).toEqual([]);
  });

  it('refreshes a saved product after a week, and uses the old copy if that fails', async () => {
    await get({ barcode: CODES[1] });
    expect(w.single).toHaveLength(1);
    expect(w.sets[0].slice(2)).toEqual(['EX', 30 * 86400]);
    vi.useFakeTimers({ now: Date.now() + 8 * DAY, toFake: ['Date'] });
    w.off = false;
    w.search = false;
    const res = await get({ barcode: CODES[1] });
    expect(w.single).toHaveLength(2);
    expect(res.code).toBe(200);
    expect(res.body.product.code).toBe(CODES[1]);
  });

  it('asks the search service when the product service refuses', async () => {
    w.off = false;
    const res = await get({ barcode: CODES[1] });
    expect(res.code).toBe(200);
    expect(res.body.product.code).toBe(CODES[1]);
    expect(w.searches).toEqual([`code:${CODES[1]}`]);
  });

  it('says unavailable, not "not found", when the search service has no answer either', async () => {
    w.off = false;
    w.codes = [];
    expect((await get({ barcode: CODES[1] })).code).toBe(502);
    w.search = false;
    expect((await get({ barcode: CODES[1] })).code).toBe(502);
  });

  it('does not save a code Open Food Facts does not know, so a new listing shows up', async () => {
    vi.stubGlobal('fetch', async (u, i) => (String(u).includes('/product/') ? json({ status: 0 }, 404) : w.fetch(u, i)));
    expect((await get({ barcode: CODES[1] })).body.error).toBe('not_found');
    expect(w.sets).toEqual([]);
  });
});
