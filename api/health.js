// Configuration check for the server functions. Reports only yes/no, never any value.
export default function handler(req, res) {
  const key = process.env.ANTHROPIC_API_KEY || '';
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    ok: true,
    anthropicKeySet: key.length > 0,
    anthropicKeyLooksValid: /^sk-ant-[A-Za-z0-9_-]{20,}$/.test(key.trim()),
    anthropicKeyHasWhitespace: key.length > 0 && key !== key.trim(),
    accessCodeSet: !!process.env.APP_ACCESS_CODE,
    // Names only (never values) of variables that look like an access code, to catch a misspelt name.
    accessLikeNames: Object.keys(process.env).filter((k) => /access|code/i.test(k) && !/^(VERCEL|NODE|npm_|AWS_)/i.test(k)).map((k) => JSON.stringify(k)),
    environment: process.env.VERCEL_ENV || 'local'
  });
}
