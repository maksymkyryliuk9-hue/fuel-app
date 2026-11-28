// Configuration check for the server functions. Reports only yes/no, never any value.
import { accessCode } from './_shared.js';

export default function handler(req, res) {
  const key = process.env.ANTHROPIC_API_KEY || '';
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    ok: true,
    anthropicKeySet: key.length > 0,
    anthropicKeyLooksValid: /^sk-ant-[A-Za-z0-9_-]{20,}$/.test(key.trim()),
    anthropicKeyHasWhitespace: key.length > 0 && key !== key.trim(),
    accessCodeSet: accessCode().length > 0,
    environment: process.env.VERCEL_ENV || 'local'
  });
}
