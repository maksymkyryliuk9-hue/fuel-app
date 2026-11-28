// Configuration check for the server functions. Reports only yes/no, never any value.
export default function handler(req, res) {
  const key = process.env.ANTHROPIC_API_KEY || '';
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    ok: true,
    anthropicKeySet: key.length > 0,
    anthropicKeyLooksValid: /^sk-ant-[A-Za-z0-9_-]{20,}$/.test(key.trim()),
    anthropicKeyHasWhitespace: key.length > 0 && key !== key.trim(),
    // Type and length only, to spot a pasted login token or a truncated key. Never the key itself.
    anthropicKeyKind: /^sk-ant-api/.test(key.trim()) ? 'api' : /^sk-ant-admin/.test(key.trim()) ? 'admin' : /^sk-ant-oat/.test(key.trim()) ? 'oauth-token' : key ? 'other' : 'none',
    anthropicKeyLength: key.trim().length,
    accessCodeSet: !!process.env.APP_ACCESS_CODE,
    environment: process.env.VERCEL_ENV || 'local'
  });
}
