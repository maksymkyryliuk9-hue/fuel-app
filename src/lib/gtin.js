// Barcode numbers on food packs (GTIN: EAN-8, UPC-A, EAN-13, GTIN-14), shared by the app and the
// server so both agree on what a valid code is. UPC-A is padded to EAN-13, which is how
// Open Food Facts stores most products.

/** True when the last digit is the correct GS1 check digit for the rest. */
export function checkDigitOk(code) {
  const d = code.split('').map(Number);
  const last = d.pop();
  let sum = 0;
  for (let i = d.length - 1, w = 3; i >= 0; i--, w = 4 - w) sum += d[i] * w;
  return (10 - (sum % 10)) % 10 === last;
}

/** Expand an 8-digit UPC-E code to its 12-digit UPC-A form, or '' if it is not UPC-E. */
export function expandUpcE(code) {
  if (!/^[01]\d{7}$/.test(code)) return '';
  const [n, a, b, c, d, e, f, check] = code;
  let body;
  if (f <= '2') body = a + b + f + '0000' + c + d + e;
  else if (f === '3') body = a + b + c + '00000' + d + e;
  else if (f === '4') body = a + b + c + d + '00000' + e;
  else body = a + b + c + d + e + '0000' + f;
  return n + body + check;
}

/**
 * Clean a scanned or typed code. Returns the code to look up, or '' when it is not a valid GTIN.
 * `format` is the scanner's format name when known ('upc_e' needs expanding first).
 */
export function normaliseGtin(raw, format = '') {
  let code = String(raw ?? '').replace(/[\s-]/g, '');
  if (!/^\d+$/.test(code)) return '';
  // A typed 8-digit code may be UPC-E rather than EAN-8; the check digit tells them apart.
  if (code.length === 8 && (format === 'upc_e' || !checkDigitOk(code))) code = expandUpcE(code) || code;
  if (code.length === 14 && code.startsWith('0')) code = code.slice(1);
  if (![8, 12, 13, 14].includes(code.length) || !checkDigitOk(code)) return '';
  return code.length === 12 ? '0' + code : code;
}
