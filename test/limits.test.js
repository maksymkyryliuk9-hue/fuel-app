import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import Anthropic from '@anthropic-ai/sdk';
import { createHandler } from '../api/analyze.js';
import catalogue from '../api/catalogue.js';
import usage, { summarise } from '../api/usage.js';
import health from '../api/health.js';
import { _resetMemory, cors, guard, RULES } from '../api/_shared.js';

function mockRes() {
  const r = { code: 0, body: null, headers: {}, ended: false };
  r.status = (c) => ((r.code = c), r);
  r.json = (o) => ((r.body = o), r);
  r.setHeader = (k, v) => (r.headers[k] = v);
  r.end = () => ((r.ended = true), r);
  return r;
}

const ENV = ['APP_ACCESS_CODE', 'APP_ACCESS_KEY', 'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'SCAN_DAILY_LIMIT', 'SCAN_DAILY_IP_LIMIT', 'SCAN_DAILY_GLOBAL_LIMIT', 'CATALOGUE_MINUTE_LIMIT', 'CORS_ORIGINS'];
beforeEach(() => {
  _resetMemory();
  for (const k of ENV) delete process.env[k];
});
afterEach(() => {
  vi.unstubAllGlobals();
  for (const k of ENV) delete process.env[k];
});

const IMG = Buffer.from('fake-jpeg-bytes').toString('base64');
const estimate = { title: 'Toast', confidence: 0.9, items: [{ name: 'Toast', grams: 40, kcal: 100, protein: 3, carbs: 18, fat: 1, matched: '' }], notes: '' };
const message = {
  id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5',
  content: [{ type: 'text', text: JSON.stringify(estimate) }], stop_reason: 'end_turn', stop_sequence: null,
  usage: { input_tokens: 1500, output_tokens: 200 }
};
let calls = 0;
const client = () =>
  new Anthropic({
    apiKey: 'test-key',
    fetch: async () => {
      calls++;
      return new Response(JSON.stringify(message), { status: 200, headers: { 'content-type': 'application/json' } });
    }
  });
const scan = (headers = {}) => ({ method: 'POST', headers: { 'x-device-id': 'device-aaaaaaaaaaaaaaaa', ...headers }, body: { image: IMG } });

describe('device ID and daily scan limit', () => {
  it('rejects a request without a valid device ID', async () => {
    const res = mockRes();
    await createHandler(client)({ method: 'POST', headers: { 'x-device-id': 'short' }, body: { image: IMG } }, res);
    expect(res.code).toBe(400);
    expect(res.body.error).toBe('device_id');
  });

  it('answers 429 with a reset time once a device uses up its scans, without calling the model', async () => {
    process.env.SCAN_DAILY_LIMIT = '2';
    const h = createHandler(client);
    for (let i = 0; i < 2; i++) {
      const ok = mockRes();
      await h(scan(), ok);
      expect(ok.code).toBe(200);
    }
    calls = 0;
    const res = mockRes();
    await h(scan(), res);
    expect(res.code).toBe(429);
    expect(res.body).toMatchObject({ error: 'limit', scope: 'scan', cap: 'device', limit: 2 });
    expect(new Date(res.body.resetAt).getUTCHours()).toBe(0);
    expect(Number(res.headers['Retry-After'])).toBeGreaterThan(0);
    expect(calls).toBe(0);
    // Another device on the same network still has its own allowance.
    const other = mockRes();
    await h(scan({ 'x-device-id': 'device-bbbbbbbbbbbbbbbb' }), other);
    expect(other.code).toBe(200);
  });

  it('applies the per-IP backstop across devices', async () => {
    process.env.SCAN_DAILY_IP_LIMIT = '1';
    const h = createHandler(client);
    const ip = { 'x-forwarded-for': '203.0.113.9, 10.0.0.1' };
    const a = mockRes();
    await h(scan({ ...ip, 'x-device-id': 'device-1111111111111111' }), a);
    expect(a.code).toBe(200);
    const b = mockRes();
    await h(scan({ ...ip, 'x-device-id': 'device-2222222222222222' }), b);
    expect(b.code).toBe(429);
    expect(b.body.cap).toBe('network');
  });

  it('caps total scans even when device IDs and IPs keep changing', async () => {
    process.env.SCAN_DAILY_GLOBAL_LIMIT = '2';
    const h = createHandler(client);
    const codes = [];
    for (let i = 0; i < 3; i++) {
      const res = mockRes();
      await h(scan({ 'x-device-id': `device-${String(i).repeat(16)}`, 'x-forwarded-for': `203.0.113.${i + 1}` }), res);
      codes.push(res.code);
      if (res.code === 429) expect(res.body.cap).toBe('server');
    }
    expect(codes).toEqual([200, 200, 429]);
    // The owner's code still skips it.
    process.env.APP_ACCESS_CODE = 'owner-secret-code';
    const own = mockRes();
    await h(scan({ 'x-access-code': 'owner-secret-code' }), own);
    expect(own.code).toBe(200);
  });

  it('does not count a bad photo against the limit', async () => {
    process.env.SCAN_DAILY_LIMIT = '1';
    const h = createHandler(client);
    const bad = mockRes();
    await h({ ...scan(), body: { image: '!!' } }, bad);
    expect(bad.code).toBe(400);
    const ok = mockRes();
    await h(scan(), ok);
    expect(ok.code).toBe(200);
  });
});

describe('access code as owner bypass', () => {
  it('lets the owner past the limit and treats a wrong code like no code', async () => {
    process.env.APP_ACCESS_CODE = 'sesame';
    process.env.UPSTASH_REDIS_REST_URL = 'https://redis.test';
    process.env.UPSTASH_REDIS_REST_TOKEN = 't';
    process.env.SCAN_DAILY_LIMIT = '1';
    let n = 0;
    vi.stubGlobal('fetch', async (url, init) => {
      const cmds = JSON.parse(init.body);
      // INCR results climb with every call; EXPIRE and HINCRBY just succeed.
      return new Response(JSON.stringify(cmds.map((c) => ({ result: c[0] === 'INCR' ? ++n : 1 }))), { status: 200 });
    });
    const h = createHandler(client);
    const owner = mockRes();
    for (let i = 0; i < 3; i++) await h({ method: 'POST', headers: { 'x-access-code': 'sesame' }, body: { image: IMG } }, owner);
    expect(owner.code).toBe(200);
    const wrong = mockRes();
    await h(scan({ 'x-access-code': 'nope' }), wrong);
    expect(wrong.code).toBe(200);
    // Past the device limit, a wrong code doesn't help: it's limited like anyone else.
    const again = mockRes();
    await h(scan({ 'x-access-code': 'nope' }), again);
    expect(again.code).toBe(429);
  });

  it('is open to anyone, within limits, even without a shared limiter', async () => {
    process.env.APP_ACCESS_CODE = 'sesame';
    const res = mockRes();
    await createHandler(client)(scan(), res);
    expect(res.code).toBe(200);
    const hres = mockRes();
    await health({ headers: {} }, hres);
    expect(hres.body).toMatchObject({ rateLimiter: 'memory', publicAccess: true });
  });

  it('opens to the public, within limits, once Upstash is configured', async () => {
    process.env.APP_ACCESS_CODE = 'sesame';
    process.env.KV_REST_API_URL = 'https://redis.test/';
    process.env.KV_REST_API_TOKEN = 't';
    process.env.SCAN_DAILY_LIMIT = '1';
    const seen = [];
    let n = 0;
    vi.stubGlobal('fetch', async (url, init) => {
      seen.push({ url: String(url), auth: init.headers.Authorization, cmds: JSON.parse(init.body) });
      return new Response(JSON.stringify(JSON.parse(init.body).map((c) => ({ result: c[0] === 'INCR' ? ++n : 1 }))), { status: 200 });
    });
    const h = createHandler(client);
    const first = mockRes();
    await h(scan({ 'x-forwarded-for': '203.0.113.9' }), first);
    expect(first.code).toBe(200);
    expect(seen[0].url).toBe('https://redis.test/pipeline');
    expect(seen[0].auth).toBe('Bearer t');
    expect(seen[0].cmds[0][1]).toMatch(/^rl:scan:d:device-aaaaaaaaaaaaaaaa:\d{4}-\d\d-\d\d$/);
    expect(seen[0].cmds[2][1]).not.toContain('203.0.113'); // IPs are hashed
    expect(seen.some((s) => s.cmds.some((c) => c[0] === 'HINCRBY' && c[2] === 'claude-opus-5-5:in' && c[3] === 1500))).toBe(true);
    const hres = mockRes();
    await health({ headers: {} }, hres);
    expect(hres.body).toMatchObject({ rateLimiter: 'upstash', publicAccess: true });
  });

  it('gives the scan back when the model call fails', async () => {
    process.env.SCAN_DAILY_LIMIT = '1';
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = () =>
      new Anthropic({ apiKey: 'k', maxRetries: 0, fetch: async () => new Response(JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'boom' } }), { status: 500, headers: { 'content-type': 'application/json' } }) });
    const failed = mockRes();
    await createHandler(broken)(scan(), failed);
    expect(failed.code).toBe(502);
    const ok = mockRes();
    await createHandler(client)(scan(), ok);
    expect(ok.code).toBe(200);
    err.mockRestore();
  });

  it('gives the scan back when the model runs out of time', async () => {
    process.env.SCAN_DAILY_LIMIT = '1';
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const hang = (url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
    const slow = () => new Anthropic({ apiKey: 'k', maxRetries: 0, fetch: hang });
    vi.useFakeTimers();
    try {
      const timedOut = mockRes();
      const done = createHandler(slow)(scan(), timedOut);
      await vi.advanceTimersByTimeAsync(60_000);
      await done;
      expect(timedOut.code).toBe(504);
    } finally {
      vi.useRealTimers();
    }
    const ok = mockRes();
    await createHandler(client)(scan(), ok);
    expect(ok.code).toBe(200);
    err.mockRestore();
  });

  it('gives an unreadable answer back to the device but keeps it in the shared totals', async () => {
    process.env.SCAN_DAILY_LIMIT = '1';
    process.env.SCAN_DAILY_GLOBAL_LIMIT = '3';
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const cutOff = () =>
      new Anthropic({ apiKey: 'k', fetch: async () => new Response(JSON.stringify({ ...message, stop_reason: 'max_tokens' }), { status: 200, headers: { 'content-type': 'application/json' } }) });
    const answers = [];
    for (let i = 0; i < 4; i++) {
      const res = mockRes();
      await createHandler(cutOff)(scan(), res);
      answers.push([res.code, res.body.error, res.body.cap]);
    }
    const unreadable = [502, 'unreadable', undefined];
    expect(answers).toEqual([unreadable, unreadable, unreadable, [429, 'limit', 'server']]);
    err.mockRestore();
  });

  it('keeps scanning if the shared limiter is down', async () => {
    process.env.UPSTASH_REDIS_REST_URL = 'https://redis.test';
    process.env.UPSTASH_REDIS_REST_TOKEN = 't';
    vi.stubGlobal('fetch', async () => new Response('nope', { status: 500 }));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = mockRes();
    await createHandler(client)(scan(), res);
    expect(res.code).toBe(200);
    err.mockRestore();
  });
});

describe('CORS', () => {
  it('answers the native app preflight and echoes only allowed origins', async () => {
    const pre = mockRes();
    await createHandler(client)({ method: 'OPTIONS', headers: { origin: 'capacitor://localhost' } }, pre);
    expect(pre.code).toBe(204);
    expect(pre.ended).toBe(true);
    expect(pre.headers['Access-Control-Allow-Origin']).toBe('capacitor://localhost');
    expect(pre.headers['Access-Control-Allow-Headers']).toContain('x-device-id');

    const evil = mockRes();
    cors({ method: 'POST', headers: { origin: 'https://evil.example' } }, evil);
    expect(evil.headers['Access-Control-Allow-Origin']).toBeUndefined();

    process.env.CORS_ORIGINS = 'https://staging.example';
    const extra = mockRes();
    cors({ method: 'POST', headers: { origin: 'https://staging.example' } }, extra);
    expect(extra.headers['Access-Control-Allow-Origin']).toBe('https://staging.example');
  });

  it('lets any origin read the public catalogue', async () => {
    const pre = mockRes();
    await catalogue({ method: 'OPTIONS', headers: { origin: 'capacitor://localhost' }, query: {} }, pre);
    expect(pre.code).toBe(204);
    expect(pre.headers['Access-Control-Allow-Origin']).toBe('*');
  });
});

describe('catalogue limit', () => {
  it('limits searches per minute and does not cache the 429', async () => {
    process.env.CATALOGUE_MINUTE_LIMIT = '1';
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ hits: [] }), { status: 200 }));
    const req = { method: 'GET', headers: { 'x-device-id': 'device-cccccccccccccccc' }, query: { q: 'skyr', store: 'lidl' } };
    const ok = mockRes();
    await catalogue(req, ok);
    expect(ok.code).toBe(200);
    const res = mockRes();
    await catalogue(req, res);
    expect(res.code).toBe(429);
    expect(res.body.scope).toBe('catalogue');
    expect(res.headers['Cache-Control']).toBe('no-store');
  });

  it('needs a device ID', async () => {
    const res = mockRes();
    await catalogue({ method: 'GET', headers: {}, query: { q: 'skyr' } }, res);
    expect(res.code).toBe(400);
  });
});

describe('usage totals', () => {
  it('records tokens per scan and reports them to the owner only', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await createHandler(client)(scan(), mockRes());
    await createHandler(client)(scan(), mockRes());
    expect(log.mock.calls.some(([l]) => JSON.parse(l).evt === 'scan_usage')).toBe(true);
    log.mockRestore();

    const none = mockRes();
    await usage({ method: 'GET', headers: {}, query: {} }, none);
    expect(none.code).toBe(403);

    process.env.APP_ACCESS_CODE = 'sesame';
    const denied = mockRes();
    await usage({ method: 'GET', headers: {}, query: {} }, denied);
    expect(denied.code).toBe(401);

    const res = mockRes();
    await usage({ method: 'GET', headers: { 'x-access-code': 'sesame' }, query: { days: '7' } }, res);
    expect(res.code).toBe(200);
    expect(res.body.days).toHaveLength(7);
    expect(res.body.days[0].scans).toBe(2);
    expect(res.body.models['claude-opus-5-5']).toMatchObject({ calls: 2, in: 3000, out: 400, avgIn: 1500, avgOut: 200 });
  });

  it('summarises per model', () => {
    expect(summarise([{ date: 'x', scans: 1, 'm-1:calls': 1, 'm-1:in': 10, 'm-1:out': 4 }])).toEqual({ 'm-1': { calls: 1, in: 10, out: 4, cacheRead: 0, cacheWrite: 0, avgIn: 10, avgOut: 4 } });
  });
});

describe('rule config', () => {
  it('reads limits from the environment with sane defaults', () => {
    expect(RULES.scan()).toMatchObject({ device: 10, ip: 40, global: 500, window: 'day' });
    process.env.SCAN_DAILY_LIMIT = '3';
    expect(RULES.scan().device).toBe(3);
    process.env.SCAN_DAILY_LIMIT = 'abc';
    expect(RULES.scan().device).toBe(10);
    expect(typeof guard).toBe('function');
  });
});
