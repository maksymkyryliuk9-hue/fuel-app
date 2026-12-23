import { timingSafeEqual, createHash } from 'node:crypto';

/** The shared secret, under either accepted variable name. */
export function accessCode() {
  return (process.env.APP_ACCESS_CODE || process.env.APP_ACCESS_KEY || '').trim();
}

/** 'owner' when the request carries the configured access code, 'wrong' for a different code, 'none' otherwise. */
export function accessStatus(req) {
  const expected = accessCode();
  const got = String(req.headers['x-access-code'] || '').trim();
  if (!got) return 'none';
  if (!expected) return 'none';
  const a = Buffer.from(got);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b) ? 'owner' : 'wrong';
}

/** Strict check: when a code is configured, the request must carry it. Used by owner-only endpoints. */
export function checkAccess(req, res) {
  if (!accessCode() || accessStatus(req) === 'owner') return true;
  res.status(401).json({ error: 'access_code' });
  return false;
}

export function method(req, res, allowed) {
  if (req.method === allowed) return true;
  res.setHeader('Allow', allowed);
  res.status(405).json({ error: 'method_not_allowed' });
  return false;
}

/* ---------------- CORS (for the native app, served from capacitor://localhost) ---------------- */

const NATIVE_ORIGINS = ['capacitor://localhost', 'https://localhost'];

/**
 * Adds CORS headers and answers preflight requests. Returns true when the request was a preflight
 * and has been answered. `open` allows any origin; use it only for public, cacheable data.
 */
export function cors(req, res, { open = false } = {}) {
  const origin = req.headers.origin;
  const extra = (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (open) {
    res.setHeader('Access-Control-Allow-Origin', '*');
  } else {
    res.setHeader('Vary', 'Origin');
    if (origin && [...NATIVE_ORIGINS, ...extra].includes(origin)) res.setHeader('Access-Control-Allow-Origin', origin);
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'content-type, x-access-code, x-device-id');
  res.setHeader('Access-Control-Max-Age', '86400');
  if (req.method !== 'OPTIONS') return false;
  res.status(204);
  res.end();
  return true;
}

/* ---------------- Counters: Upstash Redis when configured, else per-instance memory ---------------- */

function redisConfig() {
  const url = (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '').trim().replace(/\/+$/, '');
  const token = (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '').trim();
  return url && token ? { url, token } : null;
}

/** Which counter store is active: 'upstash' (shared across all instances) or 'memory' (this instance only). */
export function limiterKind() {
  return redisConfig() ? 'upstash' : 'memory';
}

async function redis(commands, ms = 3000) {
  const { url, token } = redisConfig();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url + '/pipeline', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(commands),
      signal: ctrl.signal
    });
    if (!r.ok) throw new Error('upstash http ' + r.status);
    const out = await r.json();
    const failed = out.find((x) => x.error);
    if (failed) throw new Error('upstash ' + failed.error);
    return out.map((x) => x.result);
  } finally {
    clearTimeout(timer);
  }
}

const mem = { counts: new Map(), hashes: new Map() };
/** Test helper: forget all in-memory counters. */
export function _resetMemory() {
  mem.counts.clear();
  mem.hashes.clear();
}

const PROBE_MS = 60_000;
let probe = { at: 0, result: null };

/**
 * Whether Redis accepts a write right now, so limits really are shared. Asks at most once a minute
 * per instance, because the health check is public and every command counts towards Upstash's quota.
 */
export function sharedLimitsWorking() {
  if (!redisConfig()) return Promise.resolve(false);
  if (!probe.result || Date.now() - probe.at > PROBE_MS) {
    const result = redis([['SET', 'health:probe', 1, 'EX', 60]]).then(
      ([ok]) => ok === 'OK',
      (e) => {
        console.error('redis probe failed', String(e?.message || e));
        return false;
      }
    );
    probe = { at: Date.now(), result };
  }
  return probe.result;
}

/** Increment several counters at once; each key expires after its ttl. Returns the new values and the store that holds them. */
async function incrAll(entries) {
  if (redisConfig()) {
    try {
      const cmds = entries.flatMap(({ key, ttl }) => [['INCR', key], ['EXPIRE', key, ttl, 'NX']]);
      const out = await redis(cmds);
      const counts = entries.map((_, i) => out[i * 2]);
      if (!counts.every(Number.isInteger)) throw new Error('upstash reply without counts');
      return { store: 'upstash', counts };
    } catch (e) {
      // A Redis outage must not take the app down, nor lift the limits: count on this instance instead.
      console.error('shared rate limiter unavailable, limiting this instance only', String(e?.message || e));
    }
  }
  return { store: 'memory', counts: incrMemory(entries) };
}

function incrMemory(entries) {
  const now = Date.now();
  return entries.map(({ key, ttl }) => {
    const cur = mem.counts.get(key);
    const next = cur && cur.exp > now ? { n: cur.n + 1, exp: cur.exp } : { n: 1, exp: now + ttl * 1000 };
    mem.counts.set(key, next);
    return next.n;
  });
}

/* ---------------- Saved lookups (only with Redis; a cache must never make a request fail) ---------------- */

const CACHE_MS = 1000;

/** The saved values for `keys`, in order; undefined where nothing is saved or Redis can't say. */
export async function readCache(keys) {
  if (!keys.length || !redisConfig()) return keys.map(() => undefined);
  try {
    const [values] = await redis([['MGET', ...keys]], CACHE_MS);
    return keys.map((_, i) => (values[i] == null ? undefined : JSON.parse(values[i])));
  } catch (e) {
    console.error('cache read failed', String(e?.message || e));
    return keys.map(() => undefined);
  }
}

/** Saves [key, value] pairs for `ttl` seconds. */
export async function writeCache(entries, ttl) {
  if (!entries.length || !redisConfig()) return;
  try {
    await redis(entries.map(([key, value]) => ['SET', key, JSON.stringify(value), 'EX', ttl]), CACHE_MS);
  } catch (e) {
    console.error('cache write failed', String(e?.message || e));
  }
}

/* ---------------- Rate limits ---------------- */

const envInt = (name, dflt) => {
  const n = Number.parseInt(process.env[name] || '', 10);
  return Number.isFinite(n) && n > 0 ? n : dflt;
};

/**
 * Limits per anonymous device, with a looser per-IP backstop (people share Wi-Fi). Scans also have a
 * total for the whole server that does not depend on anything the client sends, so rotating device IDs
 * cannot run up the Anthropic bill. Read on every call so env changes apply.
 */
export const RULES = {
  scan: () => ({ scope: 'scan', window: 'day', device: envInt('SCAN_DAILY_LIMIT', 10), ip: envInt('SCAN_DAILY_IP_LIMIT', 40), global: envInt('SCAN_DAILY_GLOBAL_LIMIT', 500) }),
  catalogue: () => ({ scope: 'catalogue', window: 'minute', device: envInt('CATALOGUE_MINUTE_LIMIT', 60), ip: envInt('CATALOGUE_MINUTE_IP_LIMIT', 300) })
};

function windowOf(kind, now = Date.now()) {
  if (kind === 'minute') {
    const start = Math.floor(now / 60000) * 60000;
    return { id: String(start / 60000), resetAt: start + 60000, ttl: 120 };
  }
  const d = new Date(now);
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return { id: new Date(start).toISOString().slice(0, 10), resetAt: start + 86400000, ttl: 2 * 86400 };
}

const DEVICE_RE = /^[A-Za-z0-9_-]{16,64}$/;

export function deviceId(req) {
  const id = String(req.headers['x-device-id'] || '').trim();
  return DEVICE_RE.test(id) ? id : '';
}

export function clientIp(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || String(req.headers['x-real-ip'] || '') || req.socket?.remoteAddress || 'unknown';
}

/** Short one-way tag for logs and keys, so raw IPs never sit in Redis or logs. */
export const tag = (s) => createHash('sha256').update(String(s)).digest('base64url').slice(0, 16);

/**
 * Gate for public endpoints. No access code is needed: anyone with the app can use it, on the
 * server's own Anthropic key. The owner's access code, when sent, skips all limits; a missing or
 * wrong code just means the request is treated like everyone else's.
 * The request needs an anonymous device ID and stays within the rule's limits.
 * Returns true when the request may proceed; otherwise the response has been sent.
 */
export async function guard(req, res, rule) {
  if (accessStatus(req) === 'owner') {
    req.owner = true;
    return true;
  }
  const device = deviceId(req);
  if (!device) {
    res.status(400).json({ error: 'device_id' });
    return false;
  }
  req.deviceId = device;

  const r = rule();
  const w = windowOf(r.window);
  const keys = [
    { key: `rl:${r.scope}:d:${device}:${w.id}`, ttl: w.ttl },
    { key: `rl:${r.scope}:ip:${tag(clientIp(req))}:${w.id}`, ttl: w.ttl }
  ];
  if (r.global) keys.push({ key: `rl:${r.scope}:all:${w.id}`, ttl: w.ttl });
  const { store, counts } = await incrAll(keys);
  const taken = { store, keys: keys.map((k) => k.key) };
  const [byDevice, byIp, byAll = 0] = counts;
  res.setHeader('X-RateLimit-Limit', String(r.device));
  res.setHeader('X-RateLimit-Remaining', String(Math.max(0, r.device - byDevice)));
  if (byDevice > r.device || byIp > r.ip || (r.global && byAll > r.global)) {
    // A blocked scan never ran, so it must not use up the totals shared with other people.
    if (r.window === 'day') await giveBack(taken);
    const resetAt = new Date(w.resetAt).toISOString();
    res.setHeader('Retry-After', String(Math.max(1, Math.ceil((w.resetAt - Date.now()) / 1000))));
    res.setHeader('Cache-Control', 'no-store');
    // Which limit was hit, so the app doesn't tell someone they used scans that other people used.
    const cap = byDevice > r.device ? 'device' : byIp > r.ip ? 'network' : 'server';
    res.status(429).json({ error: 'limit', scope: r.scope, cap, limit: r.device, resetAt });
    return false;
  }
  req.limitTaken = taken;
  return true;
}

/** Gives back the request's count when the failure was on our side (key, credit, model outage). Never throws. */
export async function refund(req) {
  const taken = req.limitTaken;
  if (!taken) return;
  req.limitTaken = null;
  await giveBack(taken);
}

/**
 * Gives back only the device's own count, for a failure the model was paid for. The network and
 * whole-server totals keep it, so a photo or note made to fail on purpose cannot buy unlimited calls.
 */
export async function refundDevice(req) {
  const taken = req.limitTaken;
  if (!taken) return;
  req.limitTaken = null;
  await giveBack({ store: taken.store, keys: taken.keys.slice(0, 1) });
}

/** Undoes one count on each key, in the store that counted it. Never throws. */
async function giveBack({ store, keys }) {
  try {
    if (store === 'upstash') {
      await redis(keys.map((k) => ['DECR', k]));
    } else {
      for (const k of keys) {
        const cur = mem.counts.get(k);
        if (cur && cur.n > 0) cur.n--;
      }
    }
  } catch (e) {
    console.error('refund failed', String(e?.message || e));
  }
}

/* ---------------- Usage totals (what a scan costs) ---------------- */

const USAGE_TTL = 400 * 86400;
const day = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);

/** Adds one model call's token counts to today's totals and writes one log line. Never throws. */
export async function recordUsage({ model, usage = {}, stop, ms, owner }) {
  const u = {
    in: usage.input_tokens || 0,
    out: usage.output_tokens || 0,
    cacheRead: usage.cache_read_input_tokens || 0,
    cacheWrite: usage.cache_creation_input_tokens || 0
  };
  console.log(JSON.stringify({ evt: 'scan_usage', model, ...u, stop, ms, owner: !!owner }));
  const m = String(model || 'unknown').replace(/[^\w.-]/g, '');
  const fields = [['scans', 1], [`${m}:calls`, 1], [`${m}:in`, u.in], [`${m}:out`, u.out], [`${m}:cacheRead`, u.cacheRead], [`${m}:cacheWrite`, u.cacheWrite]];
  const key = `usage:${day()}`;
  try {
    if (redisConfig()) {
      await redis([...fields.map(([f, n]) => ['HINCRBY', key, f, n]), ['EXPIRE', key, USAGE_TTL]]);
    } else {
      const h = mem.hashes.get(key) || {};
      for (const [f, n] of fields) h[f] = (h[f] || 0) + n;
      mem.hashes.set(key, h);
    }
  } catch (e) {
    console.error('usage not recorded', String(e?.message || e));
  }
}

/** Daily usage totals for the last `days` days, newest first. */
export async function readUsage(days) {
  const dates = Array.from({ length: days }, (_, i) => day(Date.now() - i * 86400000));
  let rows;
  if (redisConfig()) {
    const out = await redis(dates.map((d) => ['HGETALL', `usage:${d}`]));
    rows = out.map((flat) => {
      const h = {};
      for (let i = 0; i + 1 < (flat || []).length; i += 2) h[flat[i]] = Number(flat[i + 1]);
      return h;
    });
  } else {
    rows = dates.map((d) => ({ ...(mem.hashes.get(`usage:${d}`) || {}) }));
  }
  return dates.map((date, i) => ({ date, ...rows[i] }));
}
