import { describe, it, expect } from 'vitest';
import { mergeStates, same } from './merge.js';

const item = (id, more = {}) => ({ id, name: id, qty: 1, ...more });
const state = (more = {}) => ({
  v: 1, profile: { w: 80, h: 180 }, settings: { lang: 'en', size: 'M' }, days: {}, weights: [], changes: [], targetLog: [], recent: [], saved: [],
  memoryHidden: { products: [], notes: [], clearedAt: 0 }, setupDone: true, ...more
});
const D = '2026-12-20';
const ids = (s) => (s.days[D] || []).map((x) => x.id);

describe('two open tabs', () => {
  const base = state({ days: { [D]: [item('a'), item('b')] }, weights: [{ date: D, kg: 80 }], saved: [{ id: 'm1', name: 'M' }] });

  it('takes the other tab as it is when nothing changed here', () => {
    const theirs = state({ days: { [D]: [item('b', { qty: 2 }), item('c')] }, profile: { w: 81, h: 180 } });
    expect(mergeStates(base, base, theirs)).toEqual(theirs);
  });

  it('keeps foods added in both tabs', () => {
    const mine = { ...base, days: { [D]: [item('a'), item('b'), item('mine')] } };
    const theirs = { ...base, days: { [D]: [item('a'), item('b'), item('theirs')] } };
    expect(ids(mergeStates(base, mine, theirs))).toEqual(['a', 'b', 'theirs', 'mine']);
  });

  it('does not bring back what either tab deleted', () => {
    const mine = { ...base, days: { [D]: [item('b')] } };
    const theirs = { ...base, days: { [D]: [item('a')] } };
    const m = mergeStates(base, mine, theirs);
    expect(m.days).toEqual({});
  });

  it('a change not saved yet wins over the same thing changed in the other tab, field by field', () => {
    const mine = { ...base, days: { [D]: [item('a', { qty: 3 }), item('b')] }, profile: { w: 82, h: 180 }, weights: [{ date: D, kg: 82 }] };
    const theirs = { ...base, days: { [D]: [item('a', { qty: 2 }), item('b', { qty: 5 })] }, profile: { w: 81, h: 181 }, weights: [{ date: '2026-12-19', kg: 79 }, { date: D, kg: 81 }] };
    const m = mergeStates(base, mine, theirs);
    expect(m.days[D].map((x) => x.qty)).toEqual([3, 5]);
    expect(m.profile).toEqual({ w: 82, h: 181 });
    expect(m.weights).toEqual([{ date: '2026-12-19', kg: 79 }, { date: D, kg: 82 }]);
  });

  it('erased data stays erased, and only something logged since survives', () => {
    const mine = { ...base, days: { [D]: [item('a', { qty: 9 }), item('b'), item('new')] } };
    const m = mergeStates(base, mine, state());
    expect(ids(m)).toEqual(['new']);
    expect(m.weights).toEqual([]);
    expect(m.saved).toEqual([]);
  });

  it('merges saved meals and removed memory entries', () => {
    const mine = { ...base, saved: [{ id: 'm2' }, { id: 'm1', name: 'M' }], memoryHidden: { products: [{ key: '1', at: 1 }], notes: [], clearedAt: 0 } };
    const theirs = { ...base, saved: [{ id: 'm3' }], memoryHidden: { products: [{ key: '2', at: 2 }], notes: [], clearedAt: 9 } };
    const m = mergeStates(base, mine, theirs);
    expect(m.saved.map((x) => x.id)).toEqual(['m2', 'm3']);
    expect(m.memoryHidden).toEqual({ products: [{ key: '2', at: 2 }, { key: '1', at: 1 }], notes: [], clearedAt: 9 });
  });

  it('compares content, not key order', () => {
    expect(same({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 })).toBe(true);
    expect(same({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(same([], {})).toBe(false);
  });
});
