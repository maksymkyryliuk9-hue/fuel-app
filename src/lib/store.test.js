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

  it('a target of your own is logged, survives a reload and stays stored under a preset', () => {
    s.finishSetup();
    s.setCustom({ delta: -400, protein: 190 });
    s.setCustom({ delta: -400, protein: 190 });
    expect(s.db.changes.filter((c) => c.mode === 'custom')).toHaveLength(1);
    expect(s.targetsOn('2026-12-20')).toMatchObject({ mode: 'custom', protein: 190 });
    const read = s.readBackup(s.exportBackup());
    expect(read.skipped).toBe(0);
    expect(read.state.profile).toMatchObject({ mode: 'custom', custom: { delta: -400, protein: 190 } });
    s.setMode('cut');
    expect(s.db.profile.custom).toEqual({ delta: -400, protein: 190 });
  });

  it('older data without a target log gets one', () => {
    const n = s.normalise({ v: 1, changes: [{}, {}] });
    expect(n.targetLog).toHaveLength(1);
    expect(n.setupDone).toBe(true);
  });
});

it('an unfinished setup is kept with the data, and older data loads without one', () => {
  const setup = { draft: { page: 1, w: '70' }, hidden: true };
  expect(s.normalise({ v: 1, setup }).setup).toEqual(setup);
  expect(s.normalise({ v: 1 }).setup).toBe(null);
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
    expect(s.normalise({ v: 1, setupDone: true, profile: { w: 80 } }).profile.job).toBe('heavy');
    expect(s.normalise({ v: 1, profile: { w: 80, job: 'feet' } }).profile.job).toBe('feet');
    expect(s.normalise({ v: 1, setupDone: true, profile: { w: 80, job: 'nonsense' } }).profile.job).toBe('heavy');
    expect(s.normalise({ v: 1, profile: {} }).profile.job).toBe('desk'); // opened once, never used
  });

  it('new users start with a desk job, and a change is logged', () => {
    expect(s.db.profile.job).toBe('desk');
    s.finishSetup();
    s.setProfileField('job', 'feet');
    expect(s.db.changes.at(-1)).toMatchObject({ kind: 'field', field: 'job', from: 'desk', to: 'feet' });
  });
});

describe('check-in adjustments', () => {
  const flat = () => {
    for (let d = 7; d <= 20; d++) s.logWeight(`2026-12-${String(d).padStart(2, '0')}`, 89);
  };
  const look = async (today) => (await import('./calc.js')).checkIn(s.db.weights, s.db.profile, today, s.db.adjustedOn);

  for (const setup of [true, false]) {
    it(`is offered once, not again right after applying (setup ${setup ? 'finished' : 'not finished'})`, async () => {
      if (setup) s.finishSetup();
      flat();
      const first = await look('2026-12-20');
      expect(first.suggest).toBe(-150);
      s.applyAdjust(first.suggest);
      expect((await look('2026-12-20')).ready).toBe(false);
      expect((await look('2026-12-31')).ready).toBe(false);
    });
  }

  it('applied again and again on a flat weight, one step every two weeks at the same planned pace', async () => {
    s.finishSetup();
    flat();
    const seen = [];
    for (let i = 0; i < 28; i++) {
      const today = new Date(2026, 11, 20 + i, 12);
      vi.setSystemTime(today);
      const date = today.toLocaleDateString('sv');
      s.logWeight(date, 89);
      const r = await look(date);
      if (r.ready && r.suggest) {
        seen.push([i, r.suggest, Number(r.expected.toFixed(2))]);
        s.applyAdjust(r.suggest);
      }
    }
    expect(seen).toEqual([[0, -150, -0.23], [14, -150, -0.23]]);
    expect(s.db.profile.adjust).toBe(-300);
  });

  it('undo restores the earlier adjustment, target and list of changes', () => {
    s.finishSetup();
    s.applyAdjust(-150);
    vi.setSystemTime(new Date('2027-01-05T12:00:00'));
    const kcal = s.targetsOn('2027-01-05').kcal;
    const changes = s.db.changes.length;
    s.undoAdjust(s.applyAdjust(-200));
    expect(s.db.profile.adjust).toBe(-150);
    expect(s.db.adjustedOn).toBe('2026-12-20');
    expect(s.db.changes).toHaveLength(changes);
    expect(s.targetsOn('2027-01-05').kcal).toBe(kcal);
    expect(s.db.targetLog.at(-1).kcal).toBe(kcal);
  });

  it('older data takes the last adjustment day from its list of changes', () => {
    const n = s.normalise({ v: 1, changes: [{ kind: 'start', date: '2026-10-01', kcal: 3000 }, { kind: 'adjust', date: '2026-12-10', delta: -150, kcal: 2850 }, { kind: 'mode', date: '2026-12-15', mode: 'cut', kcal: 2600 }] });
    expect(n.adjustedOn).toBe('2026-12-10');
    expect(s.normalise({ v: 1 }).adjustedOn).toBe('');
  });
});

describe('weigh-ins', () => {
  beforeEach(() => s.finishSetup());

  it('the newest one sets the profile and the day\'s targets, without a plan change', () => {
    const before = s.targetsOn('2026-12-20').kcal;
    s.logWeight('2026-12-20', 80, 18);
    expect([s.db.profile.w, s.db.profile.bf]).toEqual([80, 18]);
    expect(s.db.changes).toHaveLength(1);
    expect(s.db.targetLog.at(-1)).toMatchObject({ date: '2026-12-20', kcal: s.targetsOn('2026-12-20').kcal });
    expect(s.targetsOn('2026-12-20').kcal).toBeLessThan(before);
    expect(s.targetsOn('2026-12-19').kcal).toBe(before);
  });

  it('an older day never touches the profile', () => {
    s.logWeight('2026-12-20', 80, 18);
    s.logWeight('2026-12-10', 91, 30);
    s.logWeight('2026-12-10', 92, null);
    s.removeWeight('2026-12-10');
    expect([s.db.profile.w, s.db.profile.bf]).toEqual([80, 18]);
    expect(s.db.weights.map((w) => w.date)).toEqual(['2026-12-20']);
  });

  it('deleting the newest falls back to the one before, and undo brings it back', () => {
    s.logWeight('2026-12-18', 81, 19);
    s.logWeight('2026-12-20', 68, 30);
    const gone = s.removeWeight('2026-12-20');
    expect([s.db.profile.w, s.db.profile.bf]).toEqual([81, 19]);
    s.restoreWeight(gone);
    expect([s.db.profile.w, s.db.profile.bf]).toEqual([68, 30]);
    expect(s.db.weights.map((w) => w.kg)).toEqual([81, 68]);
  });

  it('clearing body fat removes it from the entry; not mentioning it keeps it', () => {
    s.logWeight('2026-12-18', 81, 19);
    s.logWeight('2026-12-20', 80, 30);
    s.logWeight('2026-12-20', 80.5);
    expect(s.db.weights.at(-1).bf).toBe(30);
    s.logWeight('2026-12-20', 80.5, null);
    expect('bf' in s.db.weights.at(-1)).toBe(false);
    expect(s.db.profile.bf).toBe(19);
  });

  it('moving an entry to another day leaves none behind', () => {
    s.logWeight('2026-12-15', 81);
    s.logWeight('2026-12-20', 80, 18);
    s.logWeight('2026-12-12', 80, 18, '2026-12-20');
    expect(s.db.weights.map((w) => w.date)).toEqual(['2026-12-12', '2026-12-15']);
    expect(s.db.profile.w).toBe(81);
  });

  it('weight and body fat edited on Stats become today\'s weigh-in', () => {
    s.setProfileField('bf', 20);
    s.setProfileField('w', 84);
    expect(s.db.weights.map((w) => ({ ...w }))).toEqual([{ date: '2026-12-20', kg: 84, bf: 20 }]);
    expect([s.db.profile.w, s.db.profile.bf]).toEqual([84, 20]);
    expect(s.db.changes).toHaveLength(1);
  });
});
