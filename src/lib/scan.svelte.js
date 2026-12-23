// The photo scan. It lives outside the Photo view so that closing the sheet or going back never loses a scan
// in progress, a finished estimate or a half-typed correction. Kept in memory only, until logged or discarded.
import { db } from './store.svelte.js';
import { ui, t, fmt, toast } from './ui.svelte.js';
import { analyzePhoto } from './api.js';
import { photoToJpegBase64 } from './image.js';
import { guessSummary } from './memory.js';

const EMPTY = {
  status: 'idle', // 'idle' | 'busy' | 'done' | 'error'
  preview: '',
  base64: '',
  result: null,
  error: null, // { code, data } of the last failure
  failed: null, // { base64, preview } of a photo that is worth sending again
  clarifying: false,
  clarifyText: '',
  arrived: 0 // goes up with every new estimate, so the view can move focus to it
};
export const scan = $state({ ...EMPTY });

/** Below this confidence (in percent) an estimate is shown as a rough guess. */
export const ROUGH_BELOW = 50;

let latest = 0; // the newest request; answers to older ones are ignored
let earlier = null; // the photo and estimate that Retake would replace, kept until the new scan works

let viewOpen = false;
/** Called by the Photo view while it is on the page. Returns the clean-up. */
export function watchScan() {
  viewOpen = true;
  // "Ready in Photo" has done its job once Photo is open, and would cover the buttons.
  if (ui.toast && [t('add.readyAway'), t('add.failedAway')].includes(ui.toast.msg)) ui.toast = null;
  return () => (viewOpen = false);
}
// The view stays on the page for a moment while the sheet slides away, so check the sheet too.
const onScreen = () => viewOpen && ui.sheet?.kind === 'add';

/** Read a new photo. `hints`: the shop and food memory sent with it. */
export async function scanFile(file, hints) {
  const id = beginPhoto();
  let photo;
  try {
    photo = await photoToJpegBase64(file);
  } catch {
    return photoFailed(id, { code: 'cant_open' });
  }
  if (id === latest) await readPhoto(id, photo, hints);
}

/** Send the photo that failed once more. */
export async function retryScan(hints) {
  if (!scan.failed || scan.status === 'busy') return;
  const photo = $state.snapshot(scan.failed);
  await readPhoto(beginPhoto(), photo, hints);
}

function beginPhoto() {
  if (scan.result) {
    const { preview, base64, result, clarifying, clarifyText } = $state.snapshot(scan);
    earlier = { preview, base64, result, clarifying, clarifyText };
  } else if (scan.status !== 'busy') earlier = null;
  Object.assign(scan, { status: 'busy', result: null, error: null, failed: null, clarifying: false, clarifyText: '' });
  return ++latest;
}

async function readPhoto(id, photo, hints) {
  Object.assign(scan, photo);
  try {
    const result = await analyzePhoto(photo.base64, db.settings.lang, hints);
    if (id !== latest) return;
    earlier = null;
    arrive(result);
  } catch (err) {
    photoFailed(id, err, photo);
  }
}

function photoFailed(id, err, photo) {
  if (id !== latest) return;
  const failed = photo && worthRetry(err.code) ? photo : null;
  if (!restoreEarlier()) Object.assign(scan, { ...EMPTY, ...photo, status: 'error', arrived: scan.arrived });
  Object.assign(scan, { error: { code: err.code, data: err.data }, failed });
  if (!onScreen()) toast(t('add.failedAway'));
}

/** Re-read the same photo with the user's correction. */
export async function sendClarify(hints) {
  const note = scan.clarifyText.trim();
  if (!note || !scan.result || scan.status === 'busy') return;
  const previous = $state.snapshot(scan.result);
  const id = ++latest;
  Object.assign(scan, { status: 'busy', error: null, failed: null });
  try {
    const result = await analyzePhoto(scan.base64, db.settings.lang, { ...hints, clarify: note, previous: { items: previous.items } });
    if (id !== latest) return;
    // Remember what the AI first guessed, so the food memory can show the correction later.
    arrive({ ...result, clarified: previous.clarified ? `${previous.clarified}; ${note}` : note, guess: previous.guess || guessSummary(previous.items) });
    if (onScreen()) toast(t('add.clarified'));
  } catch (err) {
    if (id !== latest) return;
    // Keep the earlier estimate and the note, so nothing is lost; show why the update failed.
    Object.assign(scan, { status: 'done', error: { code: err.code, data: err.data } });
    if (!onScreen()) toast(t('add.failedAway'));
  }
}

function arrive(result) {
  Object.assign(scan, { status: 'done', result, error: null, failed: null, clarifying: false, clarifyText: '', arrived: scan.arrived + 1 });
  if (!onScreen()) toast(t('add.readyAway'));
}

/** Stop waiting for the running request and go back to what was there before it. */
export function cancelScan() {
  latest++;
  if (scan.result) scan.status = 'done';
  else if (!restoreEarlier()) discardScan();
}

function restoreEarlier() {
  if (!earlier) return false;
  Object.assign(scan, { ...earlier, status: 'done' });
  earlier = null;
  return true;
}

/** Forget the photo and estimate: they were logged, or the user no longer wants them. */
export function discardScan() {
  latest++;
  earlier = null;
  Object.assign(scan, { ...EMPTY, arrived: scan.arrived });
}

/* ---------------- What went wrong, in words ---------------- */

const ERRORS = {
  offline: 'add.scanOffline',
  network: 'add.scanOffline',
  timeout: 'add.timeout',
  busy: 'add.busy',
  model_error: 'add.busy',
  not_configured: 'add.scanUnavailable',
  bad_key: 'add.scanUnavailable',
  no_credit: 'add.scanUnavailable',
  camera_denied: 'add.cameraDenied',
  cant_open: 'add.cantOpen',
  bad_image: 'add.cantOpen',
  unreadable: 'add.cantEstimate',
  refused: 'add.cantEstimate',
  no_food: 'add.noFood'
};
const LIMITS = { device: 'add.limitDevice', network: 'add.limitNetwork', server: 'add.limitServer' };

// The same photo would only get the same answer, and could use up another of the day's scans.
const worthRetry = (code) => !['cant_open', 'bad_image', 'refused', 'no_food'].includes(code);

export function scanErrorText({ code, data } = {}) {
  if (code === 'limit') return t(LIMITS[data?.cap] || 'add.limitDevice', { n: data?.limit ?? '', when: resetWhen(data?.resetAt) });
  return t(ERRORS[code] || 'add.serverProblem');
}

/** When free scans come back, in local time: the server's day ends at midnight UTC, which can be later today. */
function resetWhen(at) {
  const d = new Date(at ?? NaN);
  if (Number.isNaN(d.getTime())) return t('add.limitLater');
  const time = d.toLocaleTimeString(db.settings.lang === 'ru' ? 'ru-RU' : 'en-IE', { hour: '2-digit', minute: '2-digit' });
  return t(d.toDateString() === new Date().toDateString() ? 'add.limitToday' : 'add.limitTomorrow', { time });
}

/** Confidence as shown, and whether it is low enough to call the estimate a rough guess. */
export function certainty(result) {
  const pct = Math.round(result.confidence * 100);
  return { pct, rough: pct < ROUGH_BELOW };
}

/** What a screen reader hears when an estimate arrives. */
export function readyText(result) {
  const { pct, rough } = certainty(result);
  const text = t('add.estimateReady', { title: result.title, kcal: fmt().int(result.total.kcal) });
  return rough ? `${text} ${t('add.roughEstimate', { pct })}.` : text;
}
