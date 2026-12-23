<script>
  // One search box over recent products and saved meals (instant, on the phone) and a store's catalogue
  // (Open Food Facts). Empty box: recent products, then a few saved meals.
  import Icon from '../../components/Icon.svelte';
  import SavedList from './SavedList.svelte';
  import ProductAmount from './ProductAmount.svelte';
  import { db, logItems, touchSaved } from '../../lib/store.svelte.js';
  import { ui, t, fmt } from '../../lib/ui.svelte.js';
  import { searchCatalogue } from '../../lib/api.js';
  import { searchSaved } from '../../lib/meals.js';
  import { searchRecent, productOnly } from '../../lib/recent.js';
  import { onDestroy, untrack } from 'svelte';
  import { STORES, savedStore, rememberStore } from './stores.js';

  // `allSaved`: opened from "All saved meals", so those come first and in full.
  let { meal, log, added, addedMany, errorText, allSaved = false } = $props();
  const FEW_SAVED = 3;
  const savedFirst = untrack(() => allSaved);

  let store = $state(savedStore());
  function pickStore(v) {
    store = v;
    openCode = null;
    rememberStore(v);
  }
  let q = $state('');
  const NONE = { status: 'idle', products: [], broadened: false, error: '', canRetry: false, store: '' };
  let cat = $state(NONE);
  let openCode = $state(null);
  let addedCodes = $state([]);
  let showAllSaved = $state(savedFirst);
  let searchTimer;
  let closeTimer;
  let inFlight = '';
  let seq = 0; // bumped whenever the box or the shop changes, so a late answer to an earlier search is dropped

  $effect(() => {
    const query = q.trim();
    const s = store;
    seq++;
    inFlight = '';
    clearTimeout(searchTimer);
    if (query.length < 2) {
      cat = NONE;
      return;
    }
    // While the words change, the last results stay up; another shop's products never do.
    const old = untrack(() => cat);
    cat = { ...NONE, status: 'busy', products: old.store === s ? old.products : [], store: s };
    searchTimer = setTimeout(() => run(query, s), 400);
  });
  onDestroy(() => {
    seq++;
    clearTimeout(searchTimer);
    clearTimeout(closeTimer);
  });

  async function run(query, s) {
    clearTimeout(searchTimer);
    const my = ++seq;
    inFlight = query;
    cat = { ...NONE, status: 'busy', products: cat.products, store: s };
    try {
      const r = await searchCatalogue(query, s);
      if (my !== seq) return;
      const label = STORES.find((x) => x.value === s).label;
      cat = { ...NONE, status: 'done', products: r.products.map((p) => ({ ...p, store: label })), broadened: r.broadened, store: s };
    } catch (e) {
      if (my !== seq) return;
      cat = { ...NONE, status: 'error', error: errorText(e, 'search'), canRetry: e?.code !== 'query_too_short', store: s };
    }
    inFlight = '';
  }

  /** Enter, or "Try again": search now, unless this very search is already running or answered. */
  function searchNow(e) {
    e?.preventDefault();
    const query = q.trim();
    if (query.length < 2) {
      if (query) cat = { ...NONE, status: 'error', error: errorText({ code: 'query_too_short' }, 'search') };
      return;
    }
    if (inFlight !== query && cat.status !== 'done') run(query, store);
  }

  const typing = $derived(q.trim().length >= 1);
  const allHits = $derived(searchSaved(db.saved, q));
  const savedHits = $derived(showAllSaved ? allHits : allHits.slice(0, FEW_SAVED));
  // Taken when the words change, not while adding, so a product doesn't jump to the top under the finger.
  const recentHits = $derived.by(() => {
    const query = q;
    return untrack(() => searchRecent($state.snapshot(db.recent), query));
  });
  const storeHits = $derived(cat.products.filter((p) => !recentHits.some((r) => r.code === p.code)));
  const found = $derived(recentHits.length + storeHits.length);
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
      ...(p.store ? { store: p.store } : {}), // where it was found, not the shop picked now
      source: 'catalogue',
      product: productOnly($state.snapshot(p)),
      base: $state.snapshot(p.per100),
      baseQty: 100,
      qty: grams,
      unit: p.liquid ? 'ml' : 'g'
    });
    addedCodes = [...addedCodes, p.code];
    // Keep focus on the product row, and fold the panel only once a double tap can no longer land on what's below it.
    requestAnimationFrame(() => document.querySelector(`[data-code="${p.code}"]`)?.focus({ preventScroll: true }));
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => openCode === p.code && (openCode = null), 1000);
    added(false);
  }
</script>

{#snippet productRow(p)}
  {@const isAdded = addedCodes.includes(p.code)}
  <div class="product" class:added={isAdded}>
    <button class="prow" data-code={p.code} aria-expanded={openCode === p.code} onclick={() => (openCode = openCode === p.code ? null : p.code)}>
      <span class="pinfo">
        <span class="label pname">{p.name}</span>
        <span class="psub">{[p.brand, p.quantity].filter(Boolean).join(' · ')}</span>
        <span class="psub"><b class="acc">{int(p.per100.kcal)} {t('common.kcal')}</b> {t(p.liquid ? 'add.per100ml' : 'add.per100')} · {t('macro.short', { p: fmt().one(p.per100.p), c: fmt().one(p.per100.c), f: fmt().one(p.per100.f) })}</span>
      </span>
      <span class="padd" aria-hidden="true">{#if isAdded}<Icon name="check" size={18} stroke={2.8} />{:else}<Icon name="plus" size={18} stroke={2.6} />{/if}</span>
    </button>
    {#if openCode === p.code}
      <div class="amt"><ProductAmount product={p} added={isAdded} onadd={(g) => addProduct(p, g)} /></div>
    {/if}
  </div>
{/snippet}

{#snippet savedMeals()}
  {#if allHits.length}
    <section class="block" aria-label={t('add.saved')}>
      <span class="tiny">{t('add.saved')}</span>
      <SavedList list={savedHits} deletable onlog={logSaved} />
      {#if allHits.length > savedHits.length}
        <button class="btn" onclick={() => (showAllSaved = true)}>{t('add.savedShowAll', { n: allHits.length })}</button>
      {/if}
    </section>
  {/if}
{/snippet}

<div class="stores" role="group" aria-label={t('add.catalogue')}>
  {#each STORES as s (s.value)}
    <button class="chip" aria-pressed={store === s.value} onclick={() => pickStore(s.value)}>{s.label}</button>
  {/each}
</div>
<form class="search" onsubmit={searchNow}>
  <Icon name="search" size={18} />
  <label class="sr-only" for="food-search">{t('add.searchAllPh', { store: storeLabel })}</label>
  <input id="food-search" data-autofocus type="search" enterkeyhint="search" autocomplete="off" placeholder={t('add.searchAllPh', { store: storeLabel })} bind:value={q} />
</form>

<div class="state" class:sr-only={cat.status === 'idle'}>
  <p class="status" aria-live="polite">
    {#if cat.status === 'busy'}{t('add.searching')}{:else if cat.status === 'error'}<span class="err">{cat.error}</span>{:else if cat.status === 'done'}{found ? t('pl.products', { n: found }) : t(allHits.length ? 'add.noResults' : 'add.noMatches')}{/if}
  </p>
  {#if cat.canRetry}<button class="btn" onclick={searchNow}>{t('common.retry')}</button>{/if}
</div>

{#if savedFirst && !typing}{@render savedMeals()}{/if}
{#if recentHits.length}
  <section class="block" aria-label={t('add.recent')}>
    <span class="tiny">{t('add.recent')}</span>
    {#each recentHits as p (p.code)}{@render productRow(p)}{/each}
  </section>
{/if}
{#if !savedFirst || typing}{@render savedMeals()}{/if}

{#if storeHits.length}
  <section class="block" aria-label={storeLabel}>
    <span class="tiny">{storeLabel}</span>
    {#each storeHits as p (p.code)}{@render productRow(p)}{/each}
  </section>
{/if}
{#if cat.status === 'done'}
  <p class="note">{cat.broadened ? t('add.broadened', { store: storeLabel }) + ' ' : ''}{t('add.source', { store: storeLabel })}</p>
{/if}

<style>
  .stores { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; margin: 0 -18px; padding: 0 18px; flex-shrink: 0; }
  .stores::-webkit-scrollbar { display: none; }
  .search { display: flex; align-items: center; gap: 10px; background: var(--card); border: 1px solid var(--line); border-radius: 999px; padding: 0 16px; min-height: 48px; color: var(--muted); transition: border-color var(--quick), box-shadow var(--quick); }
  .search:focus-within { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
  .search input { flex: 1; min-width: 0; background: transparent; border: 0; outline: none; font-size: 1em; color: var(--text); }
  .block { display: flex; flex-direction: column; gap: 8px; }
  .state { display: flex; flex-direction: column; gap: 10px; }
  .status { margin: 0; min-height: 1.2em; text-align: center; font-size: 0.875em; font-weight: 700; color: var(--muted); }
  .err { color: var(--warn-text); }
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
