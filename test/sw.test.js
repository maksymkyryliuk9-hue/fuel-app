import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';

const SOURCE = fs.readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const ORIGIN = 'https://fuel.test';
const html = (text, status = 200) => new Response(text, { status, headers: { 'content-type': 'text/html' } });
const APP = '<div id="app"></div><script src="/assets/index-1.js"></script>';

let stores, server;
const urlOf = (r) => new URL(typeof r === 'string' ? r : r.url, ORIGIN).pathname;
const store = (name) => {
  const m = stores[name] ?? (stores[name] = new Map());
  return {
    match: async (r) => m.get(urlOf(r))?.clone(),
    put: async (r, res) => void m.set(urlOf(r), res),
    addAll: async (list) => {
      for (const f of list) {
        const res = await server(f);
        if (!res.ok) throw new Error(f);
        m.set(f, res);
      }
    }
  };
};
const caches = {
  open: async (n) => store(n),
  keys: async () => Object.keys(stores),
  delete: async (n) => delete stores[n],
  match: async (r) => {
    for (const n of Object.keys(stores)) if (stores[n].has(urlOf(r))) return stores[n].get(urlOf(r)).clone();
  }
};

/** Load the worker as a given build would have it. */
function worker(build, install, later = []) {
  const on = {};
  const self = { addEventListener: (t, f) => (on[t] = f), skipWaiting() {}, clients: { claim() {}, matchAll: async () => [] } };
  const code = SOURCE.replace("'__SW_BUILD__'", JSON.stringify(build)).replace("'__SW_INSTALL__'", JSON.stringify(install)).replace("'__SW_LATER__'", JSON.stringify(later));
  new Function('self', 'caches', 'fetch', 'location', code)(self, caches, (r) => server(urlOf(r)), { origin: ORIGIN });
  const wait = (type) => new Promise((ok, no) => on[type]({ waitUntil: (p) => p.then(ok, no) }));
  const open = (path, mode = 'navigate') => {
    let answer;
    on.fetch({ request: { url: ORIGIN + path, method: 'GET', mode }, respondWith: (p) => (answer = p), waitUntil() {} });
    return answer;
  };
  return { install: () => wait('install'), activate: () => wait('activate'), open };
}

beforeEach(() => {
  stores = {};
  server = async (p) => (p === '/' ? html(APP) : new Response('file ' + p));
});
afterEach(() => vi.useRealTimers());

async function installed() {
  const w = worker('1', ['/assets/index-1.js']);
  await w.install();
  await w.activate();
  return w;
}

describe('service worker', () => {
  it('has the page and its files after installing', async () => {
    const w = await installed();
    server = async () => Promise.reject(new TypeError('offline'));
    expect(await (await w.open('/')).text()).toBe(APP);
    expect(await (await w.open('/assets/index-1.js', 'cors')).text()).toBe('file /assets/index-1.js');
  });

  it.each([['an error', () => html('oops', 500)], ['a sign-in page', () => html('Sign in to Wi-Fi')], ['another build', () => html(APP.replace('index-1', 'index-2'))]])('does not install with %s as the page', async (_, answer) => {
    server = async (p) => (p === '/' ? answer() : new Response('x'));
    await expect(worker('1', ['/assets/index-1.js']).install()).rejects.toThrow();
  });

  it('prefers a quick network answer, and never stores what it was', async () => {
    const w = await installed();
    server = async () => html('fresh');
    expect(await (await w.open('/')).text()).toBe('fresh');
    server = async () => html('Server error', 503);
    expect(await (await w.open('/')).text()).toBe(APP);
  });

  it('opens the stored page when the network hangs', async () => {
    const w = await installed();
    vi.useFakeTimers();
    server = () => new Promise(() => {});
    let done = false;
    const answer = w.open('/').then((r) => ((done = true), r));
    await vi.advanceTimersByTimeAsync(2000);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(600);
    expect(await (await answer).text()).toBe(APP);
  });

  it('leaves the API and directly opened files alone', async () => {
    const w = await installed();
    expect(w.open('/api/catalogue', 'cors')).toBeUndefined();
    expect(w.open('/manifest.webmanifest')).toBeUndefined();
  });

  it('removes old files on update but keeps unchanged ones', async () => {
    const w = worker('1', ['/assets/index-1.js'], ['/assets/reader.wasm']);
    await w.install();
    await w.activate();
    await w.open('/assets/reader.wasm', 'cors');
    await new Promise((r) => setTimeout(r));
    server = async (p) => (p === '/' ? html(APP.replace('index-1', 'index-2')) : new Response('new'));
    const next = worker('2', ['/assets/index-2.js'], ['/assets/reader.wasm']);
    await next.install();
    await next.activate();
    expect(Object.keys(stores)).toEqual(['fuel-2']);
    expect(stores['fuel-2'].has('/assets/index-1.js')).toBe(false);
    expect(await stores['fuel-2'].get('/assets/reader.wasm').text()).toBe('file /assets/reader.wasm');
  });
});
