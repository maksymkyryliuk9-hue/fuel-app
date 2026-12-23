<script>
  // Log food. Opens on the hub (Search · Barcode · Photo · Quick add, repeats, saved meals, weigh-in);
  // each way in is its own view with a way back. The meal chips apply to every view.
  import { tick, untrack } from 'svelte';
  import Sheet from '../components/Sheet.svelte';
  import Icon from '../components/Icon.svelte';
  import Hub from './add/Hub.svelte';
  import SearchView from './add/SearchView.svelte';
  import BarcodeView from './add/BarcodeView.svelte';
  import PhotoView from './add/PhotoView.svelte';
  import QuickView from './add/QuickView.svelte';
  import { addItem, unlogItems } from '../lib/store.svelte.js';
  import { ui, t, fmt, toast, closeSheet } from '../lib/ui.svelte.js';
  import { mealFor, nowHM, fromIso } from '../lib/dates.js';
  import { tapFeedback } from '../lib/native.js';

  let { opts } = $props();
  const o = untrack(() => opts);
  const VIEWS = ['hub', 'search', 'barcode', 'photo', 'quick'];
  let view = $state(VIEWS.includes(o.view) ? o.view : 'hub');
  let meal = $state(o.meal || mealFor());
  const MEALS = ['breakfast', 'lunch', 'snack', 'dinner'];
  let body = $state();
  let viewOpts = $state({});

  // Any day but today is named in the header and in the messages, so food doesn't land on it unnoticed.
  const day = $derived(ui.date === ui.today ? '' : fmt().date(fromIso(ui.date), { weekday: 'short', day: 'numeric', month: 'short' }));
  const eyebrow = $derived([view === 'hub' ? '' : t('add.title'), day].filter(Boolean).join(' · '));

  // What went wrong in a food lookup, by the view that asked.
  const LOOKUP_ERRORS = {
    search: { offline: 'add.searchOffline', timeout: 'add.searchTimeout', short: 'add.searchShort', other: 'add.searchDown' },
    barcode: { offline: 'bc.offline', timeout: 'bc.timeout', other: 'bc.down' }
  };

  /** A message for a failed lookup. `from` is the view that made it: 'search' or 'barcode'. */
  function errorText(e, from) {
    const c = e?.code;
    const own = LOOKUP_ERRORS[from];
    if (c === 'limit') return t('add.limitSearch');
    return t((c === 'network' ? own.offline : c === 'query_too_short' ? own.short : own[c]) || own.other);
  }

  function log(entry) {
    addItem(ui.date, { meal, time: ui.date === ui.today ? nowHM() : '12:00', ...entry });
  }

  /** Confirm one food was logged; `close` ends the sheet (photo, quick add), otherwise keep adding. */
  function added(close) {
    tapFeedback();
    toast(day ? t('add.addedToDay', { meal: t('meal.' + meal), date: day }) : t('add.addedToLog', { meal: t('meal.' + meal) }));
    if (close) closeSheet();
  }

  /** Several foods at once (saved meal, repeat of yesterday): confirm and close. `logged` is what logItems returned. */
  function addedMany(logged) {
    const vars = { items: t('pl.items', { n: logged.ids.length }), meal: t('meal.' + meal) };
    tapFeedback();
    toast(day ? t('add.addedManyDay', { ...vars, date: day }) : t('add.addedMany', vars), { undo: () => unlogItems(logged) });
    closeSheet();
  }

  // The four meals can be wider than a narrow phone: bring the chosen one into view.
  let mealsRow = $state();
  $effect(() => {
    const chip = mealsRow?.children[MEALS.indexOf(meal)];
    if (chip) mealsRow.scrollLeft = chip.offsetLeft + chip.offsetWidth / 2 - mealsRow.clientWidth / 2;
  });

  async function go(v, opts = {}) {
    viewOpts = opts;
    view = v;
    await tick();
    const f = body?.querySelector('[data-autofocus]') || body?.querySelector('.back');
    f?.focus({ preventScroll: true });
  }
</script>

<Sheet label={t('add.title')} {eyebrow} title={view === 'hub' ? t('add.title') : t('add.view.' + view)} tall>
  <div class="body" bind:this={body}>
    {#if view !== 'hub'}
      <button class="back" onclick={() => go('hub')}><Icon name="back" size={16} stroke={2.4} />{t('add.allWays')}</button>
    {/if}

    <div class="meals" role="group" bind:this={mealsRow} aria-label={t('add.meal')}>
      {#each MEALS as k (k)}
        <button class="chip" aria-pressed={meal === k} onclick={() => (meal = k)}>{t('meal.' + k)}</button>
      {/each}
    </div>

    {#if view === 'hub'}
      <Hub {meal} {go} {addedMany} />
    {:else if view === 'search'}
      <SearchView {meal} {log} {added} {addedMany} {errorText} allSaved={viewOpts.allSaved} />
    {:else if view === 'barcode'}
      <BarcodeView {log} {added} {go} {errorText} />
    {:else if view === 'photo'}
      <PhotoView {log} {added} />
    {:else}
      <QuickView {log} {added} />
    {/if}
  </div>
</Sheet>

<style>
  .body { display: flex; flex-direction: column; gap: 16px; }
  .meals { position: relative; display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; margin: 0 -18px; padding: 0 18px; flex-shrink: 0; }
  .meals::-webkit-scrollbar { display: none; }
  .back { align-self: flex-start; min-height: 44px; display: inline-flex; align-items: center; gap: 8px; margin: -8px 0 -4px -6px; padding: 0 10px 0 6px; border: 0; border-radius: 999px; background: transparent; color: var(--accent); font-family: var(--label); font-size: 0.8125em; font-weight: 600; letter-spacing: 0.05em; text-transform: uppercase; }
</style>
