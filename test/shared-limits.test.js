// Limits and usage totals across several server instances that share one Upstash Redis.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import Anthropic from '@anthropic-ai/sdk';

const ENV = ['APP_ACCESS_CODE', 'APP_ACCESS_KEY', 'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'SCAN_DAILY_LIMIT', 'SCAN_DAILY_IP_LIMIT', 'SCAN_DAILY_GLOBAL_LIMIT'];

/** Stands in for Upstash's REST pipeline endpoint, holding real state for the commands the server uses. */
function fakeUpstash() {
  const db = { data: new Map(), down: null };
  const run = ([cmd, key, ...a]) => {
    if (cmd === 'INCR' || cmd === 'DECR') {
      db.data.set(key, (db.data.get(key) || 0) + (cmd === 'INCR' ? 1 : -1));
      return db.data.get(key);
    }
    if (cmd === 'EXPIRE') return 1;
    if (cmd === 'SET') return db.data.set(key, a[0]) && 'OK';
    if (cmd === 'HINCRBY') {
      const h = db.data.get(key) || {};
      h[a[0]] = (h[a[0]] || 0) + a[1];
      db.data.set(key, h);
      return h[a[0]];
    }
    if (cmd === 'HGETALL') return Object.entries(db.data.get(key) || {}).flatMap(([f, n]) => [f, String(n)]);
    throw new Error('unexpected command ' + cmd);
  };
  db.fetch = async (_url, init) => {
    if (db.down) return db.down();
    return new Response(JSON.stringify(JSON.parse(init.body).map((c) => ({ result: run(c) }))), { status: 200 });
  };
  return db;
}

const estimate = { title: 'Toast', confidence: 0.9, items: [{ name: 'Toast', grams: 40, kcal: 100, protein: 3, carbs: 18, fat: 1, matched: '' }], notes: '' };
const message = {
  id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5',
  content: [{ type: 'text', text: JSON.stringify(estimate) }], stop_reason: 'end_turn', stop_sequence: null,
  usage: { input_tokens: 1500, output_tokens: 200 }
};
const reply = (status, body) => () =>
  new Anthropic({ apiKey: 'k', maxRetries: 0, fetch: async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }) });
const working = reply(200, message);
const broken = reply(500, { type: 'error', error: { type: 'api_error', message: 'boom' } });

/** A fresh copy of the server code with its own memory, like a new Vercel instance. */
async function instance(client = working) {
  vi.resetModules();
  const { createHandler } = await import('../api/analyze.js');
  const usage = (await import('../api/usage.js')).default;
  const health = (await import('../api/health.js')).default;
  const call = async (handler, req) => {
    const res = { headers: {} };
    res.status = (c) => ((res.code = c), res);
    res.json = (o) => ((res.body = o), res);
    res.setHeader = (k, v) => (res.headers[k] = v);
    await handler(req, res);
    return res;
  };
  const scanner = createHandler(client);
  return {
    scan: (n, ip = n) => call(scanner, { method: 'POST', headers: { 'x-device-id': `device-${String(n).padStart(16, '0')}`, 'x-forwarded-for': `203.0.113.${ip}` }, body: { image: 'aGVsbG8=' } }),
    usage: () => call(usage, { method: 'GET', headers: { 'x-access-code': 'sesame' }, query: { days: '1' } }),
    health: () => call(health, { method: 'GET', headers: {} })
  };
}

let db;
beforeEach(() => {
  for (const k of ENV) delete process.env[k];
  process.env.KV_REST_API_URL = 'https://redis.test';
  process.env.KV_REST_API_TOKEN = 't';
  db = fakeUpstash();
  vi.stubGlobal('fetch', db.fetch);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const k of ENV) delete process.env[k];
});

const OUTAGES = {
  'an HTTP error': () => new Response('nope', { status: 500 }),
  'a network failure': () => Promise.reject(new TypeError('fetch failed')),
  'an error inside the reply (monthly quota used up)': () => new Response(JSON.stringify([{ error: 'ERR max requests limit exceeded' }]), { status: 200 }),
  'a reply with the counts missing': () => new Response('[]', { status: 200 })
};

describe('several instances sharing Redis', () => {
  it('counts one daily total across instances, including ones started later', async () => {
    process.env.SCAN_DAILY_GLOBAL_LIMIT = '2';
    const a = await instance();
    const b = await instance();
    expect((await a.scan(1)).code).toBe(200);
    expect((await b.scan(2)).code).toBe(200);
    expect((await a.scan(3)).code).toBe(429);
    expect((await (await instance()).scan(4)).code).toBe(429);
  });

  it('adds up usage from every instance', async () => {
    process.env.APP_ACCESS_CODE = 'sesame';
    await (await instance()).scan(1);
    await (await instance()).scan(2);
    const res = await (await instance()).usage();
    expect(res.body.store).toBe('upstash');
    expect(res.body.days[0].scans).toBe(2);
    expect(res.body.models['claude-opus-5-5']).toMatchObject({ calls: 2, in: 3000, out: 400 });
  });

  it('does not let one blocked device use up the total for everyone', async () => {
    process.env.SCAN_DAILY_LIMIT = '1';
    process.env.SCAN_DAILY_GLOBAL_LIMIT = '3';
    const a = await instance();
    expect((await a.scan(1)).code).toBe(200);
    for (let i = 0; i < 5; i++) expect((await a.scan(1)).code).toBe(429);
    expect((await a.scan(2)).code).toBe(200);
  });
});

describe('when Redis fails', () => {
  it.each(Object.entries(OUTAGES))('still limits scans on each instance after %s', async (_name, down) => {
    process.env.SCAN_DAILY_GLOBAL_LIMIT = '2';
    db.down = down;
    const a = await instance();
    const codes = [];
    for (const n of [1, 2, 3]) codes.push((await a.scan(n)).code);
    expect(codes).toEqual([200, 200, 429]);
  });

  it('gives a failed scan back to the counter that took it, even if Redis has recovered', async () => {
    process.env.SCAN_DAILY_LIMIT = '1';
    db.down = OUTAGES['an HTTP error'];
    const a = await instance(() => {
      db.down = null;
      return broken();
    });
    expect((await a.scan(1)).code).toBe(502);
    expect([...db.data.values()].filter((v) => v < 0)).toEqual([]);
  });

  it('answers 502 for usage rather than showing zeros', async () => {
    process.env.APP_ACCESS_CODE = 'sesame';
    db.down = OUTAGES['an HTTP error'];
    expect((await (await instance()).usage()).code).toBe(502);
  });
});

describe('health check', () => {
  it('says the shared limits work only when Redis accepts a write', async () => {
    expect((await (await instance()).health()).body).toMatchObject({ rateLimiter: 'upstash', sharedLimitsWorking: true });
    db.down = OUTAGES['an HTTP error'];
    expect((await (await instance()).health()).body).toMatchObject({ rateLimiter: 'upstash', sharedLimitsWorking: false });
    delete process.env.KV_REST_API_URL;
    expect((await (await instance()).health()).body).toMatchObject({ rateLimiter: 'memory', sharedLimitsWorking: false });
  });

  it('asks Redis at most once a minute, however often it is called', async () => {
    const spy = vi.fn(db.fetch);
    vi.stubGlobal('fetch', spy);
    const a = await instance();
    await Promise.all([a.health(), a.health()]);
    await a.health();
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
