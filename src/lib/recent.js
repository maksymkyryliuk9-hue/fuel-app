// Recently used products, newest first. Each entry is the product itself plus where it came from (`store`)
// and how much of it was logged last time (`last`), so logging it again takes one tap.

const MAX_RECENT = 12;

/** The recent list after logging `item`; unchanged when the item isn't a store product. */
export function rememberRecent(recent, item) {
  const p = item.product;
  if (!p?.code) return recent;
  const old = recent.find((r) => r.code === p.code);
  const store = item.store || old?.store; // a barcode scan doesn't know the shop; keep the one we knew
  const last = item.qty > 0 ? { qty: item.qty, unit: item.unit || 'g' } : old?.last;
  const entry = { ...p, ...(store ? { store } : {}), ...(last ? { last } : {}) };
  return [entry, ...recent.filter((r) => r.code !== p.code)].slice(0, MAX_RECENT);
}

/** The amount logged last time, if it was measured the way this product is (g or ml). Older entries have none. */
export function lastAmount(recent, product) {
  const last = recent.find((r) => r.code === product.code)?.last;
  return last && last.unit === (product.liquid ? 'ml' : 'g') ? last.qty : null;
}

/** Just the product, without what the recent list or a search added to it. */
export function productOnly({ store, last, ...product }) {
  return product;
}

/** Recent products whose name or brand contains every word typed, in any order. */
export function searchRecent(recent, query) {
  const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return recent.filter((p) => {
    const text = `${p.name} ${p.brand || ''}`.toLocaleLowerCase();
    return words.every((w) => text.includes(w));
  });
}
