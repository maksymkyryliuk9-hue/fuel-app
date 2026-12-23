<script>
  // "How much?" for one product with label values per 100 g/ml: quick chips, a typed amount, Add.
  // The amount starts at what was logged last time. After adding, the button rests for a second so a double
  // tap can't log the food twice.
  import { onDestroy, untrack } from 'svelte';
  import { t, fmt, unitLabel } from '../../lib/ui.svelte.js';
  import { db } from '../../lib/store.svelte.js';
  import { lastAmount } from '../../lib/recent.js';
  import { AMOUNT } from '../../lib/fields.js';
  import { parseNum, selectOnFocus } from '../../lib/num.js';

  let { product: p, onadd, added = false, idPrefix = 'amt' } = $props();
  const unit = $derived(unitLabel(p.liquid ? 'ml' : 'g'));
  const inRange = (n) => n >= AMOUNT.min && n <= AMOUNT.max;
  const last = untrack(() => lastAmount(db.recent, p));
  const serving = $derived(inRange(p.servingG) ? Math.round(p.servingG) : null);
  let grams = $state(untrack(() => String(last || serving || 100)));
  const typed = $derived(parseNum(grams, { whole: true }));
  const ok = $derived(inRange(typed));
  const g = $derived(ok ? Math.round(typed) : 0);
  const opts = $derived([...new Set([last, serving, 100, 150, 200].filter(Boolean))].slice(0, 4));
  const id = $derived(`${idPrefix}-${p.code}`);

  let resting = $state(false);
  let restTimer;
  onDestroy(() => clearTimeout(restTimer));

  function add() {
    if (!ok || resting) return;
    resting = true;
    restTimer = setTimeout(() => (resting = false), 1000);
    onadd(g);
  }
</script>

<div class="amount">
  <span class="tiny">{t('add.howMuch')}</span>
  <div class="row wrap">
    {#each opts as opt (opt)}
      <button class="chip" aria-pressed={opt === g} onclick={() => (grams = String(opt))}>{opt} {unit}</button>
    {/each}
    <label class="gin"><span class="sr-only">{t('editor.inputName', { what: t('editor.grams'), unit })}</span><input {id} type="text" inputmode="numeric" autocomplete="off" class:bad={!ok} aria-invalid={!ok} aria-describedby="{id}-msg" onfocus={selectOnFocus} bind:value={grams} /></label>
  </div>
  <p id="{id}-msg" class="note err" class:none={ok} aria-live="polite">{ok ? '' : t('editor.range', { min: AMOUNT.min, max: fmt().int(AMOUNT.max), unit })}</p>
  <button class="btn" class:primary={!added} disabled={!ok || resting} onclick={add}>{#if resting}{t('common.added')}{:else}{t(added ? 'add.again' : 'common.add')}{#if ok}{' · '}{fmt().int((p.per100.kcal * g) / 100)} {t('common.kcal')}{/if}{/if}</button>
</div>

<style>
  .amount { display: flex; flex-direction: column; gap: 10px; }
  .wrap { flex-wrap: wrap; gap: 8px; }
  .gin input { width: 84px; min-height: 44px; border-radius: 999px; border: 1px solid var(--line-2); background: var(--bg); text-align: center; font-family: var(--label); font-size: 1em; }
  .gin input.bad { border-color: var(--warn-text); color: var(--warn-text); }
  .err { color: var(--warn-text); font-weight: 700; }
  .none { margin-top: -10px; } /* stays in the page for screen readers, takes no room while empty */
</style>
