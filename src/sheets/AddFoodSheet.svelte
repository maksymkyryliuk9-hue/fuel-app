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
  import { db, addItem, unlogItems } from '../lib/store.svelte.js';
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

  /** A message for a failed request. `from` is the view that made it: 'search', 'barcode' or 'photo'. */
  function errorText(e, from = 'photo') {
    const c = e?.code;
    const own = LOOKUP_ERRORS[from];
    if (own && c !== 'limit') return t((c === 'network' ? own.offline : c === 'query_too_short' ? own.short : own[c]) || own.other);
    if (c === 'offline' || c === 'network') return t('add.offline');
    if (c === 'camera_denied') return t('add.cameraDenied');
    if (c === 'not_configured') return t('add.notConfigured');
    if (c === 'bad_key') return t('add.badKey');
    if (c === 'no_credit') return t('add.noCredit');
    if (c === 'access_code') return t('add.needCode');
    if (c === 'limit' && e.data?.scope === 'catalogue') return t('add.limitSearch');
    if (c === 'limit') return t('add.limitScan', { n: e.data?.limit ?? '', time: resetTime(e.data?.resetAt) });
    return t('add.scanError');
  }

  /** When the free scans come back, in local time (the server resets at midnight UTC). */
  function resetTime(at) {
    const d = new Date(at);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleTimeString(db.settings.lang === 'ru' ? 'ru-RU' : 'en-IE', { hour: '2-digit', minute: '2-digit' });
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

    <div class="meals" role="group" aria-label={t('add.meal')}>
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
      <PhotoView {log} {added} {errorText} />
    {:else}
      <QuickView {log} {added} />
    {/if}
  </div>
</Sheet>

<style>
  .body { display: flex; flex-direction: column; gap: 16px; }
  .meals { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; margin: 0 -18px; padding: 0 18px; flex-shrink: 0; }
  .meals::-webkit-scrollbar { display: none; }
  .back { align-self: flex-start; min-height: 44px; display: inline-flex; align-items: center; gap: 8px; margin: -8px 0 -4px -6px; padding: 0 10px 0 6px; border: 0; border-radius: 999px; background: transparent; color: var(--accent); font-family: var(--label); font-size: 0.8125em; font-weight: 600; letter-spacing: 0.05em; text-transform: uppercase; }
</style>
