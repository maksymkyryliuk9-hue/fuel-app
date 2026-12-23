// Numbers as people type them: comma or dot for decimals, spaces, commas or dots between thousands.

const GROUPED = /^[1-9]\d{0,2}(?:([ .,])\d{3})(?:\1\d{3})*$/;

/**
 * Read a typed number. Returns NaN unless the whole text is one number (no minus signs, no letters).
 * One separator followed by three digits ("8,000") is a thousands separator in a `whole` field and a
 * decimal point everywhere else, because "1,5" and "1,255" have to mean the same kind of thing there.
 */
export function parseNum(text, { whole = false } = {}) {
  const s = String(text ?? '').trim().replace(/[\s\u00a0\u2009\u202f]/g, ' ');
  if (!/^[\d ]*[\d.,][\d .,]*$/.test(s) || !/\d/.test(s)) return NaN;
  const seps = s.match(/[.,]/g) || [];
  const kinds = new Set(s.match(/[ .,]/g) || []);
  if (GROUPED.test(s) && kinds.size === 1 && (whole || kinds.has(' ') || seps.length > 1)) return Number(s.replace(/[ .,]/g, ''));
  // Otherwise the last comma or dot is the decimal point, and what stands before it is plain or grouped.
  const at = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
  const int = at < 0 ? s : s.slice(0, at);
  const frac = at < 0 ? '' : s.slice(at + 1);
  if (!/^\d*$/.test(frac)) return NaN;
  if (!/^\d*$/.test(int) && (!GROUPED.test(int) || int.includes(s[at]))) return NaN;
  return Number(`${int.replace(/[ .,]/g, '') || 0}.${frac || 0}`);
}

export function roundDp(v, dp) {
  return Number(v.toFixed(dp));
}

/** A number as editable text: no thousands separators, no needless zeros, the language's decimal mark. */
export function toInput(v, dp, lang) {
  const s = String(roundDp(v, dp));
  return lang === 'ru' ? s.replace('.', ',') : s;
}

/** What + or − leads to: the next multiple of `step`, or exactly `big` further when that is given. */
export function stepBy(v, dir, step, big) {
  if (big) return roundDp(v + dir * big, 4);
  const n = v / step;
  return roundDp((dir > 0 ? Math.floor(n + 1e-9) + 1 : Math.ceil(n - 1e-9) - 1) * step, 4);
}

/** onfocus handler: select everything, so typing replaces the number. Safari drops the selection on the tap that gave focus, hence the second go. */
export function selectOnFocus(e) {
  const el = e.currentTarget;
  const { value } = el;
  el.select();
  // Not once typing has begun, or the first digit would be replaced by the second.
  requestAnimationFrame(() => document.activeElement === el && el.value === value && el.select());
}
