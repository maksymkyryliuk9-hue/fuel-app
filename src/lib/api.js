// Calls to the app's own server functions (/api/*). The access code, when set, travels in a header.
// The web app calls its own origin. The native app is served from capacitor://localhost, so its
// build sets VITE_API_BASE to the deployed URL (e.g. https://fuel.example.app).
import { db } from './store.svelte.js';
import { deviceId } from './device.js';

const BASE = String(import.meta.env.VITE_API_BASE || '').replace(/\/+$/, '');

export class ApiError extends Error {
  constructor(code, status, data = {}) {
    super(code);
    this.code = code;
    this.status = status;
    this.data = data;
  }
}

async function call(path, { method = 'GET', body, timeout = 45000 } = {}) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new ApiError('offline', 0);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(BASE + path, {
      method,
      signal: ctrl.signal,
      headers: {
        ...(body ? { 'content-type': 'application/json' } : {}),
        'x-device-id': deviceId(),
        ...(db.settings.accessCode ? { 'x-access-code': db.settings.accessCode } : {})
      },
      body: body ? JSON.stringify(body) : undefined
    });
    const data = await res.json().catch(() => ({}));
    // Vercel's own limits answer with a page, not JSON: 504 when the function ran out of time,
    // 413 when the request was too large.
    if (!res.ok) throw new ApiError(data.error || { 504: 'timeout', 413: 'bad_image' }[res.status] || 'server_error', res.status, data);
    return data;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(e?.name === 'AbortError' ? 'timeout' : 'network', 0);
  } finally {
    clearTimeout(timer);
  }
}

/** extra: { store, recent } for store-aware estimates, plus { clarify, previous } when the user corrects one. */
export function analyzePhoto(imageBase64, lang, extra = {}) {
  return call('/api/analyze', { method: 'POST', body: { image: imageBase64, lang, ...extra }, timeout: 70000 });
}

export function searchCatalogue(q, store) {
  const u = new URLSearchParams({ q, store });
  return call('/api/catalogue?' + u.toString(), { timeout: 20000 });
}

export function lookupBarcode(code) {
  return call('/api/catalogue?' + new URLSearchParams({ barcode: code }).toString(), { timeout: 15000 });
}
