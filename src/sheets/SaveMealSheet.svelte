<script>
  // Save the foods in one meal of one day as a reusable meal, logged later in one tap from the hub.
  import { untrack } from 'svelte';
  import Sheet from '../components/Sheet.svelte';
  import { db, saveMeal } from '../lib/store.svelte.js';
  import { t, fmt, toast, closeSheet } from '../lib/ui.svelte.js';
  import { mealTotals } from '../lib/meals.js';
  import { itemTotals } from '../lib/calc.js';
  import { fromIso } from '../lib/dates.js';

  let { opts } = $props();
  const o = untrack(() => opts);
  const items = $state.snapshot((db.days[o.date] || []).filter((x) => x.meal === o.meal)).sort((a, b) => (a.time < b.time ? -1 : 1));
  const tot = mealTotals(items);
  const int = (n) => fmt().int(n);
  let name = $state(t('save.default', { meal: t('meal.' + o.meal), date: fmt().date(fromIso(o.date), { weekday: 'short', day: 'numeric', month: 'short' }) }));
  const ok = $derived(name.trim().length > 0 && items.length > 0);

  function save(e) {
    e?.preventDefault();
    if (!ok) return;
    saveMeal(name, items);
    toast(t('save.saved', { name: name.trim() }));
    closeSheet();
  }
</script>

<Sheet label={t('save.title')} eyebrow={t('meal.' + o.meal)} title={t('save.title')}>
  <form class="stack" onsubmit={save}>
    <label class="field"><span class="tiny">{t('save.name')}</span><input id="save-name" data-autofocus type="text" maxlength="60" autocomplete="off" bind:value={name} /></label>
    <ul class="items">
      {#each items as it (it.id)}
        <li class="between"><span class="iname">{it.name}</span><span class="muted">{int(itemTotals(it).kcal)} {t('common.kcal')}</span></li>
      {/each}
    </ul>
    <p class="note">{t('save.sum', { items: t('pl.items', { n: items.length }), kcal: int(tot.kcal) })} · {t('macro.short', { p: int(tot.p), c: int(tot.c), f: int(tot.f) })}</p>
    <button class="btn primary glow" type="submit" disabled={!ok}>{t('save.title')}</button>
  </form>
</Sheet>

<style>
  .field { display: flex; flex-direction: column; gap: 6px; }
  .field input { min-height: 48px; border-radius: 14px; border: 1px solid var(--line-2); background: var(--bg); padding: 0 14px; font-size: 1em; width: 100%; }
  .items { list-style: none; margin: 0; padding: 12px 14px; display: flex; flex-direction: column; gap: 8px; background: var(--card); border: 1px solid var(--line); border-radius: 18px; font-size: 0.875em; }
  .iname { min-width: 0; overflow-wrap: anywhere; }
</style>
