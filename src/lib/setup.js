// First-run setup: what the sheet collects, how it is checked, and the profile it leads to.
// Typed values stay text until they are used, so a half-finished setup comes back exactly as it was left.
import { DEFAULT_PROFILE, MODES, JOBS as JOB_KCAL } from './calc.js';
import { FIELDS } from './fields.js';

export const JOBS = Object.keys(JOB_KCAL);
export const TYPICAL_STEPS = { desk: 6000, feet: 10000, heavy: 12000 };
const TYPICAL_FAT = { male: 22, female: 30 };
const TEXT = ['age', 'h', 'w', 'bf', 'workDays', 'workSteps', 'offSteps', 'lifts'];
export const PAGES = [
  ['sex', 'age', 'h', 'w', 'bf'],
  ['job', 'workDays', 'workSteps', 'offSteps', 'lifts'],
  ['mode']
];

export const typicalFat = (sex) => TYPICAL_FAT[sex] ?? TYPICAL_FAT.male;

/** Setup only offers the presets, so a target the person already set by hand starts at the closest one. */
function startMode({ mode, custom }) {
  if (mode === 'custom') {
    const off = (m) => Math.abs(MODES[m].deficit + (custom?.delta ?? 0));
    return Object.keys(MODES).reduce((a, b) => (off(b) < off(a) ? b : a));
  }
  return mode !== DEFAULT_PROFILE.mode ? mode : 'maint';
}

/** Start from anything the person already changed in Stats. Body numbers that are still the example stay blank. */
export function newDraft(profile) {
  const own = (k, start) => (profile[k] !== DEFAULT_PROFILE[k] ? String(profile[k]) : start);
  const job = JOBS.includes(profile.job) ? profile.job : 'desk';
  return {
    page: 0,
    sex: profile.sex !== DEFAULT_PROFILE.sex ? profile.sex : '',
    age: own('age', ''),
    h: own('h', ''),
    w: own('w', ''),
    bf: own('bf', ''),
    job,
    workDays: own('workDays', '5'),
    workSteps: own('workSteps', String(TYPICAL_STEPS[job])),
    offSteps: own('offSteps', '5000'),
    lifts: own('lifts', '0'),
    mode: startMode(profile)
  };
}

/** A saved draft, with anything missing or damaged filled in from a new one. */
export function readDraft(saved, profile) {
  const d = newDraft(profile);
  if (!saved || typeof saved !== 'object') return d;
  for (const k of TEXT) if (typeof saved[k] === 'string') d[k] = saved[k];
  if (saved.sex === 'male' || saved.sex === 'female') d.sex = saved.sex;
  if (JOBS.includes(saved.job)) d.job = saved.job;
  if (Object.hasOwn(MODES, saved.mode)) d.mode = saved.mode;
  if ([0, 1, 2].includes(saved.page)) d.page = saved.page;
  return d;
}

/** The number typed for a field, or null when it is empty, not a number or out of range. */
export function readNumber(k, text) {
  const f = FIELDS[k];
  let s = String(text).replace(/\s/g, '');
  // In a whole number a dot or comma before three digits only groups thousands: 12,000.
  if (!f.dp) s = s.replace(/[.,](?=\d{3}(\D|$))/g, '');
  s = s.replace(',', '.');
  if (!/^\d+(\.\d*)?$/.test(s)) return null;
  const v = Number(Number(s).toFixed(f.dp));
  return v >= f.min && v <= f.max ? v : null;
}

/** Fields on a page that still need an answer. Body fat may be left empty. */
export function missing(draft, page) {
  return PAGES[page].filter((k) => {
    if (k === 'sex') return !draft.sex;
    if (k === 'job' || k === 'mode') return false;
    if (k === 'bf' && !draft.bf.trim()) return false;
    return readNumber(k, draft[k]) === null;
  });
}

/** Under 18 only goals without a deficit are offered. */
export const goalAllowed = (mode, age) => !(age < 18 && MODES[mode].deficit > 0);

/** The profile fields a finished draft stands for. */
export function draftProfile(draft) {
  const out = { sex: draft.sex, job: draft.job };
  for (const k of TEXT) out[k] = readNumber(k, draft[k]);
  out.bf ??= typicalFat(draft.sex);
  out.mode = goalAllowed(draft.mode, out.age) ? draft.mode : 'maint';
  return out;
}
