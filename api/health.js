// Configuration check for the server functions. Reports only yes/no, never any value.
import { accessCode, limiterKind, sharedLimitsWorking } from './_shared.js';

export default async function handler(req, res) {
  const key = process.env.ANTHROPIC_API_KEY || '';
  const shared = await sharedLimitsWorking();
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    ok: true,
    anthropicKeySet: key.length > 0,
    anthropicKeyLooksValid: /^sk-ant-[A-Za-z0-9_-]{20,}$/.test(key.trim()),
    anthropicKeyHasWhitespace: key.length > 0 && key !== key.trim(),
    accessCodeSet: accessCode().length > 0,
    // Which store is configured: 'upstash' shares limits across all instances; 'memory' limits each on its own.
    rateLimiter: limiterKind(),
    // True only when Redis has just accepted a write, so a wrong or read-only token shows up here.
    sharedLimitsWorking: shared,
    // Anyone can scan, within the daily limit; the access code is optional and only skips limits.
    publicAccess: true,
    environment: process.env.VERCEL_ENV || 'local'
  });
}
