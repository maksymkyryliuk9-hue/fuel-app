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
  const w = { codes: CODES, off: true, bulk: true, redis: true, single: [], bulkReads: [], stored: new Map(), sets: [] };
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
    if (url.hostname === 'search.openfoodfacts.org') return json({ hits: w.codes.map((code) => ({ code })) });
    if (url.pathname === '/api/v2/search') {
      const codes = url.searchParams.get('code').split(',');
      w.bulkReads.push(codes);
      return w.off && w.bulk ? json({ products: codes.map(label).reverse() }) : json({}, 503);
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
  it('reads all its products in one request, in search order', async () => {
    const res = await search();
    expect(res.body.products.map((p) => p.code)).toEqual(CODES);
    expect(w.bulkReads).toEqual([CODES]);
    expect(w.single).toEqual([]);
  });

  it('asks only for products it has not saved', async () => {
    await search();
    w.codes = [...CODES, '5000159407236', '4000417025005'];
    const res = await search();
    expect(res.body.products).toHaveLength(8);
    expect(w.bulkReads[1]).toEqual(['5000159407236', '4000417025005']);
  });

  it('reads products one by one if the bulk request fails', async () => {
    w.bulk = false;
    const res = await search();
    expect(res.body.products).toHaveLength(6);
    expect(w.single).toEqual(CODES);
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
    const res = await get({ barcode: CODES[1] });
    expect(w.single).toHaveLength(2);
    expect(res.code).toBe(200);
    expect(res.body.product.code).toBe(CODES[1]);
  });

  it('does not save a code Open Food Facts does not know, so a new listing shows up', async () => {
    vi.stubGlobal('fetch', async (u, i) => (String(u).includes('/product/') ? json({ status: 0 }, 404) : w.fetch(u, i)));
    expect((await get({ barcode: CODES[1] })).body.error).toBe('not_found');
    expect(w.sets).toEqual([]);
  });
});
