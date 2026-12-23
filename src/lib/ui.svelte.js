// Session-only UI state (not persisted) plus reactive translation and formatting.
import { db } from './store.svelte.js';
import { translate, makeFormat } from './i18n.js';
import { iso } from './dates.js';

const mq = typeof matchMedia !== 'undefined' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
let osReduce = $state(mq?.matches ?? false);
mq?.addEventListener?.('change', (e) => (osReduce = e.matches));

export const ui = $state({
  tab: 'fuel',
  statsPage: 'burn',
  date: iso(),
  today: iso(),
  sheet: null, // { kind: 'week' | 'add' | 'edit' | 'weigh' | 'memoryInfo' | 'policy', ...options }
  toast: null // { id, msg, undo? }
});

/** Keep "today" correct if the app stays open past midnight. A past day the user chose stays chosen. */
export function refreshToday() {
  const now = iso();
  if (now === ui.today) return;
  if (ui.date === ui.today) ui.date = now;
  ui.today = now;
}
if (typeof window !== 'undefined') {
  setInterval(refreshToday, 60000);
  // Timers stop while a phone has the app suspended, so check again the moment it comes back.
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && refreshToday());
  window.addEventListener('pageshow', refreshToday);
  window.addEventListener('focus', refreshToday);
}

export const i18n = {
  get lang() {
    return db.settings.lang;
  }
};

let fmtCache = { lang: null, f: null };
export function fmt() {
  const lang = db.settings.lang;
  if (fmtCache.lang !== lang) fmtCache = { lang, f: makeFormat(lang) };
  return fmtCache.f;
}

export function t(key, vars) {
  return translate(db.settings.lang, key, vars);
}

/** Translate, splitting around one placeholder so it can be highlighted: [before, value, after]. */
export function tSplit(key, hlVar, vars) {
  const marker = '\u0000';
  const s = translate(db.settings.lang, key, { ...vars, [hlVar]: marker });
  const i = s.indexOf(marker);
  return i < 0 ? [s, '', ''] : [s.slice(0, i), vars[hlVar], s.slice(i + 1)];
}

export function reducedMotion() {
  const m = db.settings.motion;
  return m === 'reduced' || (m === 'auto' && osReduce);
}

export function osReducedMotion() {
  return osReduce;
}

let toastTimer;
let toastId = 0;
/** Show a short message. With `undo` (a function), the message has an Undo button and stays longer. */
export function toast(msg, { undo, ms = undo ? 7000 : 2600 } = {}) {
  ui.toast = { id: ++toastId, msg, undo };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (ui.toast = null), ms);
}

export function undoToast() {
  const undo = ui.toast?.undo;
  clearTimeout(toastTimer);
  ui.toast = null;
  undo?.();
}

/** A stored unit code ('g', 'ml') in the app's language. */
export function unitLabel(unit) {
  return unit === 'ml' ? t('common.ml') : unit === 'g' ? t('common.g') : unit;
}

let opener = null;
export function openSheet(kind, opts = {}) {
  // Capture focus before the page behind the sheet becomes inert (which would blur it).
  opener = typeof document !== 'undefined' ? document.activeElement : null;
  ui.sheet = { kind, ...opts };
}

export function sheetOpener() {
  return opener;
}

export function closeSheet() {
  ui.sheet = null;
}
