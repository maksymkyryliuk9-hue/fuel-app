import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('./api.js', () => ({ analyzePhoto: vi.fn() }));
vi.mock('./image.js', () => ({ photoToJpegBase64: vi.fn(async (f) => ({ base64: 'b64-' + f, preview: 'pic-' + f })) }));

let s, api, image, ui, db, stop;
beforeEach(async () => {
  vi.resetModules();
  s = await import('./scan.svelte.js');
  api = (await import('./api.js')).analyzePhoto;
  image = (await import('./image.js')).photoToJpegBase64;
  ({ ui } = await import('./ui.svelte.js'));
  ({ db } = await import('./store.svelte.js'));
  api.mockReset();
  image.mockClear();
  db.settings.lang = 'en';
  ui.sheet = { kind: 'add' };
  stop = s.watchScan();
});
afterEach(() => vi.useRealTimers());

const meal = (title, confidence = 0.8) => ({ title, confidence, items: [{ name: title, grams: 100, kcal: 200 }], total: { kcal: 200, protein: 1, carbs: 2, fat: 3 }, notes: '' });
const fail = (code, data) => Object.assign(new Error(code), { code, data });
/** An answer the test gives when it wants to. */
function later() {
  const d = {};
  d.promise = new Promise((res, rej) => Object.assign(d, { resolve: res, reject: rej }));
  api.mockReturnValueOnce(d.promise);
  return d;
}
const closeSheet = () => ((ui.sheet = null), stop());

describe('keeping the scan', () => {
  it('finishes while the sheet is closed, keeps the estimate and says where it is', async () => {
    const answer = later();
    const done = s.scanFile('a', {});
    closeSheet();
    answer.resolve(meal('Soup'));
    await done;
    expect(s.scan).toMatchObject({ status: 'done', preview: 'pic-a', result: { title: 'Soup' } });
    expect(ui.toast.msg).toBe('Your estimate is ready in Photo');
  });

  it('shows no message over the estimate itself', async () => {
    api.mockResolvedValueOnce(meal('Soup'));
    await s.scanFile('a', {});
    expect(ui.toast).toBeNull();
  });

  it('does not say "Estimate updated" for a correction that finishes out of sight', async () => {
    api.mockResolvedValueOnce(meal('Soup'));
    await s.scanFile('a', {});
    s.scan.clarifying = true;
    s.scan.clarifyText = 'with cream';
    const answer = later();
    const done = s.sendClarify({});
    closeSheet();
    answer.resolve(meal('Creamy soup'));
    await done;
    expect(ui.toast.msg).toBe('Your estimate is ready in Photo');
    expect(s.scan).toMatchObject({ clarifyText: '', clarifying: false, result: { title: 'Creamy soup', clarified: 'with cream', guess: expect.stringContaining('Soup') } });
  });

  it('ignores answers to an older or cancelled request', async () => {
    const first = later();
    const a = s.scanFile('a', {});
    await vi.waitFor(() => expect(api).toHaveBeenCalledTimes(1));
    s.cancelScan();
    expect(s.scan.status).toBe('idle');
    const second = later();
    const b = s.scanFile('b', {});
    await vi.waitFor(() => expect(api).toHaveBeenCalledTimes(2));
    second.resolve(meal('New'));
    await b;
    first.resolve(meal('Old'));
    await a;
    expect(s.scan).toMatchObject({ preview: 'pic-b', result: { title: 'New' } });
  });

  it('a late failure does not disturb a newer estimate either', async () => {
    const first = later();
    const a = s.scanFile('a', {});
    await vi.waitFor(() => expect(api).toHaveBeenCalledTimes(1));
    api.mockResolvedValueOnce(meal('New'));
    await s.scanFile('b', {});
    first.reject(fail('timeout'));
    await a;
    expect(s.scan).toMatchObject({ status: 'done', error: null, result: { title: 'New' } });
  });

  it('forgets everything once discarded', async () => {
    api.mockResolvedValueOnce(meal('Soup'));
    await s.scanFile('a', {});
    s.discardScan();
    expect(s.scan).toMatchObject({ status: 'idle', preview: '', base64: '', result: null, clarifyText: '' });
  });
});

describe('failed scans', () => {
  it('sends the same photo again', async () => {
    api.mockRejectedValueOnce(fail('timeout')).mockResolvedValueOnce(meal('Soup'));
    await s.scanFile('a', {});
    expect(s.scan).toMatchObject({ status: 'error', preview: 'pic-a', error: { code: 'timeout' }, failed: { base64: 'b64-a' } });
    await s.retryScan({ store: 'tesco' });
    expect(image).toHaveBeenCalledTimes(1);
    expect(api).toHaveBeenLastCalledWith('b64-a', 'en', { store: 'tesco' });
    expect(s.scan).toMatchObject({ status: 'done', failed: null, error: null, result: { title: 'Soup' } });
  });

  it('brings back the earlier photo, estimate and typed correction when a retake fails', async () => {
    api.mockResolvedValueOnce(meal('Soup')).mockRejectedValueOnce(fail('timeout')).mockRejectedValueOnce(fail('timeout')).mockResolvedValueOnce(meal('Salad'));
    await s.scanFile('a', {});
    s.scan.clarifying = true;
    s.scan.clarifyText = 'half a';
    await s.scanFile('b', {});
    const kept = { status: 'done', preview: 'pic-a', base64: 'b64-a', result: { title: 'Soup' }, clarifying: true, clarifyText: 'half a', error: { code: 'timeout' }, failed: { base64: 'b64-b' } };
    expect(s.scan).toMatchObject(kept);
    await s.retryScan({});
    expect(s.scan).toMatchObject(kept);
    await s.retryScan({});
    expect(s.scan).toMatchObject({ preview: 'pic-b', result: { title: 'Salad' }, clarifying: false, clarifyText: '', error: null });
  });

  it('cancelling a retake brings the earlier estimate back', async () => {
    api.mockResolvedValueOnce(meal('Soup'));
    await s.scanFile('a', {});
    later();
    s.scanFile('b', {});
    s.cancelScan();
    expect(s.scan).toMatchObject({ status: 'done', preview: 'pic-a', result: { title: 'Soup' }, error: null });
  });

  it('keeps the typed correction when sending it fails', async () => {
    api.mockResolvedValueOnce(meal('Soup')).mockRejectedValueOnce(fail('busy'));
    await s.scanFile('a', {});
    s.scan.clarifying = true;
    s.scan.clarifyText = 'with cream';
    await s.sendClarify({});
    expect(s.scan).toMatchObject({ status: 'done', result: { title: 'Soup' }, clarifying: true, clarifyText: 'with cream', error: { code: 'busy' } });
  });

  it('offers no resend when the same photo cannot do better', async () => {
    api.mockRejectedValueOnce(fail('no_food'));
    await s.scanFile('a', {});
    expect(s.scan).toMatchObject({ status: 'error', preview: 'pic-a', failed: null });
    image.mockRejectedValueOnce(new Error('cannot open picture'));
    await s.scanFile('b', {});
    expect(s.scan).toMatchObject({ status: 'error', preview: '', error: { code: 'cant_open' }, failed: null });
    expect(api).toHaveBeenCalledTimes(1);
  });
});

describe('messages', () => {
  it('never names our suppliers, and blames the picture only when it is the picture', () => {
    for (const lang of ['en', 'ru']) {
      db.settings.lang = lang;
      const codes = ['offline', 'network', 'timeout', 'busy', 'model_error', 'not_configured', 'bad_key', 'no_credit', 'cant_open', 'bad_image', 'unreadable', 'refused', 'server_error', 'device_id', 'something_new'];
      for (const code of codes) expect(s.scanErrorText({ code })).not.toMatch(/anthropic|vercel|light|frame|освещ|кадр|^add\./i);
      expect(s.scanErrorText({ code: 'no_food' })).toMatch(/frame|кадр/);
      expect(new Set(['bad_key', 'cant_open', 'server_error', 'unreadable', 'no_food'].map((code) => s.scanErrorText({ code }))).size).toBe(5);
    }
  });

  it('says whose limit was hit and which day it ends', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 20, 15, 0));
    const at = (day, h) => new Date(2026, 11, day, h).toISOString();
    const text = (data) => s.scanErrorText({ code: 'limit', data });
    expect(text({ limit: 10, resetAt: at(21, 0) })).toMatch(/^You’ve used today’s 10 .* tomorrow at 00:00/);
    expect(text({ cap: 'device', limit: 10, resetAt: at(20, 19) })).toContain('today at 19:00');
    expect(text({ cap: 'network', limit: 10, resetAt: at(21, 1) })).toMatch(/^The network.* tomorrow at 01:00/);
    expect(text({ cap: 'server', limit: 10 })).toMatch(/^Fuel has.* tomorrow\./);
    for (const cap of ['network', 'server']) expect(text({ cap, limit: 10, resetAt: at(21, 0) })).not.toContain('10 ');
  });

  it('calls an unsure estimate a rough guess, also when read aloud', () => {
    expect(s.certainty(meal('Soup', 0.5))).toEqual({ pct: 50, rough: false });
    expect(s.certainty(meal('Soup', 0.15))).toEqual({ pct: 15, rough: true });
    expect(s.readyText(meal('Soup'))).toBe('Estimate ready: Soup, 200 kcal.');
    expect(s.readyText(meal('Soup', 0.15))).toBe('Estimate ready: Soup, 200 kcal. Rough guess · 15% sure.');
  });
});
