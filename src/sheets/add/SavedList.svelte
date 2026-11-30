<script>
  // Saved meals as one-tap rows. With `deletable`, each row also gets a delete button that asks
  // for confirmation inside the row (browser confirm dialogs are not used in this app).
  import Icon from '../../components/Icon.svelte';
  import { deleteSaved } from '../../lib/store.svelte.js';
  import { t, fmt } from '../../lib/ui.svelte.js';
  import { mealTotals } from '../../lib/meals.js';

  let { list, onlog, deletable = false } = $props();
  let asking = $state(null);
  const int = (n) => fmt().int(n);
</script>

<ul class="saved">
  {#each list as m (m.id)}
    {@const tot = mealTotals(m.items)}
    <li class="srow" class:asking={asking === m.id}>
      {#if asking === m.id}
        <span class="q">{t('add.confirmDelete', { name: m.name })}</span>
        <button class="chip" onclick={() => (asking = null)}>{t('add.keep')}</button>
        <button class="chip danger" onclick={() => { deleteSaved(m.id); asking = null; }}>{t('common.delete')}</button>
      {:else}
        <button class="main" aria-label={t('add.logSaved', { name: m.name })} onclick={() => onlog(m)}>
          <span class="info">
            <span class="label name">{m.name}</span>
            <span class="sum">{t('add.mealSum', { items: t('pl.items', { n: m.items.length }), kcal: int(tot.kcal), p: int(tot.p) })}</span>
          </span>
          <span class="go" aria-hidden="true"><Icon name="plus" size={18} stroke={2.6} /></span>
        </button>
        {#if deletable}
          <button class="icon-btn del" aria-label={t('add.deleteSaved', { name: m.name })} onclick={() => (asking = m.id)}><Icon name="trash" size={16} /></button>
        {/if}
      {/if}
    </li>
  {/each}
</ul>

<style>
  .saved { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
  .srow { display: flex; align-items: center; gap: 8px; background: var(--card); border: 1px solid var(--line); border-radius: 20px; padding-right: 8px; min-height: 64px; }
  .srow.asking { padding: 8px 8px 8px 16px; }
  .main { flex: 1; min-width: 0; display: flex; align-items: center; gap: 12px; padding: 10px 6px 10px 16px; border: 0; background: transparent; text-align: left; }
  .info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
  .name { font-size: 1em; font-weight: 600; line-height: 1.2; overflow-wrap: anywhere; }
  .sum { font-size: 0.75em; color: var(--muted); }
  .go { width: 44px; height: 44px; border-radius: 22px; border: 1px solid var(--accent); color: var(--accent); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .del { color: var(--muted); }
  .q { flex: 1; font-size: 0.875em; font-weight: 700; }
  .danger { border-color: var(--warn); color: var(--warn-text); }
</style>
