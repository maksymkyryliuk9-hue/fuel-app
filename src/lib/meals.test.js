import { describe, it, expect } from 'vitest';
import { templateOf, mealTotals, yesterdaysMeal, searchSaved, alreadyLogged, sameName, freeName } from './meals.js';

const skyr = { id: 'a1', meal: 'breakfast', time: '07:40', name: 'Skyr', brand: 'Milbona', store: 'Lidl IE', source: 'catalogue', product: { code: '20692230', per100: { kcal: 60, p: 11, c: 4, f: 0.2 } }, base: { kcal: 60, p: 11, c: 4, f: 0.2 }, baseQty: 100, qty: 200, unit: 'g' };
const oats = { id: 'a2', meal: 'breakfast', time: '07:35', name: 'Oats', source: 'manual', base: { kcal: 300, p: 10, c: 50, f: 6 }, baseQty: 1, qty: 1, unit: 'portion' };
const wrap = { id: 'a3', meal: 'lunch', time: '13:00', name: 'Chicken wrap', source: 'photo', base: { kcal: 600, p: 45, c: 55, f: 18 }, baseQty: 1, qty: 1, unit: 'portion', parts: [{ name: 'Wrap', grams: 70 }] };

describe('saved meals', () => {
  it('keeps the food and amount but drops id, meal and time', () => {
    const t = templateOf(skyr);
    expect(t).not.toHaveProperty('id');
    expect(t).not.toHaveProperty('meal');
    expect(t).not.toHaveProperty('time');
    expect(t).toMatchObject({ name: 'Skyr', qty: 200, unit: 'g', product: { code: '20692230' } });
    expect(templateOf(wrap).parts).toEqual([{ name: 'Wrap', grams: 70 }]);
  });

  it('copies nested data so editing the template leaves the log alone', () => {
    const t = templateOf(skyr);
    t.base.kcal = 1;
    expect(skyr.base.kcal).toBe(60);
  });

  it('totals a meal from its amounts', () => {
    expect(mealTotals([templateOf(skyr), templateOf(oats)])).toEqual({ kcal: 420, p: 32, c: 58, f: 6.4 });
  });

  it("finds yesterday's foods for one meal in eating order", () => {
    const days = { '2026-11-29': [skyr, wrap, oats], '2026-11-30': [] };
    expect(yesterdaysMeal(days, '2026-11-30', 'breakfast').map((x) => x.name)).toEqual(['Oats', 'Skyr']);
    expect(yesterdaysMeal(days, '2026-11-30', 'dinner')).toEqual([]);
    expect(yesterdaysMeal(days, '2026-12-01', 'breakfast')).toEqual([]);
    expect(yesterdaysMeal({ '2026-11-30': [skyr] }, '2026-12-01', 'breakfast')).toHaveLength(1);
  });

  it('searches saved meals by name first, then by the foods inside', () => {
    const saved = [
      { id: '1', name: 'Post-gym shake', items: [templateOf(oats)] },
      { id: '2', name: 'Skyr bowl', items: [templateOf(skyr), templateOf(oats)] },
      { id: '3', name: 'Lunch wrap', items: [templateOf(wrap)] }
    ];
    expect(searchSaved(saved, 'skyr').map((m) => m.id)).toEqual(['2']);
    expect(searchSaved(saved, 'oats').map((m) => m.id)).toEqual(['1', '2']);
    expect(searchSaved(saved, 'WRAP').map((m) => m.id)).toEqual(['3']);
    expect(searchSaved(saved, '  ')).toHaveLength(3);
  });

  it('matches the words of a search in any order, across the name and the foods', () => {
    const saved = [{ id: '1', name: 'Usual breakfast', items: [templateOf(oats)] }, { id: '2', name: 'Breakfast', items: [templateOf(skyr)] }];
    expect(searchSaved(saved, 'breakfast usual').map((m) => m.id)).toEqual(['1']);
    expect(searchSaved(saved, 'skyr breakfast').map((m) => m.id)).toEqual(['2']);
    expect(searchSaved(saved, 'breakfast pizza')).toEqual([]);
    expect(searchSaved(saved, 'breakfast').map((m) => m.id)).toEqual(['2', '1']);
  });

  it('knows when all the foods of a meal are already logged, whatever the amount', () => {
    expect(alreadyLogged([{ ...skyr, qty: 50 }, oats, wrap], [oats, skyr])).toBe(true);
    expect(alreadyLogged([skyr], [oats, skyr])).toBe(false);
    expect(alreadyLogged([oats], [oats, oats])).toBe(false);
  });

  it('finds a meal with the same name and a free one next to it', () => {
    const saved = [{ name: 'Lunch' }, { name: 'Lunch (2)' }];
    expect(sameName(saved, ' lunch ')).toBe(saved[0]);
    expect(sameName(saved, 'Dinner')).toBeUndefined();
    expect(freeName(saved, 'Lunch')).toBe('Lunch (3)');
  });
});
