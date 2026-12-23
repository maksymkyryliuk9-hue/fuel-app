// Energy, targets and body-composition maths.
// Formulas and constants follow the nutrition system reference (TDEE & macro system).

export const NEAT = 225; // non-step baseline movement, kcal/day
export const STEP_RATE_AT_89KG = 52; // kcal per 1,000 steps at 89 kg (scales with body weight)
export const LABOUR = 350; // heavy porter work on a work day, kcal
export const LIFT = 220; // one high-intensity lifting session, kcal
export const TEF = 0.9; // total = pre-TEF / 0.9 (10% thermic effect of food)
export const KCAL_PER_KG = 7700;

export const MODES = {
  maint: { deficit: 0, protein: 175, fatShare: 0.249 },
  recomp: { deficit: 250, protein: 180, fatShare: 0.24 },
  cut: { deficit: 500, protein: 180, fatShare: 0.243 }
};

export const DEFAULT_PROFILE = {
  sex: 'male',
  h: 181,
  w: 89,
  bf: 22,
  age: 18,
  workDays: 5,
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

/** One day's burn, broken into parts. `work` adds porter labour, `gym` adds a lifting session. */
export function dayBurn(p, { steps, work, gym }) {
  const parts = {
    bmr: bmr(p).avg,
    neat: NEAT,
    steps: (steps / 1000) * stepRate(p),
    labour: work ? LABOUR : 0,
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

/** Calorie and macro targets for the chosen mode. */
export function targets(p) {
  const m = MODES[p.mode] || MODES.recomp;
  const kcal = maintenance(p) - m.deficit + (p.adjust || 0);
  const protein = m.protein;
  const fat = Math.round((kcal * m.fatShare) / 9);
  const carbs = Math.round((kcal - protein * 4 - fat * 9) / 4);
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
    weeklyChangeKg: -((m.deficit - (p.adjust || 0)) * 7) / KCAL_PER_KG
  };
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

export const FFMI_BANDS = [
  { max: 18, key: 'below' },
  { max: 20, key: 'average' },
  { max: 22, key: 'above' },
  { max: 23, key: 'excellent' },
  { max: 25, key: 'superior' },
  { max: Infinity, key: 'exceptional' }
];

export function ffmiBand(value) {
  return FFMI_BANDS.find((b) => value < b.max).key;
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
  const deficit = (MODES[p.mode] || MODES.recomp).deficit;
  const expected = deficit ? (-deficit * 7) / KCAL_PER_KG : 0;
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
