import { describe, it, expect } from 'vitest';
import Anthropic from '@anthropic-ai/sdk';
import { createHandler } from '../api/analyze.js';

function mockRes() {
  const r = { code: 0, body: null, headers: {} };
  r.status = (c) => ((r.code = c), r);
  r.json = (o) => ((r.body = o), r);
  r.setHeader = (k, v) => (r.headers[k] = v);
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
    { name: 'Chicken breast', grams: 150, kcal: 248, protein: 46, carbs: 0, fat: 5.4 },
    { name: 'Basmati rice', grams: 180, kcal: 234, protein: 4.9, carbs: 51, fat: 0.5 }
  ],
  notes: 'Cooking oil is hard to see.'
};
const apiMessage = (text, stop = 'end_turn') => ({
  id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5',
  content: [{ type: 'text', text }], stop_reason: stop, stop_sequence: null,
  usage: { input_tokens: 10, output_tokens: 10 }
});
const req = (body) => ({ method: 'POST', headers: {}, body });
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
    expect(seen.body.output_config.effort).toBe('medium');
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

  it('enforces the access code when one is configured', async () => {
    process.env.APP_ACCESS_CODE = 'sesame';
    const res = mockRes();
    await createHandler(clientReturning(apiMessage(JSON.stringify(estimate)), {}))(req({ image: IMG }), res);
    expect(res.code).toBe(401);
    const ok = mockRes();
    await createHandler(clientReturning(apiMessage(JSON.stringify(estimate)), {}))({ ...req({ image: IMG }), headers: { 'x-access-code': 'sesame' } }, ok);
    expect(ok.code).toBe(200);
    delete process.env.APP_ACCESS_CODE;
  });
});

describe('access code variable names', () => {
  it('accepts APP_ACCESS_KEY as well as APP_ACCESS_CODE', async () => {
    process.env.APP_ACCESS_KEY = 'open-sesame';
    const denied = mockRes();
    await createHandler(clientReturning(apiMessage(JSON.stringify(estimate)), {}))(req({ image: IMG }), denied);
    expect(denied.code).toBe(401);
    const ok = mockRes();
    await createHandler(clientReturning(apiMessage(JSON.stringify(estimate)), {}))({ ...req({ image: IMG }), headers: { 'x-access-code': ' open-sesame ' } }, ok);
    expect(ok.code).toBe(200);
    delete process.env.APP_ACCESS_KEY;
  });
});

describe('store-aware estimates and clarifications', () => {
  it('tells the model which store the food came from and what the user recently bought', async () => {
    const seen = {};
    const recent = [{ name: 'Chicken Breast Fillets', brand: 'Lidl', per100: { kcal: 106, p: 24, c: 0, f: 1.1 } }];
    await createHandler(clientReturning(apiMessage(JSON.stringify(estimate)), seen))(req({ image: IMG, store: 'tesco', recent }), mockRes());
    expect(seen.body.system).toContain('They mostly shop at Tesco Ireland');
    expect(seen.body.system).toContain('Lidl Ireland');
    expect(seen.body.system).toContain('Chicken Breast Fillets (Lidl): per 100 g 106 kcal');
    expect(seen.body.messages[0].content[1].text).toBe('Estimate the nutrition of this meal.');
  });

  it('ignores unknown stores and malformed recent products', async () => {
    const seen = {};
    await createHandler(clientReturning(apiMessage(JSON.stringify(estimate)), seen))(req({ image: IMG, store: 'nope', recent: [{ name: 'x' }, 'junk'] }), mockRes());
    expect(seen.body.system).not.toContain('mostly shop');
    expect(seen.body.system).not.toContain('recently bought');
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
