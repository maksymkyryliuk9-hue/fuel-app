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
