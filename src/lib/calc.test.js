import { describe, it, expect } from 'vitest';
import { DEFAULT_PROFILE, bmr, dayTypes, weeklyAverage, maintenance, targets, ffmi, leanMass, checkIn } from './calc.js';

const p = { ...DEFAULT_PROFILE };

describe('reference baseline (89 kg, 181 cm, 22% BF, 18 y)', () => {
  it('lean mass and BMR', () => {
    expect(leanMass(p)).toBeCloseTo(69.42, 2);
    const b = bmr(p);
    expect(Math.round(b.mifflin)).toBe(1936);
    expect(Math.round(b.katch)).toBe(1869); // reference rounds 1,869.5 to 1,870
    expect(Math.round(b.avg)).toBe(1903);
  });

  it('day types match the reference table', () => {
    const d = dayTypes(p);
    expect(Math.round(d.work.total)).toBe(3447);
    expect(Math.round(d.workGym.total)).toBe(3691);
    expect(Math.round(d.off.total)).toBe(2653);
    expect(Math.round(d.offGym.total)).toBe(2898);
  });

  it('weekly average and maintenance', () => {
    expect(Math.round(weeklyAverage(p))).toBe(3325);
    expect(maintenance(p)).toBe(3320);
  });

  it('targets for each mode match the macro table', () => {
    const m = targets({ ...p, mode: 'maint' });
    expect([m.kcal, m.protein, m.carbs, m.fat]).toEqual([3320, 175, 448, 92]);
    const r = targets({ ...p, mode: 'recomp' });
    expect([r.kcal, r.protein, r.carbs, r.fat]).toEqual([3070, 180, 403, 82]);
    const c = targets({ ...p, mode: 'cut' });
    expect([c.kcal, c.protein, c.carbs, c.fat]).toEqual([2820, 180, 354, 76]);
    expect(r.pct.protein * 100).toBeCloseTo(23.5, 1);
    expect(c.pct.carbs * 100).toBeCloseTo(50.2, 1);
  });

  it('FFMI', () => {
    expect(ffmi(p).value).toBeCloseTo(21.19, 2);
  });
});

describe('calibration check-in', () => {
  const day = (n) => {
    const d = new Date('2026-11-27T12:00:00');
    d.setDate(d.getDate() - n);
    return d.toISOString().slice(0, 10);
  };
  it('waits for enough weigh-ins', () => {
    expect(checkIn([{ date: day(1), kg: 89 }], p, '2026-11-27').ready).toBe(false);
  });
  it('suggests eating less when weight is flat on a recomp', () => {
    const w = [13, 11, 9, 6, 4, 2].map((n) => ({ date: day(n), kg: 89 }));
    const r = checkIn(w, p, '2026-11-27');
    expect(r.ready).toBe(true);
    expect(r.suggest).toBe(-150);
  });
  it('holds when on pace', () => {
    const w = [13, 11, 9].map((n) => ({ date: day(n), kg: 89.23 })).concat([6, 4, 2].map((n) => ({ date: day(n), kg: 89 })));
    expect(checkIn(w, p, '2026-11-27').suggest).toBe(0);
  });
  it('after an adjustment, waits 14 days and then judges only newer weigh-ins', () => {
    const daily = Array.from({ length: 28 }, (_, i) => ({ date: day(27 - i), kg: 89 }));
    expect(checkIn(daily, p, day(0), day(0))).toMatchObject({ ready: false, pausedDays: 14 });
    expect(checkIn(daily, p, day(0), day(13))).toMatchObject({ ready: false, pausedDays: 1 });
    // Heavy readings up to the day of the change must not leak into the comparison.
    const heavyBefore = daily.map((w) => (w.date <= day(14) ? { ...w, kg: 95 } : w));
    expect(checkIn(heavyBefore, p, day(0), day(14))).toMatchObject({ ready: true, actual: 0, suggest: -150 });
  });
  it('the planned pace is the mode\'s own, whatever has been adjusted', () => {
    const w = [13, 11, 9, 6, 4, 2].map((n) => ({ date: day(n), kg: 89 }));
    const plain = checkIn(w, p, day(0));
    for (const adjust of [-150, -350, 200]) {
      const r = checkIn(w, { ...p, adjust }, day(0));
      expect(r.expected).toBe(plain.expected);
      expect(r.suggest).toBe(-150);
    }
    expect(plain.expected).toBeCloseTo(-0.227, 3);
  });
});
