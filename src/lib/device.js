// Anonymous ID for this install, sent with server calls so free limits apply per device.
// Not tied to any person, and kept out of backups so two phones never share one.
const KEY = 'fuel.device';
let cached = '';

function make() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  const b = new Uint8Array(16);
  globalThis.crypto?.getRandomValues ? crypto.getRandomValues(b) : b.forEach((_, i) => (b[i] = Math.floor(Math.random() * 256)));
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

export function deviceId() {
  if (cached) return cached;
  try {
    cached = localStorage.getItem(KEY) || '';
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(cached)) {
      cached = make();
      localStorage.setItem(KEY, cached);
    }
  } catch {
    cached ||= make();
  }
  return cached;
}
