import { describe, it, expect } from 'vitest';
import { cleanData, isDay, validAccessCode } from './validate.js';
import { DEFAULT_PROFILE, sumItems, targets } from './calc.js';

const base = { profile: { ...DEFAULT_PROFILE }, settings: { lang: 'en', size: 'M', motion: 'auto', accessCode: '' } };
const food = (id, more = {}) => ({ id, name: 'Oats', meal: 'breakfast', time: '08:00', source: 'manual', base: { kcal: 300, p: 10, c: 50, f: 6 }, baseQty: 1, qty: 1, unit: 'portion', ...more });
const clean = (data) => cleanData({ v: 1, ...data }, base, 5000);

describe('checking stored data', () => {
  it('leaves good data exactly as it was, with fields it does not know', () => {
    const data = {
      profile: { ...DEFAULT_PROFILE, future: true },
      days: { '2026-12-20': [food('a', { at: 1766000000000, mood: 'good' })] },
      weights: [{ date: '2026-12-20', kg: 80, bf: 20 }],
      changes: [{ date: '2026-12-01', kind: 'start', kcal: 3000 }, { date: '2026-12-02', kind: 'field', field: 'sex', from: 'male', to: 'female', kcal: 2500 }, { date: '2026-12-03', kind: 'later', kcal: 2500 }]
    };
    const r = clean(data);
    expect(r.skipped).toBe(0);
    expect(r.data).toMatchObject(data);
  });

  it('skips and counts broken foods, days, weigh-ins and changes', () => {
    const r = clean({
      days: { '2026-12-20': [null, food('a'), food('b', { base: undefined }), food('c', { qty: '2' }), food('d', { baseQty: 0 })], '2026-12-21': 'lunch', '2026-13-40': [food('x')] },
      weights: [null, { date: '2026-12-20', kg: 80 }, { date: '2026-12-21', kg: '80' }, { date: 'today', kg: 80 }],
      changes: [null, { date: '2026-12-20', kind: 'mode', mode: 'constructor', kcal: 2000 }, { date: '2026-12-20', kind: 'adjust', kcal: 2000 }]
    });
    expect(r.skipped).toBe(4 + 2 + 3 + 3);
    expect(r.data.days).toEqual({ '2026-12-20': [food('a')] });
    expect(r.data.weights).toEqual([{ date: '2026-12-20', kg: 80 }]);
    expect(r.data.changes).toEqual([]);
  });

  it('repairs a damaged target of your own', () => {
    const profile = (x) => clean({ profile: { mode: 'custom', ...x } });
    const r = profile({ custom: { delta: -9000, protein: 'x', carbs: 200, fat: 60 } });
    expect([r.skipped, r.data.profile.mode, r.data.profile.custom]).toEqual([1, 'custom', { delta: -1500, carbs: 200, fat: 60 }]);
    for (const custom of [undefined, null, { delta: '5' }]) expect(profile({ custom }).data.profile.mode).toBe('recomp');
  });

  it('never lets a number that is not one into the maths', () => {
    const r = clean({ profile: { w: '89,5', h: 0, age: null, bf: 1e999, mode: 'turbo', sex: 'x', adjust: NaN }, days: { '2026-12-20': [food('a')] } });
    expect(r.skipped).toBe(7);
    expect(r.data.profile.h).toBe(120);
    const t = targets(r.data.profile);
    for (const k of ['kcal', 'protein', 'carbs', 'fat', 'weeklyChangeKg']) expect(t[k]).toSatisfy(Number.isFinite, k);
    expect(sumItems(r.data.days['2026-12-20']).kcal).toBe(300);
  });

  it('repairs what can be repaired: missing IDs, meals, times and unusable products', () => {
    const { data, skipped } = clean({ days: { '2026-12-20': [food(undefined, { meal: 'brunch', time: null, product: { code: '1' } })] } });
    expect(skipped).toBe(0);
    expect(data.days['2026-12-20'][0]).toMatchObject({ id: '2026-12-20-1', meal: 'snack', time: '12:00' });
    expect(data.days['2026-12-20'][0]).not.toHaveProperty('product');
  });

  it('keeps one entry per ID or date, so lists on screen have no repeats', () => {
    const r = clean({ days: { '2026-12-20': [food('a', { qty: 1 }), food('a', { qty: 2 })] }, weights: [{ date: '2026-12-20', kg: 80 }, { date: '2026-12-20', kg: 81 }] });
    expect(r.data.days['2026-12-20'].map((x) => x.qty)).toEqual([2]);
    expect(r.data.weights).toEqual([{ date: '2026-12-20', kg: 81 }]);
  });

  it('checks the foods inside saved meals and keeps more than 50 of them', () => {
    const r = clean({ saved: [{ id: 'm', name: 'Lunch', items: [food('a'), null] }, { id: 'n', name: 'Bad', items: [null] }, ...Array.from({ length: 55 }, (_, i) => ({ id: 's' + i, name: 'S' + i, items: [food('a')] }))] });
    expect(r.data.saved).toHaveLength(56);
    expect(r.data.saved[0].items).toHaveLength(1);
    expect(r.skipped).toBe(2);
  });

  it('gives removed memory entries from older versions a time', () => {
    const { data } = clean({ memoryHidden: { products: ['123', { key: '9', at: 7 }], notes: ['a1'] } });
    expect(data.memoryHidden).toEqual({ products: [{ key: '123', at: 5000 }, { key: '9', at: 7 }], notes: [{ key: 'a1', at: 5000 }], clearedAt: 0 });
  });

  it('drops an access code that would break every request', () => {
    expect(validAccessCode('pa$$ word-1')).toBe(true);
    expect(validAccessCode('пароль')).toBe(false);
    expect(clean({ settings: { accessCode: 'пароль' } }).data.settings.accessCode).toBe('');
  });

  it('knows real dates', () => {
    expect(['2026-02-28', '2024-02-29'].every(isDay)).toBe(true);
    expect(['2026-02-29', '2026-1-1', '', null, '2026-12-20x'].some(isDay)).toBe(false);
  });
});
