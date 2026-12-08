<script>
  // "How much?" for one product with label values per 100 g/ml: quick chips, a typed amount, Add.
  import { t, fmt } from '../../lib/ui.svelte.js';

  let { product: p, onadd, idPrefix = 'amt' } = $props();
  const unit = $derived(p.liquid ? 'ml' : 'g');
  let grams = $state(String(p.servingG || 100));
  const g = $derived(parseFloat(String(grams).replace(',', '.')) || 0);
  const ok = $derived(Number.isFinite(g) && g > 0 && g <= 3000);
  const opts = $derived([...new Set([p.servingG, 100, 150, 200].filter(Boolean))]);

  function add() {
    if (ok) onadd(Math.round(g));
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
  <button class="btn primary" disabled={!ok} onclick={add}>{t('common.add')} · {fmt().int((p.per100.kcal * g) / 100)} {t('common.kcal')}</button>
</div>

<style>
  .amount { display: flex; flex-direction: column; gap: 10px; }
  .wrap { flex-wrap: wrap; gap: 8px; }
  .gin input { width: 84px; min-height: 44px; border-radius: 999px; border: 1px solid var(--line-2); background: var(--bg); text-align: center; font-family: var(--label); font-size: 1em; }
</style>
