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
  sheet: null, // { kind: 'week' | 'add' | 'edit' | 'weigh' | 'target' | 'memoryInfo' | 'policy', ...options }
  covered: false, // true from the moment a sheet opens until its closing animation has ended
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
  // A sheet writes to "today", so make sure of the date at the start of every tap or key press in one.
  for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, () => ui.sheet && refreshToday(), true);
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
  toastTimer = setTimeout(hideToast, ms);
}

function hideToast() {
  // Don't take the Undo button away from someone who has moved to it with the keyboard.
  if (globalThis.document?.activeElement?.matches('.toast-undo:focus-visible')) toastTimer = setTimeout(hideToast, 1000);
  else ui.toast = null;
}

export function undoToast() {
  const undo = ui.toast?.undo;
  clearTimeout(toastTimer);
  ui.toast = null;
  undo?.();
  // The button that had focus is going away.
  if (typeof document !== 'undefined') setTimeout(() => (document.querySelector('.panel') ?? document).contains(document.activeElement) || focusScreen(), 0);
}

/** The name of the plan behind a result of targets(): a target the person set goes by how hard it is. */
export function planName(tg) {
  return tg.intensity ? t('intensity.' + tg.intensity.key) : t('stats.modeName.' + tg.mode);
}

/** A stored unit code ('g', 'ml') in the app's language. */
export function unitLabel(unit) {
  return unit === 'ml' ? t('common.ml') : unit === 'g' ? t('common.g') : unit;
}

/* ---------- sheets ---------- */

// An open sheet owns one browser history entry, so Back closes it instead of leaving the app.
const hasHistory = typeof window !== 'undefined' && typeof history !== 'undefined';
const onSheetEntry = () => !!history.state?.fuelSheet;
let goingBack = false; // we asked the browser to drop our entry and it hasn't answered yet

function addEntry() {
  if (hasHistory && !goingBack && !onSheetEntry()) history.pushState({ fuelSheet: true }, '');
}

function dropEntry() {
  if (!hasHistory || goingBack || !onSheetEntry()) return;
  goingBack = true;
  history.back();
}

if (hasHistory) {
  history.scrollRestoration = 'manual'; // closing a sheet must not move the page
  window.addEventListener('popstate', () => {
    if (goingBack) {
      goingBack = false;
      if (ui.sheet) addEntry(); // another sheet opened while the old entry was being dropped
    } else if (onSheetEntry()) {
      if (!ui.sheet) dropEntry(); // Forward, onto the entry of a sheet that is long closed
    } else {
      ui.sheet = null;
    }
  });
  dropEntry(); // reloaded while a sheet was open: the entry is still there, the sheet is not
}

let opener = null;
export function openSheet(kind, opts = {}) {
  refreshToday();
  // Remember what to hand focus back to, before the page behind becomes inert (which would blur it).
  // Safari doesn't focus a tapped button, so fall back to the button of the current tap.
  // When one sheet replaces another, the first one's opener still counts.
  if (!ui.sheet && typeof document !== 'undefined') {
    const at = document.activeElement;
    opener = at && at !== document.body ? at : (window.event?.target?.closest?.('button') ?? null);
  }
  ui.sheet = { kind, ...opts };
  ui.covered = true;
  addEntry();
}

export function closeSheet() {
  if (!ui.sheet) return;
  ui.sheet = null;
  dropEntry();
}

/** The sheet has left the screen: free the page behind it and hand focus back. */
export function sheetGone() {
  if (ui.sheet) return; // replaced by another sheet, not closed
  ui.covered = false;
  // Wait for the page to leave the inert state.
  setTimeout(() => {
    if (ui.sheet || (document.activeElement && document.activeElement !== document.body)) return;
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    if (!opener || document.activeElement !== opener) focusScreen();
  }, 0);
}

/** Put focus on the visible screen's heading, for when the control that had it is gone. */
function focusScreen() {
  const screen = document.querySelector('.screen:not([hidden])');
  const h = screen?.querySelector('h1') ?? screen?.querySelector('button');
  if (h && h.tabIndex < 0) h.tabIndex = -1; // makes a heading focusable
  h?.focus({ preventScroll: true });
}
