import { describe, it, expect } from 'vitest';
import { DEFAULT_PROFILE, bmr, dayTypes, weeklyAverage, maintenance, targets, ffmi, ffmiBand, ffmiScale, leanMass, checkIn, macroKcal, intensity, MODES } from './calc.js';

const p = { ...DEFAULT_PROFILE, job: 'heavy' }; // the reference table describes someone with a heavy job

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

describe('job type', () => {
  it('adds effort on work days only, and nothing for a desk job', () => {
    expect(DEFAULT_PROFILE.job).toBe('desk');
    const work = (job) => dayTypes({ ...p, job }).work.parts.labour;
    expect([work('desk'), work('feet'), work('heavy')]).toEqual([0, 175, 350]);
    expect(dayTypes(p).off.parts.labour).toBe(0);
    expect(maintenance({ ...p, job: 'desk' })).toBeLessThan(maintenance({ ...p, job: 'feet' }));
  });
});

describe('targets for other bodies', () => {
  const small = { ...p, job: 'desk', sex: 'female', h: 160, w: 50, bf: 24, age: 30, workSteps: 5000, lifts: 0 };

  it('protein follows lean mass and stays within 40% of the calories', () => {
    expect(targets({ ...small, mode: 'recomp' }).protein).toBe(Math.round((180 * 38) / 69.42));
    const lean = targets({ ...p, job: 'desk', w: 200, bf: 5, age: 90, workDays: 0, lifts: 0, offSteps: 0, mode: 'cut' });
    expect(lean.protein * 4).toBeLessThanOrEqual(lean.kcal * 0.4);
  });

  it('macros add up to the target and carbs are never negative', () => {
    for (const sex of ['male', 'female'])
      for (const w of [40, 58, 89, 137.5, 300])
        for (const bf of [5, 22, 41.5, 65])
          for (const mode of Object.keys(MODES))
            for (const adjust of [0, -150, 200, -2000]) {
              const r = targets({ ...p, sex, w, bf, mode, adjust });
              expect(r.carbs).toBeGreaterThanOrEqual(0);
              expect(macroKcal({ p: r.protein, c: r.carbs, f: r.fat })).toBe(r.kcal);
            }
  });

  it('never goes below the minimum, also after a check-in change', () => {
    const cut = targets({ ...small, mode: 'cut', adjust: -400 });
    expect(cut.kcal).toBe(1200);
    expect(cut.limit).toBe('min');
    expect(cut.floored).toBe(true);
    expect(cut.weeklyChangeKg).toBeCloseTo(((1200 - maintenance(small)) * 7) / 7700, 6);
    expect(targets({ ...p, mode: 'cut', adjust: -5000 }).kcal).toBe(1500);
  });

  it('does not raise the target above maintenance to reach the minimum', () => {
    const tiny = { ...small, w: 40, h: 140, bf: 35, age: 88, workDays: 0, offSteps: 0, mode: 'cut' };
    expect(maintenance(tiny)).toBeLessThan(1200);
    const r = targets(tiny);
    expect(r.kcal).toBe(maintenance(tiny));
    expect(r.weeklyChangeKg).toBe(0);
  });

  it('a target exactly at the minimum cannot be cut further but is what the plan asked for', () => {
    const r = targets({ ...p, mode: 'maint', adjust: 1500 - maintenance(p) });
    expect([r.kcal, r.limit, r.floored]).toEqual([1500, null, true]);
    expect(targets(p).floored).toBe(false);
  });

  it('under 18 there is no deficit', () => {
    const r = targets({ ...p, age: 17, mode: 'cut', adjust: -150 });
    expect(r.kcal).toBe(maintenance({ ...p, age: 17 }));
    expect([r.mode, r.limit, r.floored, r.weeklyChangeKg]).toEqual(['maint', 'age', true, 0]);
    expect(targets({ ...p, age: 18, mode: 'cut' }).mode).toBe('cut');
  });
});

describe('a target the person sets', () => {
  const own = (custom, more) => targets({ ...p, mode: 'custom', custom, ...more });

  it('names the intensity by its share of maintenance', () => {
    const key = (delta, maint = 2500) => intensity(delta, maint).key;
    expect([key(-250), key(-251), key(-500), key(-501)]).toEqual(['slowCut', 'cut', 'cut', 'aggressiveCut']);
    expect([key(0), key(126), key(151), key(500), key(501)]).toEqual(['maint', 'maingain', 'bulk', 'bulk', 'aggressiveBulk']);
    for (const maint of [1200, 2000, 4500]) expect(key(100, maint)).toBe('maingain');
  });

  it('works out every macro that is not set', () => {
    const r = own({ delta: -600 });
    expect([r.mode, r.kcal, r.protein, r.intensity.key]).toEqual(['custom', 2720, 180, 'cut']);
    expect(macroKcal({ p: r.protein, c: r.carbs, f: r.fat })).toBe(r.kcal);
    expect(own({ delta: 100 }).weeklyChangeKg).toBeGreaterThan(0);
  });

  it('keeps the macros that are set and fits the others into the calories', () => {
    const sets = [{ protein: 220 }, { carbs: 300 }, { fat: 60 }, { protein: 200, fat: 70 }, { protein: 200, carbs: 250 }, { carbs: 250, fat: 70 }, { protein: 600 }, { carbs: 650 }, { fat: 290 }];
    for (const fixed of sets) {
      const r = own({ delta: -600, ...fixed });
      expect(r).toMatchObject(fixed);
      expect(Math.abs(macroKcal({ p: r.protein, c: r.carbs, f: r.fat }) - r.kcal)).toBeLessThanOrEqual(5);
      expect(Math.min(r.protein, r.carbs, r.fat)).toBeGreaterThanOrEqual(0);
    }
  });

  it('stops at the minimum and rates what is really left of the deficit', () => {
    const r = own({ delta: -1500 }, { job: 'desk', sex: 'female', h: 160, w: 50, bf: 24, age: 30, workSteps: 5000, lifts: 0 });
    expect([r.kcal, r.limit]).toEqual([1200, 'min']);
    expect(r.intensity.share).toBeLessThan(0.4);
  });

  it('rates the plan, not the check-in correction', () => {
    expect(own({ delta: 100 }, { adjust: -200 }).intensity.key).toBe('maingain');
  });

  it('under 18 a surplus is fine and a deficit is not', () => {
    expect(own({ delta: 100 }, { age: 17 })).toMatchObject({ mode: 'custom', limit: null });
    const cut = own({ delta: -300, protein: 300 }, { age: 17 });
    expect([cut.mode, cut.limit, cut.weeklyChangeKg]).toEqual(['maint', 'age', 0]);
  });
});

describe('FFMI bands', () => {
  it('women have their own, lower scale', () => {
    expect(ffmiBand(17.1, 'male')).toBe('below');
    expect(ffmiBand(14.5, 'female')).toBe('below');
    expect(ffmiBand(15.4, 'female')).toBe('average'); // the median of young women
    expect(ffmiBand(18.9, 'female')).toBe('excellent');
    expect(ffmiBand(18, 'male')).toBe('average');
    expect(ffmiBand(40, 'female')).toBe('exceptional');
  });

  it('bands are drawn to scale, end to end', () => {
    const s = ffmiScale('male');
    expect(s.at(22)).toBe(0.5);
    expect(s.at(99)).toBe(1);
    expect(s.bands[0].from).toBe(0);
    expect(s.bands.at(-1).to).toBe(1);
    s.bands.slice(1).forEach((b, i) => expect(b.from).toBe(s.bands[i].to));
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
