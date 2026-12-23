import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/** A tab history that, like a browser's, goes back a moment after it is asked to. */
function fakeHistory(state = null) {
  const h = { entries: state ? [null, state] : [null], at: state ? 1 : 0, listeners: [] };
  h.api = {
    get state() {
      return h.entries[h.at];
    },
    pushState(s) {
      h.entries = [...h.entries.slice(0, h.at + 1), s];
      h.at++;
    },
    back: () => setTimeout(() => h.go(-1), 5)
  };
  h.go = (n) => {
    h.at += n;
    h.listeners.forEach((f) => f({}));
  };
  return h;
}

let h, u;
async function start(state) {
  h = fakeHistory(state);
  vi.stubGlobal('window', { addEventListener: (type, f) => type === 'popstate' && h.listeners.push(f) });
  vi.stubGlobal('document', { addEventListener() {}, activeElement: null, body: null });
  vi.stubGlobal('history', h.api);
  vi.resetModules();
  u = await import('./ui.svelte.js');
}
beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-22T22:00:00'));
  await start();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('sheets and the Back button', () => {
  it('Back closes the sheet and uses up its entry', () => {
    u.openSheet('add');
    expect(h.at).toBe(1);
    h.go(-1);
    expect(u.ui.sheet).toBeNull();
    vi.runOnlyPendingTimers();
    expect(h.at).toBe(0);
  });

  it('closing another way removes the entry', () => {
    u.openSheet('add');
    u.closeSheet();
    u.closeSheet();
    vi.advanceTimersByTime(10);
    expect(h.at).toBe(0);
  });

  it('one sheet replacing another keeps a single entry', () => {
    u.openSheet('add');
    u.openSheet('weigh');
    expect(h.entries).toHaveLength(2);
    h.go(-1);
    expect(u.ui.sheet).toBeNull();
  });

  it('a sheet opened right after another closed still has its entry', () => {
    u.openSheet('add');
    u.closeSheet();
    u.openSheet('week');
    vi.advanceTimersByTime(10);
    expect(u.ui.sheet.kind).toBe('week');
    expect(h.at).toBe(1);
    h.go(-1);
    expect(u.ui.sheet).toBeNull();
  });

  it('an entry left by a reload is dropped', async () => {
    await start({ fuelSheet: true });
    vi.advanceTimersByTime(10);
    expect(h.at).toBe(0);
    expect(u.ui.sheet).toBeNull();
  });

  it('Forward onto the entry of a closed sheet steps back again', () => {
    u.openSheet('add');
    h.go(-1);
    h.go(1);
    vi.advanceTimersByTime(10);
    expect(h.at).toBe(0);
  });
});

describe('the date after the app was suspended overnight', () => {
  // The clock moves on but no timer runs, as on a phone.
  const wakeUp = () => vi.setSystemTime(new Date('2026-12-23T08:00:00'));

  it('opening a sheet moves on to the new day', () => {
    wakeUp();
    u.openSheet('add');
    expect([u.ui.today, u.ui.date]).toEqual(['2026-12-23', '2026-12-23']);
  });

  it('a past day the user chose stays chosen', () => {
    u.ui.date = '2026-12-20';
    wakeUp();
    u.openSheet('add');
    expect([u.ui.today, u.ui.date]).toEqual(['2026-12-23', '2026-12-20']);
  });
});
