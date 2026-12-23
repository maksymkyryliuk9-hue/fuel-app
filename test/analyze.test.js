import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Anthropic from '@anthropic-ai/sdk';
import { createHandler } from '../api/analyze.js';
import { _resetMemory } from '../api/_shared.js';

beforeEach(() => _resetMemory());

function mockRes() {
  const r = { code: 0, body: null, headers: {} };
  r.status = (c) => ((r.code = c), r);
  r.json = (o) => ((r.body = o), r);
  r.setHeader = (k, v) => (r.headers[k] = v);
  r.end = () => r;
  return r;
}

function clientReturning(apiBody, seen) {
  return () =>
    new Anthropic({
      apiKey: 'test-key',
      fetch: async (url, init) => {
        seen.url = String(url);
        seen.headers = init.headers;
        seen.body = JSON.parse(init.body);
        return new Response(JSON.stringify(apiBody), { status: 200, headers: { 'content-type': 'application/json' } });
      }
    });
}

const estimate = {
  title: 'Chicken, rice & broccoli',
  confidence: 0.82,
  items: [
    { name: 'Chicken breast', grams: 150, kcal: 248, protein: 46, carbs: 0, fat: 5.4, matched: '' },
    { name: 'Basmati rice', grams: 180, kcal: 234, protein: 4.9, carbs: 51, fat: 0.5, matched: 'Tesco Basmati ~180 g' }
  ],
  notes: 'Cooking oil is hard to see.'
};
const apiMessage = (text, stop = 'end_turn') => ({
  id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5',
  content: [{ type: 'text', text }], stop_reason: stop, stop_sequence: null,
  usage: { input_tokens: 10, output_tokens: 10 }
});
const DEVICE = 'test-device-0123456789';
const req = (body) => ({ method: 'POST', headers: { 'x-device-id': DEVICE }, body });
const IMG = Buffer.from('fake-jpeg-bytes').toString('base64');

describe('analyze function', () => {
  it('sends a vision request with structured output and returns totals', async () => {
    const seen = {};
    const res = mockRes();
    await createHandler(clientReturning(apiMessage(JSON.stringify(estimate)), seen))(req({ image: IMG, lang: 'ru' }), res);
    expect(res.code).toBe(200);
    expect(res.body.total.kcal).toBeCloseTo(482, 5);
    expect(res.body.items).toHaveLength(2);
    expect(seen.body.model).toBe('claude-opus-5-5');
    expect(seen.body.fallbacks).toBe('default');
    expect(seen.body.output_config.format.type).toBe('json_schema');
    expect(seen.body.output_config.effort).toBe('low');
    expect(seen.body.messages[0].content[0]).toMatchObject({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg' } });
    expect(seen.body.system).toContain('Russian');
    expect(String(new Headers(seen.headers).get('anthropic-beta'))).toContain('server-side-fallback-2026-07-01');
  });

  it('reports refusals and empty plates', async () => {
    let res = mockRes();
    await createHandler(clientReturning(apiMessage('', 'refusal'), {}))(req({ image: IMG }), res);
    expect(res.code).toBe(422);
    res = mockRes();
    await createHandler(clientReturning(apiMessage(JSON.stringify({ ...estimate, items: [], confidence: 0 })), {}))(req({ image: IMG }), res);
    expect(res.body.error).toBe('no_food');
  });

  it('rejects bad input and wrong methods', async () => {
    let res = mockRes();
    await createHandler(clientReturning(apiMessage('{}'), {}))(req({ image: 'not base64 !!' }), res);
    expect(res.code).toBe(400);
    res = mockRes();
    await createHandler(clientReturning(apiMessage('{}'), {}))({ method: 'GET', headers: {} }, res);
    expect(res.code).toBe(405);
  });

  it('needs no access code, even when one is configured', async () => {
    process.env.APP_ACCESS_CODE = 'sesame';
    const res = mockRes();
    await createHandler(clientReturning(apiMessage(JSON.stringify(estimate)), {}))(req({ image: IMG }), res);
    expect(res.code).toBe(200);
    const ok = mockRes();
    await createHandler(clientReturning(apiMessage(JSON.stringify(estimate)), {}))({ ...req({ image: IMG }), headers: { 'x-access-code': 'sesame' } }, ok);
    expect(ok.code).toBe(200);
    delete process.env.APP_ACCESS_CODE;
  });
});

describe('access code variable names', () => {
  it('accepts APP_ACCESS_KEY as well as APP_ACCESS_CODE for the owner bypass', async () => {
    process.env.APP_ACCESS_KEY = 'open-sesame';
    process.env.SCAN_DAILY_LIMIT = '1';
    const h = createHandler(clientReturning(apiMessage(JSON.stringify(estimate)), {}));
    for (let i = 0; i < 3; i++) {
      const ok = mockRes();
      await h({ ...req({ image: IMG }), headers: { 'x-access-code': ' open-sesame ' } }, ok);
      expect(ok.code).toBe(200);
    }
    delete process.env.APP_ACCESS_KEY;
    delete process.env.SCAN_DAILY_LIMIT;
  });
});

describe('store-aware estimates and clarifications', () => {
  it('tells the model the store and the food memory, corrections first', async () => {
    const seen = {};
    const res = mockRes();
    const memory = {
      usual: [{ name: 'Deluxe Ribeye', brand: 'Deluxe', store: 'Lidl IE', count: 6, typical: 230, unit: 'g', per100: { kcal: 200, p: 20, c: 0, f: 13 } }],
      corrections: [{ title: 'Steak & chips', guess: 'Steak ~180 g', note: 'Lidl ribeye 250 g, 1 tbsp butter' }, { title: 'Porridge', portion: 1.5 }]
    };
    await createHandler(clientReturning(apiMessage(JSON.stringify(estimate)), seen))(req({ image: IMG, store: 'tesco', memory }), res);
    const sys = seen.body.system;
    expect(sys).toContain('They mostly shop at Tesco Ireland');
    expect(sys).toContain('Deluxe Ribeye (Deluxe, Lidl IE): picked 6x, usually ~230 g, per 100 g 200 kcal');
    expect(sys).toContain('"Steak & chips": you guessed Steak ~180 g; the user said it was actually: Lidl ribeye 250 g, 1 tbsp butter');
    expect(sys).toContain('"Porridge": the user logged 1.5x the portion');
    expect(sys.indexOf('Past corrections')).toBeLessThan(sys.indexOf('Usual products'));
    expect(seen.body.messages[0].content[1].text).toBe('Estimate the nutrition of this meal.');
    expect(res.body.items[1].matched).toBe('Tesco Basmati ~180 g');
  });

  it('ignores unknown stores and malformed memory', async () => {
    const seen = {};
    await createHandler(clientReturning(apiMessage(JSON.stringify(estimate)), seen))(
      req({ image: IMG, store: 'nope', memory: { usual: [{ name: 'x' }, 'junk'], corrections: [{ title: 'No note' }, null] } }),
      mockRes()
    );
    expect(seen.body.system).not.toContain('mostly shop');
    expect(seen.body.system).not.toContain('FOOD MEMORY');
  });

  it('re-estimates with the user note and the earlier estimate', async () => {
    const seen = {};
    const res = mockRes();
    const note = 'Lidl chicken 200 g, fried in 1 tbsp olive oil';
    await createHandler(clientReturning(apiMessage(JSON.stringify(estimate)), seen))(req({ image: IMG, clarify: note, previous: { items: estimate.items } }), res);
    expect(res.code).toBe(200);
    const text = seen.body.messages[0].content[1].text;
    expect(text).toContain(note);
    expect(text).toContain('- Chicken breast: ~150 g, 248 kcal');
    expect(seen.body.messages[0].content[0].type).toBe('image');
  });
});

describe('time limit on the deployed site', () => {
  const clientWith = (fetchImpl) => () => new Anthropic({ apiKey: 'test-key', maxRetries: 0, fetch: fetchImpl });

  it('answers 504 timeout as JSON when the model is too slow, instead of letting Vercel cut it off', async () => {
    vi.useFakeTimers();
    try {
      const res = mockRes();
      const hang = (url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
      const done = createHandler(clientWith(hang))(req({ image: IMG }), res);
      await vi.advanceTimersByTimeAsync(60_000);
      await done;
      expect(res.code).toBe(504);
      expect(res.body.error).toBe('timeout');
    } finally {
      vi.useRealTimers();
    }
  });

  it('retries once after a quick overloaded reply', async () => {
    let calls = 0;
    const flaky = async () => {
      calls++;
      if (calls === 1) return new Response(JSON.stringify({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }), { status: 529, headers: { 'content-type': 'application/json' } });
      return new Response(JSON.stringify(apiMessage(JSON.stringify(estimate))), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const res = mockRes();
    await createHandler(clientWith(flaky))(req({ image: IMG }), res);
    expect(calls).toBe(2);
    expect(res.code).toBe(200);
  });
});

describe('when the owner has something to fix', () => {
  const KEY = 'sk-ant-secret-key-value-0123456789';
  let err;
  beforeEach(() => {
    process.env.ANTHROPIC_API_KEY = KEY;
    err = vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    delete process.env.ANTHROPIC_API_KEY;
    err.mockRestore();
  });
  const failing = (status, type, message) => () =>
    new Anthropic({ apiKey: KEY, maxRetries: 0, fetch: async () => new Response(JSON.stringify({ type: 'error', error: { type, message } }), { status, headers: { 'content-type': 'application/json' } }) });
  const run = async (handler) => {
    const res = mockRes();
    await handler(req({ image: IMG }), res);
    return { ...res, logged: err.mock.calls.flat().join(' ') };
  };

  it.each([
    [401, 'authentication_error', 'invalid x-api-key', 503, 'bad_key'],
    [400, 'invalid_request_error', 'Your credit balance is too low', 402, 'no_credit']
  ])('logs the cause of a %s and answers with a code only', async (status, type, message, code, error) => {
    const res = await run(createHandler(failing(status, type, message)));
    expect(res.code).toBe(code);
    expect(res.body).toEqual({ error });
    expect(res.logged).toContain(message);
  });

  it('logs a missing key', async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const res = await run(createHandler());
    expect(res.body).toEqual({ error: 'not_configured' });
    expect(res.logged).toContain('ANTHROPIC_API_KEY is not set');
  });

  it('keeps the key out of the logs even when an error quotes it', async () => {
    const res = await run(createHandler(() => { throw new Error(`"${KEY}" is an invalid header value`); }));
    expect(res.body).toEqual({ error: 'server_error' });
    expect(res.logged).toContain('invalid header value');
    expect(res.logged).not.toContain('secret-key');
  });
});
