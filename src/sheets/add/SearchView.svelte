<script>
  // One search box over saved meals (instant, on the phone) and a store's catalogue (Open Food Facts).
  // Empty box: all saved meals, then recently used products.
  import Icon from '../../components/Icon.svelte';
  import SavedList from './SavedList.svelte';
  import ProductAmount from './ProductAmount.svelte';
  import { db, logItems, touchSaved } from '../../lib/store.svelte.js';
  import { ui, t, fmt } from '../../lib/ui.svelte.js';
  import { searchCatalogue } from '../../lib/api.js';
  import { searchSaved } from '../../lib/meals.js';
  import { untrack } from 'svelte';
  import { STORES, savedStore, rememberStore } from './stores.js';

  let { meal, log, added, addedMany, errorText } = $props();

  let store = $state(savedStore());
  function pickStore(v) {
    store = v;
    rememberStore(v);
  }
  let q = $state('');
  let cat = $state({ status: 'idle', products: [], broadened: false, error: '' });
  let openCode = $state(null);
  let addedCodes = $state([]);
  let searchTimer;
  let seq = 0;

  $effect(() => {
    const query = q.trim();
    const s = store;
    clearTimeout(searchTimer);
    if (query.length < 2) {
      cat = { status: 'idle', products: [], broadened: false, error: '' };
      return;
    }
    cat = { status: 'busy', products: untrack(() => cat.products), broadened: false, error: '' };
    const my = ++seq;
    searchTimer = setTimeout(async () => {
      try {
        const r = await searchCatalogue(query, s);
        if (my === seq) cat = { status: 'done', products: r.products, broadened: r.broadened, error: '' };
      } catch (e) {
        if (my === seq) cat = { status: 'error', products: [], broadened: false, error: errorText(e) };
      }
    }, 400);
    return () => clearTimeout(searchTimer);
  });

  const typing = $derived(q.trim().length >= 1);
  const savedHits = $derived(searchSaved(db.saved, q));
  const products = $derived(q.trim().length >= 2 ? cat.products : typing ? [] : db.recent);
  const storeLabel = $derived(STORES.find((s) => s.value === store).label);
  const int = (n) => fmt().int(n);

  function logSaved(m) {
    const logged = logItems(ui.date, meal, m.items);
    touchSaved(m.id);
    addedMany(logged);
  }

  function addProduct(p, grams) {
    log({
      name: p.name,
      brand: p.brand,
      store: storeLabel,
      source: 'catalogue',
      product: $state.snapshot(p),
      base: p.per100,
      baseQty: 100,
      qty: grams,
      unit: p.liquid ? 'ml' : 'g'
    });
    addedCodes = [...addedCodes, p.code];
    openCode = null;
    // Keep focus on the product row that was just added instead of losing it with the collapsed panel.
    requestAnimationFrame(() => document.querySelector(`[data-code="${p.code}"]`)?.focus());
    added(false);
  }
</script>

<div class="stores" role="group" aria-label={t('add.catalogue')}>
  {#each STORES as s (s.value)}
    <button class="chip" aria-pressed={store === s.value} onclick={() => pickStore(s.value)}>{s.label}</button>
  {/each}
</div>
<label class="search">
  <Icon name="search" size={18} />
  <span class="sr-only">{t('add.searchAllPh', { store: storeLabel })}</span>
  <input data-autofocus type="search" enterkeyhint="search" autocomplete="off" placeholder={t('add.searchAllPh', { store: storeLabel })} bind:value={q} />
</label>

{#if savedHits.length}
  <section class="block" aria-label={t('add.saved')}>
    <span class="tiny">{t('add.saved')}</span>
    <SavedList list={savedHits} deletable onlog={logSaved} />
  </section>
{/if}

<p class="status" aria-live="polite">
  {#if cat.status === 'busy'}{t('add.searching')}{:else if cat.status === 'error'}<span class="err">{cat.error}</span>{:else if cat.status === 'done' && !cat.products.length && !savedHits.length}{t('add.noMatches')}{:else if !typing && db.recent.length}<span class="tiny">{t('add.recent')}</span>{/if}
</p>

<div class="products">
  {#each products as p (p.code)}
    {@const isAdded = addedCodes.includes(p.code)}
    <div class="product" class:added={isAdded}>
      <button class="prow" data-code={p.code} aria-expanded={openCode === p.code} onclick={() => (openCode = openCode === p.code ? null : p.code)}>
        <span class="pinfo">
          <span class="label pname">{p.name}</span>
          <span class="psub">{[p.brand, p.quantity].filter(Boolean).join(' · ')}</span>
          <span class="psub"><b class="acc">{int(p.per100.kcal)} {t('common.kcal')}</b> {t('add.per100')} · {t('macro.short', { p: fmt().one(p.per100.p), c: fmt().one(p.per100.c), f: fmt().one(p.per100.f) })}</span>
        </span>
        <span class="padd" aria-hidden="true">{#if isAdded}<Icon name="check" size={18} stroke={2.8} />{:else}<Icon name="plus" size={18} stroke={2.6} />{/if}</span>
      </button>
      {#if openCode === p.code}
        <div class="amt"><ProductAmount product={p} onadd={(g) => addProduct(p, g)} /></div>
      {/if}
    </div>
  {/each}
</div>
{#if q.trim().length >= 2 && cat.status === 'done'}
  <p class="note">{cat.broadened ? t('add.broadened', { store: storeLabel }) + ' ' : ''}{t('add.source', { store: storeLabel })}</p>
{/if}

<style>
  .stores { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; margin: 0 -18px; padding: 0 18px; flex-shrink: 0; }
  .stores::-webkit-scrollbar { display: none; }
  .search { display: flex; align-items: center; gap: 10px; background: var(--card); border: 1px solid var(--line); border-radius: 999px; padding: 0 16px; min-height: 48px; color: var(--muted); transition: border-color var(--quick), box-shadow var(--quick); }
  .search:focus-within { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
  .search input { flex: 1; min-width: 0; background: transparent; border: 0; outline: none; font-size: 1em; color: var(--text); }
  .block { display: flex; flex-direction: column; gap: 8px; }
  .status { margin: 0; min-height: 1.2em; text-align: center; font-size: 0.875em; font-weight: 700; color: var(--muted); }
  .err { color: var(--warn-text); }
  .products { display: flex; flex-direction: column; gap: 8px; }
  .product { background: var(--card); border: 1px solid var(--line); border-radius: 20px; overflow: hidden; transition: border-color 0.3s; }
  .product.added { border-color: var(--accent-a50); }
  .prow { width: 100%; display: flex; align-items: center; gap: 12px; padding: 12px 12px 12px 16px; border: 0; background: transparent; text-align: left; }
  .pinfo { flex: 1; display: flex; flex-direction: column; gap: 3px; min-width: 0; }
  .pname { font-size: 1em; font-weight: 600; text-transform: uppercase; line-height: 1.15; }
  .psub { font-size: 0.75em; color: var(--muted); }
  .padd { width: 44px; height: 44px; border-radius: 22px; border: 1px solid var(--line-2); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .product.added .padd { background: var(--accent); color: var(--accent-ink); border-color: var(--accent); }
  .amt { padding: 0 16px 16px; }
  .acc { color: var(--accent); }
</style>
