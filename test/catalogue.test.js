import { describe, it, expect, afterEach, vi } from 'vitest';
import catalogue, { clean, toProduct } from '../api/catalogue.js';
import { _resetMemory } from '../api/_shared.js';

describe('catalogue helpers', () => {
  it('strips search syntax from queries', () => {
    expect(clean('skyr" stores:tesco (x)')).toBe('skyr stores tesco x');
    expect(clean('творог 5%')).toBe('творог 5');
  });
  it('maps label data and drops products without nutrition', () => {
    const p = toProduct({ code: '20692230', product_name: 'SKYR NATURAL', brands: 'xx:Milbona', quantity: '450 g', serving_quantity: 150, nutriments: { 'energy-kcal_100g': 60, proteins_100g: 11, carbohydrates_100g: 4, fat_100g: 0.2 } });
    expect(p).toMatchObject({ name: 'Skyr Natural', brand: 'Milbona', servingG: 150, liquid: false, per100: { kcal: 60, p: 11, c: 4, f: 0.2 } });
    expect(toProduct({ code: '1', product_name: 'Mystery', nutriments: {} })).toBeNull();
    expect(toProduct({ code: '2', product_name: 'Milk', quantity: '1 l', nutriments: { energy_100g: 268, proteins_100g: 3.3, carbohydrates_100g: 4.8, fat_100g: 3.5 } })).toMatchObject({ liquid: true, per100: { kcal: 64.1 } });
  });
  it('accepts water and diet drinks, but not a 0 that contradicts the rest of the label', () => {
    const drink = (nutriments) => toProduct({ code: '3', product_name: 'Drink', quantity: '500 ml', nutriments });
    expect(drink({ 'energy-kcal_100g': 0, proteins_100g: 0, carbohydrates_100g: 0, fat_100g: 0 })).toMatchObject({ per100: { kcal: 0, p: 0, c: 0, f: 0 } });
    expect(drink({ 'energy-kcal_100g': 0 })).toMatchObject({ per100: { kcal: 0, p: 0, c: 0, f: 0 } });
    expect(drink({ 'energy-kcal_100g': 0, proteins_100g: 20, carbohydrates_100g: 3, fat_100g: 5 })).toBeNull();
    expect(drink({ 'energy-kcal_100g': 40 })).toBeNull();
  });
});

describe('catalogue search when Open Food Facts is struggling', () => {
  const found = (code) => new Response(JSON.stringify({ status: 1, product: { code, product_name: `Skyr ${code}`, nutriments: { 'energy-kcal_100g': 60, proteins_100g: 11, carbohydrates_100g: 4, fat_100g: 0 } } }), { status: 200 });
  const codes = ['4006381333931', '5449000000996', '3017620422003', '96385074', '0036000291452'];
  const search = async (product) => {
    _resetMemory();
    vi.stubGlobal('fetch', async (url) => {
      if (String(url).includes('search.openfoodfacts.org')) return new Response(JSON.stringify({ hits: codes.map((code) => ({ code })) }), { status: 200 });
      return product(String(url).match(/product\/(\d+)/)[1]);
    });
    const res = { headers: {} };
    res.status = (c) => ((res.code = c), res);
    res.json = (o) => ((res.body = o), res);
    res.setHeader = (k, v) => (res.headers[k] = v);
    await catalogue({ method: 'GET', headers: { 'x-device-id': 'device-dddddddddddddddd' }, query: { q: 'skyr', store: 'lidl' } }, res);
    return res;
  };
  afterEach(() => vi.unstubAllGlobals());

  it('reports it as unavailable, uncached, when no product could be read', async () => {
    const res = await search(async () => { throw new DOMException('aborted', 'AbortError'); });
    expect(res.code).toBe(502);
    expect(res.body.error).toBe('catalogue_unavailable');
    expect(res.headers['Cache-Control']).toBeUndefined();
  });

  it('shows what it could read, but does not keep an incomplete list for a day', async () => {
    const res = await search(async (code) => (code === codes[0] ? found(code) : new Response('busy', { status: 503 })));
    expect(res.code).toBe(200);
    expect(res.body.products).toHaveLength(1);
    expect(res.headers['Cache-Control']).toBe('no-store');
  });

  it('keeps a complete list for a day, leaving out products that do not exist', async () => {
    const res = await search(async (code) => (code === codes[0] ? new Response('{"status":0}', { status: 404 }) : found(code)));
    expect(res.body.products).toHaveLength(4);
    expect(res.headers['Cache-Control']).toContain('s-maxage=86400');
  });
});
