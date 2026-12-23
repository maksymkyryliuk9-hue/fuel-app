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
  toast: ''
});

// Keep "today" correct if the app stays open past midnight.
if (typeof setInterval !== 'undefined') {
  setInterval(() => {
    const now = iso();
    if (now !== ui.today) {
      if (ui.date === ui.today) ui.date = now;
      ui.today = now;
    }
  }, 60000);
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
export function toast(msg, ms = 2600) {
  ui.toast = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (ui.toast = ''), ms);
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
