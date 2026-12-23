// Energy, targets and body-composition maths.
// Formulas and constants follow the nutrition system reference (TDEE & macro system).

export const NEAT = 225; // non-step baseline movement, kcal/day
export const STEP_RATE_AT_89KG = 52; // kcal per 1,000 steps at 89 kg (scales with body weight)
export const JOBS = { desk: 0, feet: 175, heavy: 350 }; // effort of the job itself on a work day (steps are counted separately), kcal
export const LIFT = 220; // one high-intensity lifting session, kcal
export const TEF = 0.9; // total = pre-TEF / 0.9 (10% thermic effect of food)
export const KCAL_PER_KG = 7700;

// Protein below is in grams for this lean mass (89 kg at 22% body fat) and scales with the person's own.
export const REF_LEAN = 69.42;
export const MAX_PROTEIN_SHARE = 0.4; // of target calories
export const MIN_KCAL = { female: 1200, male: 1500 }; // the lowest target the app sets by itself
export const ADULT = 18; // no calorie deficits below this age

export const MODES = {
  maint: { deficit: 0, protein: 175, fatShare: 0.249 },
  recomp: { deficit: 250, protein: 180, fatShare: 0.24 },
  cut: { deficit: 500, protein: 180, fatShare: 0.243 }
};
// A target the person sets: profile.custom = { delta, protein?, carbs?, fat? }. `delta` is kcal a day against
// maintenance (negative is a deficit). At most two macros are fixed, in grams; the app works out the others.
const CUSTOM = { protein: 180, fatShare: 0.24 };
export const MAX_CUSTOM_DELTA = 1500;
export const MACROS = ['protein', 'carbs', 'fat'];
export const isMode = (m) => m === 'custom' || Object.hasOwn(MODES, m);

/** How hard a deficit or surplus is, by its share of maintenance. `level` goes from 0 (none) to 3. */
export function intensity(delta, maint) {
  const share = Math.abs(delta) / maint;
  if (!delta) return { key: 'maint', level: 0, share };
  if (delta < 0) {
    if (share > 0.2) return { key: 'aggressiveCut', level: 3, share };
    return share > 0.1 ? { key: 'cut', level: 2, share } : { key: 'slowCut', level: 1, share };
  }
  if (share > 0.2) return { key: 'aggressiveBulk', level: 3, share };
  // 150 kcal is within day-to-day noise, however little someone burns.
  return share > 0.05 && delta > 150 ? { key: 'bulk', level: 2, share } : { key: 'maingain', level: 1, share };
}

export const DEFAULT_PROFILE = {
  sex: 'male',
  h: 181,
  w: 89,
  bf: 22,
  age: 18,
  workDays: 5,
  job: 'desk',
  lifts: 3,
  workSteps: 12000,
  offSteps: 5000,
  mode: 'recomp',
  adjust: 0 // calibration offset in kcal, from weigh-in check-ins
};

export function leanMass(p) {
  return p.w * (1 - p.bf / 100);
}

export function bmr(p) {
  const lbm = leanMass(p);
  const mifflin = 10 * p.w + 6.25 * p.h - 5 * p.age + (p.sex === 'female' ? -161 : 5);
  const katch = 370 + 21.6 * lbm;
  return { mifflin, katch, avg: (mifflin + katch) / 2 };
}

export function stepRate(p) {
  return (STEP_RATE_AT_89KG * p.w) / 89;
}

/** One day's burn, broken into parts. `work` adds the effort of the job, `gym` adds a lifting session. */
export function dayBurn(p, { steps, work, gym }) {
  const parts = {
    bmr: bmr(p).avg,
    neat: NEAT,
    steps: (steps / 1000) * stepRate(p),
    labour: work ? JOBS[p.job] || 0 : 0,
    lift: gym ? LIFT : 0
  };
  const pre = parts.bmr + parts.neat + parts.steps + parts.labour + parts.lift;
  const total = pre / TEF;
  parts.tef = total - pre;
  return { parts, total };
}

export function dayTypes(p) {
  return {
    work: dayBurn(p, { steps: p.workSteps, work: true, gym: false }),
    workGym: dayBurn(p, { steps: p.workSteps, work: true, gym: true }),
    off: dayBurn(p, { steps: p.offSteps, work: false, gym: false }),
    offGym: dayBurn(p, { steps: p.offSteps, work: false, gym: true })
  };
}

/** Weekly average daily burn: work days and off days, plus lifting sessions spread over the week. */
export function weeklyAverage(p) {
  const d = dayTypes(p);
  const workDays = clamp(p.workDays, 0, 7);
  const lifts = clamp(p.lifts, 0, 7);
  return (workDays * d.work.total + (7 - workDays) * d.off.total + lifts * (LIFT / TEF)) / 7;
}

export function maintenance(p) {
  return Math.round(weeklyAverage(p) / 10) * 10;
}

/**
 * Calorie and macro targets for the chosen mode.
 * `mode` is the mode really in force (under 18 that is always maintenance), `limit` says why the target is not
 * what the mode asks for ('age', 'min' or null), and `floored` means a further cut would not lower the target.
 * `intensity` is only there for a custom target.
 */
export function targets(p) {
  const maint = maintenance(p);
  const minor = p.age < ADULT;
  const own = p.mode === 'custom' && p.custom ? p.custom : null;
  const custom = own && !(minor && own.delta < 0) ? own : null;
  const mode = custom ? 'custom' : minor ? 'maint' : Object.hasOwn(MODES, p.mode) ? p.mode : 'recomp';
  const m = custom ? { ...CUSTOM, deficit: -custom.delta } : MODES[mode];
  const adjust = minor ? Math.max(0, p.adjust || 0) : p.adjust || 0;
  const wanted = maint - m.deficit + adjust;
  const floor = Math.min(maint, MIN_KCAL[p.sex] || MIN_KCAL.male);
  const kcal = Math.max(wanted, floor);

  let protein = Math.min(Math.round((m.protein * leanMass(p)) / REF_LEAN), Math.floor((kcal * MAX_PROTEIN_SHARE) / 4));
  // Whole grams only add up to the target exactly when fat leaves a multiple of 4 kcal for the other two.
  const rest = kcal % 4;
  let fat = Math.round(((kcal * m.fatShare) / 9 - rest) / 4) * 4 + rest;
  if (custom) ({ protein, fat } = fitMacros(kcal, custom, { protein, fat }));
  const carbs = custom?.carbs ?? Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4));
  // Against maintenance as the check-ins corrected it. The minimum can make a deficit smaller, never turn it into a surplus.
  const offset = kcal - maint - adjust;
  return {
    kcal,
    protein,
    carbs,
    fat,
    pct: {
      protein: (protein * 4) / kcal,
      carbs: (carbs * 4) / kcal,
      fat: (fat * 9) / kcal
    },
    mode,
    ...(custom && { intensity: intensity(custom.delta < 0 ? Math.min(0, offset) : offset, maint) }),
    limit: minor && !custom ? 'age' : wanted < floor ? 'min' : null,
    floored: minor || wanted <= floor,
    weeklyChangeKg: ((kcal - maint) * 7) / KCAL_PER_KG
  };
}

/** Protein and fat around the macros the person fixed. Whatever is left over goes to carbs, or to fat when carbs are fixed. */
function fitMacros(kcal, fixed, usual) {
  const left = (p, c, f) => Math.max(0, kcal - p * 4 - c * 4 - f * 9);
  const carbs = fixed.carbs ?? 0;
  let { protein, fat } = fixed;
  if (protein == null) {
    const room = Math.round(left(0, carbs, fat ?? 0) / 4);
    protein = fixed.carbs != null && fat != null ? room : Math.min(usual.protein, room);
  }
  if (fat == null) {
    const room = Math.round(left(protein, carbs, 0) / 9);
    fat = fixed.carbs != null ? room : Math.min(usual.fat, room);
  }
  return { protein, fat };
}

/** Which days of a Mon–Sun week are work days and lifting days. */
export function weekPlan(p) {
  const workDays = clamp(p.workDays, 0, 7);
  const lifts = clamp(p.lifts, 0, 7);
  const liftIdx = new Set();
  for (let i = 0; i < lifts; i++) liftIdx.add(Math.round((i * 7) / Math.max(lifts, 1)) % 7);
  const d = dayTypes(p);
  return Array.from({ length: 7 }, (_, i) => {
    const work = i < workDays;
    const gym = liftIdx.has(i);
    const total = (work ? d.work.total : d.off.total) + (gym ? LIFT / TEF : 0);
    return { work, gym, total };
  });
}

export function ffmi(p) {
  const hm = p.h / 100;
  const value = leanMass(p) / (hm * hm);
  return { value, normalised: value + 6.1 * (1.8 - hm) };
}

// Where each band ends. Women carry less lean mass for their height, so they have their own scale. Its edges are
// published values: 14.6 to 16.8 is the range of healthy women at a normal BMI (Kyle et al., Nutrition 2003), and
// 18.8, 20.9 and 23.9 are the average, one standard deviation above it and the 97.5th percentile of 372 female
// college athletes (Harty et al., J Sports Sci 2019).
const BAND_KEYS = ['below', 'average', 'above', 'excellent', 'superior', 'exceptional'];
const FFMI_EDGES = {
  male: [16, 18, 20, 22, 23, 25, 28],
  female: [13, 14.6, 16.8, 18.8, 20.9, 23.9, 26]
};

/** The drawn scale: its edges (first and last are only the ends of the picture) and the band between each pair. */
export function ffmiScale(sex) {
  const edges = FFMI_EDGES[sex] || FFMI_EDGES.male;
  const min = edges[0];
  const max = edges[edges.length - 1];
  const at = (v) => clamp((v - min) / (max - min), 0, 1);
  return { edges, at, bands: BAND_KEYS.map((key, i) => ({ key, from: at(edges[i]), to: at(edges[i + 1]) })) };
}

export function ffmiBand(value, sex) {
  const inner = (FFMI_EDGES[sex] || FFMI_EDGES.male).slice(1, -1);
  const i = inner.findIndex((max) => value < max);
  return BAND_KEYS[i < 0 ? BAND_KEYS.length - 1 : i];
}

export function macroKcal({ p, c, f }) {
  return p * 4 + c * 4 + f * 9;
}

/** Scale an item's base nutrition to its logged quantity. */
export function itemTotals(item) {
  const k = item.qty / item.baseQty;
  return {
    kcal: item.base.kcal * k,
    p: item.base.p * k,
    c: item.base.c * k,
    f: item.base.f * k
  };
}

export function sumItems(items) {
  return items.reduce(
    (a, it) => {
      const t = itemTotals(it);
      return { kcal: a.kcal + t.kcal, p: a.p + t.p, c: a.c + t.c, f: a.f + t.f };
    },
    { kcal: 0, p: 0, c: 0, f: 0 }
  );
}

export const CHECKIN_PAUSE_DAYS = 14;

/**
 * Calibration check-in (reference: weigh in 3–5×/week for 2–3 weeks, then adjust by ±150–200 kcal
 * from the weekly-average trend). Needs at least 3 weigh-ins in each of the last two 7-day windows.
 * `adjustedOn` is the day of the last adjustment. The next suggestion waits until both windows lie
 * after it, so it judges the new target and not the old one.
 */
export function checkIn(weights, p, todayISO, adjustedOn = '') {
  const today = new Date(todayISO + 'T12:00:00');
  const ago = (iso) => Math.round((today - new Date(iso + 'T12:00:00')) / 86400000);
  if (adjustedOn && ago(adjustedOn) < CHECKIN_PAUSE_DAYS) {
    return { ready: false, pausedDays: CHECKIN_PAUSE_DAYS - ago(adjustedOn) };
  }
  const last = weights.filter((w) => ago(w.date) >= 0 && ago(w.date) < 7);
  const prev = weights.filter((w) => ago(w.date) >= 7 && ago(w.date) < 14);
  const span = weights.length ? ago(weights[0].date) : 0;
  if (last.length < 3 || prev.length < 3 || span < 13) {
    return { ready: false, lastCount: last.length, prevCount: prev.length, daysTracked: span };
  }
  const avg = (a) => a.reduce((s, w) => s + w.kg, 0) / a.length;
  const actual = avg(last) - avg(prev); // kg per week
  // The mode's own pace. Adjustments correct the calorie estimate; they don't make the plan faster.
  const expected = targets({ ...p, adjust: 0 }).weeklyChangeKg;
  const gap = actual - expected; // positive: losing slower (or gaining faster) than planned
  let suggest = 0;
  if (gap > 0.15) suggest = -150;
  else if (gap < -0.15) suggest = 150;
  if (Math.abs(gap) > 0.35) suggest = suggest > 0 ? 200 : -200;
  // Never suggest a cut that would end at or below the lowest target the app allows.
  const atFloor = suggest < 0 && !!targets({ ...p, adjust: (p.adjust || 0) + suggest }).floored;
  if (atFloor) suggest = 0;
  return { ready: true, actual, expected, gap, suggest, atFloor };
}

export function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}
