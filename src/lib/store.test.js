// @vitest-environment client
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Runs against the real store; localStorage is absent in Node, which the adapter tolerates.
let s;
beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-20T12:00:00'));
  vi.resetModules();
  s = await import('./store.svelte.js');
});
afterEach(() => vi.useRealTimers());

describe('targets by day', () => {
  it('setup numbers are not logged as plan changes and apply to every day', () => {
    s.setProfileField('w', 70);
    expect(s.db.changes).toHaveLength(1);
    s.finishSetup();
    expect(s.db.changes).toHaveLength(1);
    expect(s.targetsOn('2026-12-01').kcal).toBe(s.targetsOn('2026-12-20').kcal);
  });

  it('a later change leaves past days with the target they had', () => {
    s.finishSetup();
    const before = s.targetsOn('2026-12-20').kcal;
    vi.setSystemTime(new Date('2026-12-22T12:00:00'));
    s.setMode('cut');
    expect(s.targetsOn('2026-12-21').kcal).toBe(before);
    expect(s.targetsOn('2026-12-22').kcal).toBeLessThan(before);
    expect(s.db.changes.at(-1).kind).toBe('mode');
  });

  it('older data without a target log gets one', () => {
    const n = s.normalise({ v: 1, changes: [{}, {}] });
    expect(n.targetLog).toHaveLength(1);
    expect(n.setupDone).toBe(true);
  });
});

it('a removed food can be put back in its place', () => {
  const ids = ['a', 'b', 'c'].map((name) => s.addItem('2026-12-20', { name, meal: 'lunch', time: '12:00' }));
  const gone = s.removeItem('2026-12-20', ids[1]);
  expect(s.dayItems('2026-12-20').map((i) => i.name)).toEqual(['a', 'c']);
  s.restoreItem(gone);
  expect(s.dayItems('2026-12-20').map((i) => i.name)).toEqual(['a', 'b', 'c']);
});

it('foods logged together can be taken out again, and only those', () => {
  const D = '2026-12-20';
  const soup = { name: 'soup', base: { kcal: 100, p: 1, c: 1, f: 1 }, baseQty: 1, qty: 1, unit: 'portion' };
  s.addItem(D, { ...soup, meal: 'lunch', time: '12:00' });
  const logged = s.logItems(D, 'lunch', [soup, { ...soup, name: 'bread' }]);
  expect(s.dayItems(D)).toHaveLength(3);
  s.unlogItems(logged);
  expect(s.dayItems(D).map((i) => i.name)).toEqual(['soup']);
});

describe('saved meals', () => {
  const foods = [{ name: 'soup', base: { kcal: 100, p: 1, c: 1, f: 1 }, baseQty: 1, qty: 1, unit: 'portion' }];

  it('never drops one to make room; the user picks which one goes, and can undo', () => {
    for (let i = 0; i < s.MAX_SAVED; i++) s.saveMeal('Meal ' + i, foods);
    const before = s.db.saved.map((m) => m.name);
    expect(s.saveMeal('One more', foods)).toBe(null);
    expect(s.db.saved.map((m) => m.name)).toEqual(before);
    const saved = s.saveMeal('One more', foods, { replace: s.db.saved[3].id });
    expect(s.db.saved).toHaveLength(s.MAX_SAVED);
    expect(s.db.saved.map((m) => m.name)).not.toContain(before[3]);
    s.unsaveMeal(saved);
    expect(s.db.saved.map((m) => m.name)).toEqual(before);
  });

  it('renames, deletes and restores in place', () => {
    const { id } = s.saveMeal('A', foods);
    s.saveMeal('B', foods);
    s.renameSaved(id, '  Soup day ');
    s.renameSaved(id, ' ');
    const gone = s.deleteSaved(id);
    expect(s.db.saved.map((m) => m.name)).toEqual(['B']);
    s.restoreSaved(gone);
    expect(s.db.saved.map((m) => m.name)).toEqual(['B', 'Soup day']);
  });
});

describe('backup', () => {
  const D = '2026-12-20';
  const soup = { name: 'soup', meal: 'lunch', time: '12:00', base: { kcal: 100, p: 1, c: 1, f: 1 }, baseQty: 1, qty: 1, unit: 'portion' };

  it('is read without changing anything, then replaces everything and can be undone', () => {
    s.addItem(D, soup);
    const text = s.exportBackup();
    s.addItem(D, { ...soup, name: 'later' });
    const b = s.readBackup(text);
    expect(b).toMatchObject({ skipped: 0, exportedAt: new Date('2026-12-20T12:00:00') });
    expect(s.contents(b.state)).toEqual({ days: 1, weights: 0, saved: 0 });
    expect(s.dayItems(D)).toHaveLength(2);
    const undo = s.applyBackup(b.state);
    expect(s.dayItems(D)).toHaveLength(1);
    undo();
    expect(s.dayItems(D).map((i) => i.name)).toEqual(['soup', 'later']);
  });

  it('refuses files with nothing usable in them, and says why', () => {
    const file = (x) => JSON.stringify({ app: 'fuel-tracker', v: 1, ...x });
    expect(s.readBackup('hello').error).toBe('invalid');
    expect(s.readBackup('{"v":1}').error).toBe('invalid');
    expect(s.readBackup(file({ v: 2 })).error).toBe('newer');
    expect(s.readBackup(file({})).error).toBe('empty');
    expect(s.readBackup(file({ days: { [D]: [null] } })).error).toBe('damaged');
    expect(s.readBackup(file({ setupDone: true })).error).toBeUndefined();
  });

  it('counts broken entries and leaves them out', () => {
    const b = s.readBackup(JSON.stringify({ app: 'fuel-tracker', v: 1, profile: { w: '89,5' }, days: { [D]: [null, { id: 'a', ...soup }] } }));
    expect(b.skipped).toBe(2);
    expect(b.exportedAt).toBe(null);
    expect(b.state.days[D]).toHaveLength(1);
  });
});

it('a product removed from the food memory can be restored, and is learned again when logged later', async () => {
  const { buildMemory } = await import('./memory.js');
  const memory = () => buildMemory(s.db.days, s.db.memoryHidden).usual;
  const skyr = { name: 'Skyr', source: 'catalogue', product: { code: '1', name: 'Skyr', per100: { kcal: 60, p: 11, c: 4, f: 0 } }, base: { kcal: 60, p: 11, c: 4, f: 0 }, baseQty: 100, qty: 200, unit: 'g' };
  s.addItem('2026-12-20', skyr);
  const undo = s.forgetMemory('products', memory()[0]);
  expect(memory()).toHaveLength(0);
  undo();
  expect(memory()).toHaveLength(1);
  s.forgetMemory('products', memory()[0]);
  vi.advanceTimersByTime(1000);
  s.addItem('2026-12-20', skyr);
  expect(memory()).toMatchObject([{ code: '1', count: 1 }]);
});

describe('job type in stored data', () => {
  it('a profile saved before the choice existed keeps its numbers', () => {
    expect(s.normalise({ v: 1, profile: { w: 80 } }).profile.job).toBe('heavy');
    expect(s.normalise({ v: 1, profile: { w: 80, job: 'feet' } }).profile.job).toBe('feet');
    expect(s.normalise({ v: 1, profile: { w: 80, job: 'nonsense' } }).profile.job).toBe('heavy');
  });

  it('new users start with a desk job, and a change is logged', () => {
    expect(s.db.profile.job).toBe('desk');
    s.finishSetup();
    s.setProfileField('job', 'feet');
    expect(s.db.changes.at(-1)).toMatchObject({ kind: 'field', field: 'job', from: 'desk', to: 'feet' });
  });
});
