import { describe, it, expect } from 'vitest';
import { rememberRecent, lastAmount, productOnly, searchRecent } from './recent.js';
import { addItem, db, normalise } from './store.svelte.js';

const skyr = { code: '1', name: 'Skyr Natural', brand: 'Milbona', liquid: false, per100: { kcal: 62, p: 11, c: 4, f: 0.2 } };
const milk = { code: '2', name: 'Semi Skimmed Milk', brand: 'Coolree', liquid: true, per100: { kcal: 47, p: 3.4, c: 4.8, f: 1.5 } };

describe('recent products', () => {
  it('keeps the shop and the last amount, newest first, once each', () => {
    let r = rememberRecent([], { product: skyr, store: 'Lidl IE', qty: 200, unit: 'g' });
    r = rememberRecent(r, { product: milk, store: 'Tesco IE', qty: 250, unit: 'ml' });
    r = rememberRecent(r, { product: skyr, qty: 170, unit: 'g' }); // scanned: no shop
    expect(r.map((p) => p.code)).toEqual(['1', '2']);
    expect(r[0]).toMatchObject({ store: 'Lidl IE', last: { qty: 170, unit: 'g' } });
    expect(lastAmount(r, milk)).toBe(250);
    expect(productOnly(r[0])).toEqual(skyr);
  });

  it('has no last amount for older entries, or in the wrong unit', () => {
    expect(lastAmount([skyr], skyr)).toBeNull();
    expect(lastAmount([{ ...milk, last: { qty: 200, unit: 'g' } }], milk)).toBeNull();
    expect(lastAmount([], milk)).toBeNull();
  });

  it('ignores foods that are not store products', () => {
    const r = [skyr];
    expect(rememberRecent(r, { name: 'Pasta', qty: 1, unit: 'portion' })).toBe(r);
  });

  it('finds products by name or brand, words in any order', () => {
    expect(searchRecent([skyr, milk], 'milbona sky')).toEqual([skyr]);
    expect(searchRecent([skyr, milk], 'MILK')).toEqual([milk]);
    expect(searchRecent([skyr, milk], ' ')).toHaveLength(2);
    expect(searchRecent([skyr, milk], 'bread')).toEqual([]);
  });

  it('is filled by the log, and older saved lists still load', () => {
    addItem('2026-12-20', { name: skyr.name, product: skyr, store: 'Lidl IE', qty: 180, unit: 'g', meal: 'lunch', time: '12:00' });
    expect(lastAmount(db.recent, skyr)).toBe(180);
    expect(db.days['2026-12-20'][0].product).toEqual(skyr);
    expect(normalise({ v: 1, recent: [skyr] }).recent).toEqual([skyr]);
  });
});
