import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import catalogue, { clean, toProduct } from '../api/catalogue.js';
import { _resetMemory } from '../api/_shared.js';

describe('catalogue helpers', () => {
  it('strips search syntax from queries', () => {
    expect(clean('skyr" stores:tesco (x)')).toBe('skyr stores tesco x');
    expect(clean('творог 5%')).toBe('творог 5');
  });
  it('writes the brand tags of search results like names', () => {
    const brand = (brands) => toProduct({ code: '4', product_name: 'Cheese', brands, nutriments: { 'energy-kcal_100g': 400, proteins_100g: 25, carbohydrates_100g: 0, fat_100g: 34 } }).brand;
    expect(brand(['valley-spire'])).toBe('Valley Spire');
    expect(brand(['xx:tesco', 'other'])).toBe('Tesco');
    expect(brand('innocent')).toBe('innocent');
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
  const search = async (reply) => {
    _resetMemory();
    vi.stubGlobal('fetch', reply);
    const res = { headers: {} };
    res.status = (c) => ((res.code = c), res);
    res.json = (o) => ((res.body = o), res);
    res.setHeader = (k, v) => (res.headers[k] = v);
    await catalogue({ method: 'GET', headers: { 'x-device-id': 'device-dddddddddddddddd' }, query: { q: 'skyr', store: 'lidl' } }, res);
    return res;
  };
  beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}));
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([
    ['times out', async () => { throw new DOMException('aborted', 'AbortError'); }],
    ['refuses the request', async () => new Response('busy', { status: 429 })],
    ['sends something else', async () => new Response('{"errors":[{"title":"x"}]}', { status: 200 })]
  ])('reports it as unavailable, uncached, when it %s', async (_name, reply) => {
    const res = await search(reply);
    expect(res.code).toBe(502);
    expect(res.body.error).toBe('catalogue_unavailable');
    expect(res.headers['Cache-Control']).toBeUndefined();
  });

  it('keeps a real "nothing found" for a day', async () => {
    const res = await search(async () => new Response('{"hits":[]}', { status: 200 }));
    expect(res.body.products).toEqual([]);
    expect(res.headers['Cache-Control']).toContain('s-maxage=86400');
  });
});
