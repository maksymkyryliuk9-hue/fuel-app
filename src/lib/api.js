// Calls to the app's own server functions (/api/*). The access code, when set, travels in a header.
import { db } from './store.svelte.js';

export class ApiError extends Error {
  constructor(code, status) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

async function call(path, { method = 'GET', body, timeout = 45000 } = {}) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new ApiError('offline', 0);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(path, {
      method,
      signal: ctrl.signal,
      headers: {
        ...(body ? { 'content-type': 'application/json' } : {}),
        ...(db.settings.accessCode ? { 'x-access-code': db.settings.accessCode } : {})
      },
      body: body ? JSON.stringify(body) : undefined
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(data.error || 'server_error', res.status);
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
  return call('/api/analyze', { method: 'POST', body: { image: imageBase64, lang, ...extra }, timeout: 90000 });
}

export function searchCatalogue(q, store) {
  const u = new URLSearchParams({ q, store });
  return call('/api/catalogue?' + u.toString(), { timeout: 20000 });
}
