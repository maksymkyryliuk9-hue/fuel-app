// Moves an app that a phone has kept suspended to a new version. The service worker says which build
// it belongs to; if that is newer than this page, the page reloads at a moment when nothing can be lost.
import { ui } from './ui.svelte.js';
import { db, localAdapter } from './store.svelte.js';
import { scan } from './scan.svelte.js';

const BUILD = typeof __BUILD__ !== 'undefined' ? __BUILD__ : '';
const KEY = 'fuel.update'; // this tab only: the build it reloaded for, and where the user was
let newest = '';
let touched = false; // used since it was opened or came back

const isNewer = (a, b) => parseInt(a, 36) > parseInt(b, 36);

function stash(value) {
  try {
    if (value) sessionStorage.setItem(KEY, JSON.stringify(value));
    return JSON.parse(sessionStorage.getItem(KEY) || 'null');
  } catch {
    return null;
  }
}

/** Nothing open, nothing being typed, no photo estimate waiting to be logged, and everything logged is already in storage. */
export function safeToReload() {
  if (ui.covered || ui.toast || document.activeElement?.matches?.('input, textarea, select')) return false;
  if (scan.status !== 'idle') return false;
  return JSON.stringify(localAdapter.load()) === JSON.stringify(db);
}

function reloadIfNewer() {
  if (!newest || !isNewer(newest, BUILD) || touched || !safeToReload()) return;
  if (stash()?.build === newest) return; // already tried: never reload in a loop
  const { tab, statsPage, date, today } = ui;
  if (stash({ build: newest, place: { tab, statsPage, ...(date === today ? {} : { date }) } })?.build === newest) location.reload();
}

/** After such a reload, go back to the screen and day the user was on. */
export function restorePlace() {
  const s = stash();
  if (!s?.place) return;
  Object.assign(ui, s.place);
  stash({ build: s.build });
}

export function watchForUpdates() {
  const sw = navigator.serviceWorker;
  sw.addEventListener('message', (e) => {
    if (typeof e.data?.build !== 'string') return;
    newest = e.data.build;
    reloadIfNewer();
  });
  for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, () => (touched = true), true);
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible') return;
    touched = false;
    reloadIfNewer();
    sw.controller?.postMessage('build?');
    const reg = await sw.getRegistration();
    reg?.update().catch(() => {}); // a new worker announces itself once it has everything stored
  });
}
