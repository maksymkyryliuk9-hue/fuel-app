<script>
  // Save the foods in one meal of one day as a reusable meal, logged later in one tap from the hub.
  import { untrack } from 'svelte';
  import Sheet from '../components/Sheet.svelte';
  import { db, saveMeal, unsaveMeal, MAX_SAVED } from '../lib/store.svelte.js';
  import { t, fmt, toast, closeSheet } from '../lib/ui.svelte.js';
  import { mealTotals, sameName, freeName } from '../lib/meals.js';
  import { itemTotals } from '../lib/calc.js';
  import { fromIso } from '../lib/dates.js';

  let { opts } = $props();
  const o = untrack(() => opts);
  const items = $state.snapshot((db.days[o.date] || []).filter((x) => x.meal === o.meal)).sort((a, b) => (a.time < b.time ? -1 : 1));
  const tot = mealTotals(items);
  const int = (n) => fmt().int(n);
  let name = $state(t('save.default', { meal: t('meal.' + o.meal), date: fmt().date(fromIso(o.date), { weekday: 'short', day: 'numeric', month: 'short' }) }));
  const ok = $derived(name.trim().length > 0 && items.length > 0);

  const twin = $derived(sameName(db.saved, name)); // a saved meal that already has this name
  const full = $derived(db.saved.length >= MAX_SAVED);
  let removeId = $state(''); // when full, the meal the user gives up for this one
  const room = $derived(!full || !!db.saved.find((m) => m.id === removeId));

  function done(newName, replace, message) {
    const saved = saveMeal(newName, items, { replace });
    if (!saved) return;
    toast(message, saved.replaced ? { undo: () => unsaveMeal(saved) } : {});
    closeSheet();
  }

  function saveNew(newName) {
    if (!ok || !room) return;
    const old = full && db.saved.find((m) => m.id === removeId);
    done(newName, old?.id, old ? t('save.savedRemoved', { name: newName, old: old.name }) : t('save.saved', { name: newName }));
  }

  function submit(e) {
    e.preventDefault();
    if (!twin) saveNew(name.trim()); // with a twin, the user picks one of the two buttons
  }

  const replaceTwin = () => ok && done(name, twin.id, t('save.replaced', { name: name.trim() }));
</script>

<Sheet label={t('save.title')} eyebrow={t('meal.' + o.meal)} title={t('save.title')}>
  <form class="stack" onsubmit={submit}>
    <label class="field"><span class="tiny">{t('save.name')}</span><input id="save-name" data-autofocus type="text" maxlength="60" autocomplete="off" bind:value={name} /></label>
    <ul class="items">
      {#each items as it (it.id)}
        <li class="between"><span class="iname">{it.name}</span><span class="muted">{int(itemTotals(it).kcal)} {t('common.kcal')}</span></li>
      {/each}
    </ul>
    <p class="note">{t('save.sum', { items: t('pl.items', { n: items.length }), kcal: int(tot.kcal) })} · {t('macro.short', { p: int(tot.p), c: int(tot.c), f: int(tot.f) })}</p>
    {#if twin}
      <p class="note warn" role="status">{t('save.sameName')}</p>
      <button class="btn primary" type="button" disabled={!ok} onclick={replaceTwin}>{t('save.replace')}</button>
    {/if}
    {#if full}
      <label class="field">
        <span class="note warn">{t('save.full', { n: db.saved.length, max: MAX_SAVED })}</span>
        <span class="tiny">{t('save.remove')}</span>
        <select bind:value={removeId}>
          <option value="">{t('save.choose')}</option>
          {#each db.saved as m (m.id)}<option value={m.id}>{m.name} · {int(mealTotals(m.items).kcal)} {t('common.kcal')}</option>{/each}
        </select>
      </label>
    {/if}
    {#if twin}
      <button class="btn" type="button" disabled={!ok || !room} onclick={() => saveNew(freeName(db.saved, name))}>{t('save.keepBoth')}</button>
    {:else}
      <button class="btn primary" class:glow={ok && room} type="submit" disabled={!ok || !room}>{t('save.title')}</button>
    {/if}
  </form>
</Sheet>

<style>
  .field { display: flex; flex-direction: column; gap: 6px; }
  .field input, .field select { min-height: 48px; border-radius: 14px; border: 1px solid var(--line-2); background: var(--bg); padding: 0 14px; font-size: 1em; width: 100%; }
  .field select { color: inherit; font: inherit; }
  .warn { color: var(--text); font-weight: 700; }
  .items { list-style: none; margin: 0; padding: 12px 14px; display: flex; flex-direction: column; gap: 8px; background: var(--card); border: 1px solid var(--line); border-radius: 18px; font-size: 0.875em; }
  .iname { min-width: 0; overflow-wrap: anywhere; }
</style>
