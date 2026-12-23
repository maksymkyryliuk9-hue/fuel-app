<script>
  // "How much?" for one product with label values per 100 g/ml: quick chips, a typed amount, Add.
  // The amount starts at what was logged last time. After adding, the button rests for a second so a double
  // tap can't log the food twice.
  import { onDestroy, untrack } from 'svelte';
  import { t, fmt, unitLabel } from '../../lib/ui.svelte.js';
  import { db } from '../../lib/store.svelte.js';
  import { lastAmount } from '../../lib/recent.js';

  let { product: p, onadd, added = false, idPrefix = 'amt' } = $props();
  const unit = $derived(unitLabel(p.liquid ? 'ml' : 'g'));
  const last = untrack(() => lastAmount(db.recent, p));
  let grams = $state(untrack(() => String(last || p.servingG || 100)));
  const g = $derived(parseFloat(String(grams).replace(',', '.')) || 0);
  const ok = $derived(Number.isFinite(g) && g > 0 && g <= 3000);
  const opts = $derived([...new Set([last, p.servingG, 100, 150, 200].filter(Boolean))]);

  let resting = $state(false);
  let restTimer;
  onDestroy(() => clearTimeout(restTimer));

  function add() {
    if (!ok || resting) return;
    resting = true;
    restTimer = setTimeout(() => (resting = false), 1000);
    onadd(Math.round(g));
  }
</script>

<div class="amount">
  <span class="tiny">{t('add.howMuch')}</span>
  <div class="row wrap">
    {#each opts as opt (opt)}
      <button class="chip" aria-pressed={String(opt) === grams} onclick={() => (grams = String(opt))}>{opt} {unit}</button>
    {/each}
    <label class="gin"><span class="sr-only">{t('editor.grams')}</span><input id="{idPrefix}-{p.code}" type="text" inputmode="decimal" bind:value={grams} /></label>
  </div>
  <button class="btn" class:primary={!added} disabled={!ok || resting} onclick={add}>{#if resting}{t('common.added')}{:else}{t(added ? 'add.again' : 'common.add')} · {fmt().int((p.per100.kcal * g) / 100)} {t('common.kcal')}{/if}</button>
</div>

<style>
  .amount { display: flex; flex-direction: column; gap: 10px; }
  .wrap { flex-wrap: wrap; gap: 8px; }
  .gin input { width: 84px; min-height: 44px; border-radius: 999px; border: 1px solid var(--line-2); background: var(--bg); text-align: center; font-family: var(--label); font-size: 1em; }
</style>
