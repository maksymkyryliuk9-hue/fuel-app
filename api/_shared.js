import { timingSafeEqual } from 'node:crypto';

/** Optional shared secret: when APP_ACCESS_CODE is set, requests must send it in x-access-code. */
export function checkAccess(req, res) {
  const expected = process.env.APP_ACCESS_CODE;
  if (!expected) return true;
  const got = String(req.headers['x-access-code'] || '');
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
