// @vitest-environment client
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// The store against a pretend browser: localStorage, and the event another tab's save causes.
const KEY = 'fuel.v1';
const D = '2026-12-20';
const food = (name) => ({ name, meal: 'lunch', time: '12:00', source: 'manual', base: { kcal: 100, p: 1, c: 1, f: 1 }, baseQty: 1, qty: 1, unit: 'portion' });
let store;
let full;
let win;
let doc;

function browser(initial = {}) {
  store = { ...initial };
  full = false;
  // A plain object with hidden methods, so Object.keys lists the stored keys as in a browser.
  const ls = store;
  const hide = (name, value) => Object.defineProperty(ls, name, { value, enumerable: false });
  hide('getItem', (k) => (Object.hasOwn(ls, k) ? ls[k] : null));
  hide('setItem', (k, v) => {
    if (full) throw new Error('QuotaExceededError');
    ls[k] = String(v);
  });
  hide('removeItem', (k) => delete ls[k]);
  vi.stubGlobal('localStorage', ls);
  win = new EventTarget();
  doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', doc);
}
const open = async () => {
  vi.resetModules();
  const s = await import('./store.svelte.js');
  await tick();
  return s;
};
const tick = (ms = 300) => vi.advanceTimersByTimeAsync(ms);
const stored = () => JSON.parse(store[KEY]);
const names = (days) => (days[D] || []).map((x) => x.name);
/** What this tab sees when another one has written `text` (null: removed). */
function otherTab(text) {
  if (text === null) delete store[KEY];
  else store[KEY] = text;
  win.dispatchEvent(Object.assign(new Event('storage'), { key: KEY }));
}
const keptKeys = () => Object.keys(store).filter((k) => k.startsWith('fuel.v1.unreadable.'));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(D + 'T12:00:00'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('saving', () => {
  it('says when saving fails, keeps trying, and stops saying it once saving works', async () => {
    browser();
    const s = await open();
    expect(s.health.failed).toBe(false);
    full = true;
    s.addItem(D, food('soup'));
    await tick();
    expect(s.health.failed).toBe(true);
    full = false;
    await tick(15000);
    expect(s.health.failed).toBe(false);
    expect(names(stored().days)).toEqual(['soup']);
  });

  it('saves at once when the page is hidden or closed', async () => {
    browser();
    const s = await open();
    s.addItem(D, food('a'));
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(names(stored().days)).toEqual(['a']);
    s.addItem(D, food('b'));
    win.dispatchEvent(new Event('pagehide'));
    expect(names(stored().days)).toEqual(['a', 'b']);
  });
});

describe('stored data that cannot be read', () => {
  it.each([['cut off', '{"v":1,"days":{'], ['from a newer version', '{"v":2,"days":{}}']])('keeps a copy when it is %s', async (_, raw) => {
    browser({ [KEY]: raw });
    const s = await open();
    expect(s.health.damaged).toEqual({ skipped: 0 });
    expect(keptKeys().map((k) => store[k])).toEqual([raw]);
    expect(s.keptText()).toBe(raw);
    expect(stored().v).toBe(1);
    s.eraseAll();
    expect(keptKeys()).toEqual([]);
  });

  it('does not save over it when there is no room for a copy, until the user has it as a file', async () => {
    browser({ [KEY]: '{oops' });
    full = true;
    const s = await open();
    full = false;
    await tick(15000);
    expect(store[KEY]).toBe('{oops');
    expect(s.health.failed).toBe(true);
    expect(s.keptText()).toBe('{oops');
    s.keptExported();
    expect(s.health.failed).toBe(false);
    expect(stored().v).toBe(1);
  });

  it('leaves out broken entries, says how many and keeps the original', async () => {
    const raw = JSON.stringify({ v: 1, days: { [D]: [null, { id: 'x', ...food('fine') }] } });
    browser({ [KEY]: raw });
    const s = await open();
    expect(names(s.db.days)).toEqual(['fine']);
    expect(s.health.damaged).toEqual({ skipped: 1 });
    expect(keptKeys().map((k) => store[k])).toEqual([raw]);
  });
});

describe('another open tab', () => {
  it('its food appears here and a change here is not lost', async () => {
    browser();
    const s = await open();
    s.addItem(D, food('here'));
    const other = stored();
    other.days = { [D]: [{ id: 'o', ...food('there') }] };
    otherTab(JSON.stringify(other));
    expect(names(s.db.days)).toEqual(['there', 'here']);
    await tick();
    expect(names(stored().days)).toEqual(['there', 'here']);
  });

  it('is noticed before saving even if its event has not arrived', async () => {
    browser();
    const s = await open();
    const other = stored();
    other.days = { [D]: [{ id: 'o', ...food('there') }] };
    store[KEY] = JSON.stringify(other);
    s.addItem(D, food('here'));
    await tick();
    expect(names(stored().days)).toEqual(['there', 'here']);
  });

  it('does not save the same data back', async () => {
    browser();
    const s = await open();
    const { v, ...rest } = stored();
    const text = JSON.stringify({ ...rest, days: { [D]: [{ id: 'o', ...food('there') }] }, v }); // other key order
    otherTab(text);
    await tick();
    expect(names(s.db.days)).toEqual(['there']);
    expect(store[KEY]).toBe(text);
  });

  it('erased or cleared data does not come back', async () => {
    browser();
    const s = await open();
    const empty = store[KEY];
    s.addItem(D, food('old'));
    await tick();
    otherTab(empty);
    s.db.settings.size = 'L';
    await tick();
    expect(stored().days).toEqual({});
    s.addItem(D, food('old'));
    await tick();
    otherTab(null);
    await tick();
    expect(s.db.days).toEqual({});
    expect(store[KEY]).toBeUndefined();
  });
});

it('erasing leaves an empty state in storage at once', async () => {
  browser();
  const s = await open();
  s.addItem(D, food('old'));
  await tick();
  s.eraseAll();
  expect(stored().days).toEqual({});
});
