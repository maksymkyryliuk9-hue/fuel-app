<script>
  // Name, calories and macros of a food typed by hand, with what is wrong or missing said underneath.
  // `read` is readManual(m); the parent uses the same result to decide whether it can log or save.
  import { t, fmt, i18n } from '../../lib/ui.svelte.js';
  import { macroOrder } from '../../lib/i18n.js';
  import { LIMITS } from '../../lib/manual.js';

  let { m = $bindable(), read, id, autofocus = false } = $props();
  const int = (n) => fmt().int(n);
  const bad = (k) => read.bad.includes(k);
  const fieldName = { kcal: 'macro.calories', p: 'macro.protein', c: 'macro.carbs', f: 'macro.fat' };
</script>

<label class="field"><span class="tiny">{t('add.name')}</span><input data-autofocus={autofocus || undefined} type="text" autocomplete="off" placeholder={t('add.namePh')} bind:value={m.name} /></label>
<label class="field"><span class="tiny">{t('add.kcalField')}</span><input type="text" inputmode="numeric" autocomplete="off" class:bad={bad('kcal')} aria-invalid={bad('kcal')} aria-describedby="{id}-msg" bind:value={m.kcal} /></label>
<div class="macros">
  {#each macroOrder(i18n.lang) as macro (macro)}
    {@const k = macro[0]}
    <label class="field"><span class="tiny">{t('add.' + macro)}</span><input type="text" inputmode="decimal" autocomplete="off" class:bad={bad(k)} aria-invalid={bad(k)} aria-describedby="{id}-msg" bind:value={m[k]} /></label>
  {/each}
</div>
<div id="{id}-msg" class="note" aria-live="polite">
  {#each read.bad as k (k)}
    <p class="err">{t('add.badNumber', { field: t(fieldName[k]), min: LIMITS[k].min, max: int(LIMITS[k].max) })}</p>
  {:else}
    {#if read.missing === 'energy'}
      <p>{t('add.needEnergy')}</p>
    {:else}
      <p>{read.typed ? t('add.kcalTyped', { kcal: int(read.base.kcal) }) : t('add.kcalAuto', { kcal: int(read.base.kcal) })}{#if read.typed && read.fromMacros > 0}{' ' + t('add.kcalMacros', { kcal: int(read.fromMacros) })}{/if}</p>
      {#if read.missing === 'name'}<p>{t('add.needName')}</p>{/if}
    {/if}
  {/each}
</div>

<style>
  .field { display: flex; flex-direction: column; justify-content: space-between; gap: 6px; min-width: 0; }
  .field .tiny { overflow-wrap: anywhere; }
  .field input { min-height: 48px; border-radius: 14px; border: 1px solid var(--line-2); background: var(--bg); padding: 0 14px; font-size: 1em; width: 100%; }
  .field input.bad { border-color: var(--warn-text); color: var(--warn-text); }
  /* Three across, fewer where large text or long words need the room. */
  .macros { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(6.2em, 100%), 1fr)); gap: 10px; }
  .note p { margin: 0; }
  .err { color: var(--warn-text); font-weight: 700; }
</style>
