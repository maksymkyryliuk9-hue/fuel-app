// Shops the catalogue search and photo scans know about. The last one picked is kept in db.settings.store.
import { db } from '../../lib/store.svelte.js';

export const STORES = [
  { value: 'lidl', label: 'Lidl IE' },
  { value: 'tesco', label: 'Tesco IE' },
  { value: 'dunnes', label: 'Dunnes' },
  { value: 'aldi', label: 'Aldi IE' },
  { value: 'supervalu', label: 'SuperValu' }
];

/** The remembered shop, or Lidl when none (or an unknown one) is saved. */
export function savedStore() {
  return STORES.some((s) => s.value === db.settings.store) ? db.settings.store : 'lidl';
}

export function rememberStore(v) {
  db.settings.store = v;
}
