import { timingSafeEqual } from 'node:crypto';

/** The shared secret, under either accepted variable name. */
export function accessCode() {
  return (process.env.APP_ACCESS_CODE || process.env.APP_ACCESS_KEY || '').trim();
}

/** Optional shared secret: when set, requests must send it in the x-access-code header. */
export function checkAccess(req, res) {
  const expected = accessCode();
  if (!expected) return true;
  const got = String(req.headers['x-access-code'] || '').trim();
  const a = Buffer.from(got);
  const b = Buffer.from(expected);
  if (a.length === b.length && timingSafeEqual(a, b)) return true;
  res.status(401).json({ error: 'access_code' });
  return false;
}

export function method(req, res, allowed) {
  if (req.method === allowed) return true;
  res.setHeader('Allow', allowed);
  res.status(405).json({ error: 'method_not_allowed' });
  return false;
}
