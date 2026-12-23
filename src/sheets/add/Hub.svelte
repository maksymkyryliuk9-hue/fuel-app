<script>
  // The add hub: four ways in, one-tap repeats of yesterday and saved meals, and a weigh-in shortcut.
  import Icon from '../../components/Icon.svelte';
  import SavedList from './SavedList.svelte';
  import { db, logItems, touchSaved } from '../../lib/store.svelte.js';
  import { ui, t, fmt, openSheet } from '../../lib/ui.svelte.js';
  import { yesterdaysMeal, mealTotals, alreadyLogged } from '../../lib/meals.js';
  import { fromIso, addDays } from '../../lib/dates.js';

  let { meal, go, addedMany } = $props();
  const int = (n) => fmt().int(n);

  const TILES = [
    { view: 'search', icon: 'search' },
    { view: 'barcode', icon: 'barcode' },
    { view: 'photo', icon: 'camera' },
    { view: 'quick', icon: 'edit' }
  ];

  const yday = $derived(yesterdaysMeal(db.days, ui.date, meal));
  // Offered only until those foods are in this meal, so a second tap can't log them twice.
  const canRepeat = $derived(yday.length > 0 && !alreadyLogged((db.days[ui.date] || []).filter((x) => x.meal === meal), yday));
  // "Yesterday" is only true for today; on a past day the button names the day the foods come from.
  const repeatLabel = $derived(
    ui.date === ui.today
      ? t('add.repeat', { meal: t('meal.' + meal) })
      : t('add.repeatFrom', { meal: t('meal.' + meal), date: fmt().date(fromIso(addDays(ui.date, -1)), { weekday: 'short', day: 'numeric', month: 'short' }) })
  );
  const ytot = $derived(mealTotals(yday));
  const saved = $derived(db.saved.slice(0, 5));
  const lastW = $derived(db.weights[db.weights.length - 1]);

  function repeat() {
    addedMany(logItems(ui.date, meal, yday));
  }

  function logSaved(m) {
    const logged = logItems(ui.date, meal, m.items);
    touchSaved(m.id);
    addedMany(logged);
  }
</script>

<div class="tiles">
  {#each TILES as tile, i (tile.view)}
    <button class="tile" data-autofocus={i === 0 ? true : undefined} onclick={() => go(tile.view)}>
      <span class="ti" aria-hidden="true"><Icon name={tile.icon} size={22} stroke={2} /></span>
      <span class="label tl">{t('add.tile.' + tile.view)}</span>
      <span class="ts">{t('add.tile.' + tile.view + 'Sub')}</span>
    </button>
  {/each}
</div>

{#if canRepeat}
  <button class="wide repeat" onclick={repeat}>
    <span class="wi" aria-hidden="true"><Icon name="repeat" size={18} /></span>
    <span class="wt">
      <span class="label wl">{repeatLabel}</span>
      <span class="ws">{t('add.mealSum', { items: t('pl.items', { n: yday.length }), kcal: int(ytot.kcal), p: int(ytot.p) })}</span>
    </span>
    <span class="wgo" aria-hidden="true"><Icon name="plus" size={18} stroke={2.6} /></span>
  </button>
{/if}

<section class="block" aria-label={t('add.saved')}>
  <div class="between head">
    <h3 class="tiny">{t('add.saved')}</h3>
    {#if db.saved.length}<button class="link" aria-label="{t('add.savedManage')}: {t('add.saved')}" onclick={() => openSheet('savedMeals', { meal })}>{t('add.savedManage')}</button>{/if}
  </div>
  {#if saved.length}
    <SavedList list={saved} onlog={logSaved} />
    {#if db.saved.length > saved.length}<button class="link all" onclick={() => go('search', { allSaved: true })}>{t('add.savedAll')} · {db.saved.length}</button>{/if}
  {:else}
    <p class="note empty"><Icon name="bookmark" size={16} />{t('add.savedEmpty')}</p>
  {/if}
</section>

<button class="wide weigh" onclick={() => openSheet('weigh', { date: ui.date })}>
  <span class="wi" aria-hidden="true"><Icon name="scale" size={18} /></span>
  <span class="wt">
    <span class="label wl">{t('add.logWeighIn')}</span>
    <span class="ws">{lastW ? t('add.lastWeighIn', { kg: fmt().one(lastW.kg), date: fmt().date(fromIso(lastW.date), { day: 'numeric', month: 'short' }) }) : t('add.noWeighIn')}</span>
  </span>
  <span class="wgo muted" aria-hidden="true"><Icon name="chevR" size={18} /></span>
</button>

<style>
  .tiles { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .tile { min-height: 112px; display: flex; flex-direction: column; align-items: flex-start; justify-content: flex-start; gap: 4px; padding: 14px; border-radius: 22px; border: 1px solid var(--line); background: var(--card); text-align: left; transition: border-color 0.2s, transform 0.15s; }
  .tile:active { transform: scale(0.98); border-color: var(--accent); }
  .ti { width: 40px; height: 40px; border-radius: 20px; background: var(--accent); color: var(--accent-ink); display: inline-flex; align-items: center; justify-content: center; margin-bottom: 10px; }
  .tl { font-size: 1.0625em; font-weight: 700; text-transform: uppercase; letter-spacing: 0.03em; line-height: 1.1; }
  .ts { font-size: 0.75em; color: var(--muted); line-height: 1.3; }
  .wide { width: 100%; min-height: 64px; display: flex; align-items: center; gap: 12px; padding: 10px 8px 10px 14px; border-radius: 20px; border: 1px solid var(--line); background: var(--card); text-align: left; }
  .repeat { border-color: rgba(200, 245, 60, 0.45); }
  .wi { width: 36px; height: 36px; border-radius: 18px; background: var(--bg); color: var(--accent); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .wt { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
  .wl { font-size: 1em; font-weight: 600; line-height: 1.2; }
  .ws { font-size: 0.75em; color: var(--muted); }
  .wgo { width: 44px; height: 44px; border-radius: 22px; border: 1px solid var(--accent); color: var(--accent); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .wgo.muted { border-color: transparent; color: var(--muted); }
  .block { display: flex; flex-direction: column; gap: 10px; }
  .head { min-height: 32px; }
  .head h3 { margin: 0; }
  .link { min-height: 44px; border: 0; background: transparent; color: var(--accent); font-size: 0.8125em; font-weight: 700; padding: 0 4px; }
  .all { align-self: center; }
  .empty { display: flex; gap: 10px; align-items: flex-start; padding: 14px 16px; border: 1.5px dashed var(--line-2); border-radius: 20px; }
  .empty :global(svg) { flex-shrink: 0; color: var(--accent); margin-top: 1px; }
</style>
