import { describe, it, expect } from 'vitest';
import { buildMemory, memoryPayload, guessSummary, MAX_USUAL, MAX_CORRECTIONS } from './memory.js';

const prod = (code, name, kcal = 200) => ({ code, name, brand: 'B', per100: { kcal, p: 20, c: 0, f: 10 } });
const cat = (id, code, name, qty, store = 'Lidl IE') => ({ id, source: 'catalogue', product: prod(code, name), store, qty, unit: 'g' });
const TODAY = new Date('2026-12-03T12:00:00Z');

describe('food memory', () => {
  const days = {
    '2026-12-01': [cat('a', '1', 'Ribeye', 220), cat('b', '2', 'Sirloin', 250, 'Tesco IE')],
    '2026-11-20': [cat('c', '1', 'Ribeye', 240)],
    '2026-08-01': [cat('d', '1', 'Ribeye', 230), cat('e', '3', 'Old yoghurt', 150)],
    '2026-12-02': [
      { id: 'p1', source: 'photo', name: 'Steak & chips', qty: 1, clarify: 'Lidl ribeye 250 g', guess: 'Steak ~180 g' },
      { id: 'p2', source: 'photo', name: 'Porridge', qty: 1.5 },
      { id: 'p3', source: 'photo', name: 'Salad', qty: 1 }
    ]
  };

  it('ranks products by how often and how recently they were picked, with the usual amount', () => {
    const m = buildMemory(days, {}, TODAY);
    expect(m.usual.map((u) => u.name)).toEqual(['Ribeye', 'Sirloin', 'Old yoghurt']);
    expect(m.usual[0]).toMatchObject({ count: 3, typical: 230, store: 'Lidl IE', last: '2026-12-01' });
    expect(m.usual[1].store).toBe('Tesco IE');
  });

  it('counts packs scanned by barcode alongside catalogue picks', () => {
    const scanned = { id: 'x', source: 'barcode', product: prod('1', 'Ribeye'), qty: 260, unit: 'g' };
    const m = buildMemory({ ...days, '2026-12-03': [scanned] }, {}, TODAY);
    expect(m.usual[0]).toMatchObject({ name: 'Ribeye', count: 4, store: 'Lidl IE' });
  });

  it('keeps clarified scans and portion changes as corrections, newest first', () => {
    const m = buildMemory(days, {}, TODAY);
    expect(m.corrections.map((c) => c.id)).toEqual(['p1', 'p2']);
    expect(m.corrections[0]).toMatchObject({ note: 'Lidl ribeye 250 g', guess: 'Steak ~180 g', portion: null });
    expect(m.corrections[1].portion).toBe(1.5);
  });

  it('leaves out what the user told it to forget', () => {
    const m = buildMemory(days, { products: ['1'], notes: ['p1'] }, TODAY);
    expect(m.usual.map((u) => u.name)).toEqual(['Sirloin', 'Old yoghurt']);
    expect(m.corrections.map((c) => c.id)).toEqual(['p2']);
  });

  it('clears everything logged so far, not only the items that fit in the list', () => {
    const many = {
      '2026-12-01': Array.from({ length: MAX_USUAL + 10 }, (_, i) => cat('c' + i, 'code' + i, 'Product ' + i, 100)),
      '2026-12-02': Array.from({ length: MAX_CORRECTIONS + 5 }, (_, i) => ({ id: 'n' + i, at: 1000, source: 'photo', name: 'Meal ' + i, qty: 1, clarify: 'note' }))
    };
    expect(buildMemory(many, {}, TODAY).usual).toHaveLength(MAX_USUAL);
    expect(buildMemory(many, {}, TODAY).corrections).toHaveLength(MAX_CORRECTIONS);
    expect(buildMemory(many, { clearedAt: 1000 }, TODAY)).toEqual({ usual: [], corrections: [] });
  });

  it('learns again from what is logged after a clear, but keeps single products forgotten', () => {
    const after = { ...days, '2026-12-03': [{ ...cat('x', '1', 'Ribeye', 300), at: 1001 }, { ...cat('y', '2', 'Sirloin', 250), at: 1001 }] };
    const m = buildMemory(after, { products: ['2'], clearedAt: 1000 }, TODAY);
    expect(m.usual).toHaveLength(1);
    expect(m.usual[0]).toMatchObject({ name: 'Ribeye', count: 1, typical: 300 });
    expect(m.corrections).toEqual([]);
  });

  it('sends only what the server needs', () => {
    const p = memoryPayload(buildMemory(days, {}, TODAY));
    expect(Object.keys(p.usual[0]).sort()).toEqual(['brand', 'count', 'name', 'per100', 'store', 'typical', 'unit']);
    expect(Object.keys(p).sort()).toEqual(['corrections', 'usual']);
    expect(p.corrections[0]).not.toHaveProperty('id');
    expect(guessSummary([{ name: 'Steak', grams: 180.4 }, { name: 'Chips', grams: 150 }])).toBe('Steak ~180 g, Chips ~150 g');
  });
});
