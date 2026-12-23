<script>
  // Saved meals as one-tap rows. With `deletable`, each row also gets a delete button, which can be undone.
  import Icon from '../../components/Icon.svelte';
  import { deleteSaved, restoreSaved } from '../../lib/store.svelte.js';
  import { t, fmt, toast } from '../../lib/ui.svelte.js';
  import { mealTotals } from '../../lib/meals.js';

  let { list, onlog, deletable = false } = $props();
  const int = (n) => fmt().int(n);

  function remove(m) {
    const gone = deleteSaved(m.id);
    toast(t('saved.deleted', { name: m.name }), { undo: () => restoreSaved(gone) });
  }
</script>

<ul class="saved">
  {#each list as m (m.id)}
    {@const tot = mealTotals(m.items)}
    <li class="srow">
      <button class="main" aria-label={t('add.logSaved', { name: m.name })} onclick={() => onlog(m)}>
        <span class="info">
          <span class="label name">{m.name}</span>
          <span class="sum">{t('add.mealSum', { items: t('pl.items', { n: m.items.length }), kcal: int(tot.kcal), p: int(tot.p) })}</span>
        </span>
        <span class="go" aria-hidden="true"><Icon name="plus" size={18} stroke={2.6} /></span>
      </button>
      {#if deletable}
        <button class="icon-btn del" aria-label={t('add.deleteSaved', { name: m.name })} onclick={() => remove(m)}><Icon name="trash" size={16} /></button>
      {/if}
    </li>
  {/each}
</ul>

<style>
  .saved { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
  .srow { display: flex; align-items: center; gap: 8px; background: var(--card); border: 1px solid var(--line); border-radius: 20px; padding-right: 8px; min-height: 64px; }
  .main { flex: 1; min-width: 0; display: flex; align-items: center; gap: 12px; padding: 10px 6px 10px 16px; border: 0; background: transparent; text-align: left; }
  .info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
  .name { font-size: 1em; font-weight: 600; line-height: 1.2; overflow-wrap: anywhere; }
  .sum { font-size: 0.75em; color: var(--muted); }
  .go { width: 44px; height: 44px; border-radius: 22px; border: 1px solid var(--accent); color: var(--accent); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .del { color: var(--muted); }
</style>
