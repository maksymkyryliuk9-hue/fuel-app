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
    const n = s.normalise({ v: 1, changes: [{ kind: 'start', date: '2026-10-01' }, { kind: 'adjust', date: '2026-12-10' }, { kind: 'mode', date: '2026-12-15' }] });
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
