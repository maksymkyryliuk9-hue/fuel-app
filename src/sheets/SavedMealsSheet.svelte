<script>
  // Manage saved meals: open one to see its foods, rename it or delete it.
  import Sheet from '../components/Sheet.svelte';
  import Icon from '../components/Icon.svelte';
  import { db, renameSaved, deleteSaved, restoreSaved, MAX_SAVED } from '../lib/store.svelte.js';
  import { t, fmt, toast, openSheet, unitLabel } from '../lib/ui.svelte.js';
  import { mealTotals, sameName } from '../lib/meals.js';
  import { itemTotals } from '../lib/calc.js';

  let { opts } = $props();
  let openId = $state(null);
  let name = $state('');
  const int = (n) => fmt().int(n);
  const taken = $derived(!!sameName(db.saved.filter((m) => m.id !== openId), name));
  const amount = (it) => (it.unit === 'g' || it.unit === 'ml' ? `${int(it.qty)} ${unitLabel(it.unit)}` : it.qty === 1 ? '' : `×${Number(it.qty.toFixed(2))}`);

  function toggle(m) {
    openId = openId === m.id ? null : m.id;
    name = m.name;
  }

  function rename(e, m) {
    e.preventDefault();
    if (!name.trim() || taken || name.trim() === m.name) return;
    renameSaved(m.id, name);
    toast(t('saved.renamed', { name: name.trim() }));
  }

  function remove(m) {
    const gone = deleteSaved(m.id);
    openId = null;
    document.querySelector('.manage')?.focus({ preventScroll: true }); // the button that had focus is gone
    toast(t('saved.deleted', { name: m.name }), { undo: () => restoreSaved(gone) });
  }
</script>

<Sheet label={t('add.saved')} title={t('saved.title')} tall>
  <button class="back" onclick={() => openSheet('add', { meal: opts.meal })}><Icon name="back" size={16} stroke={2.4} />{t('saved.back')}</button>
  <div class="manage" tabindex="-1">
    <p class="note">{db.saved.length ? t('saved.count', { n: db.saved.length, max: MAX_SAVED }) : t('saved.empty')}</p>
    <ul class="meals">
      {#each db.saved as m (m.id)}
        {@const tot = mealTotals(m.items)}
        <li>
          <button class="head" aria-expanded={openId === m.id} onclick={() => toggle(m)}>
            <span class="info">
              <span class="label name">{m.name}</span>
              <span class="note">{t('add.mealSum', { items: t('pl.items', { n: m.items.length }), kcal: int(tot.kcal), p: int(tot.p) })}</span>
            </span>
            <span class="chev" class:open={openId === m.id} aria-hidden="true"><Icon name="chevD" size={18} /></span>
          </button>
          {#if openId === m.id}
            <div class="body">
              <ul class="foods">
                {#each m.items as it, i (i)}
                  <li class="between"><span class="fname">{it.name}{#if amount(it)}<span class="muted">{' · ' + amount(it)}</span>{/if}</span><span class="muted kcal">{int(itemTotals(it).kcal)} {t('common.kcal')}</span></li>
                {/each}
              </ul>
              <form onsubmit={(e) => rename(e, m)}>
                <label class="field"><span class="tiny">{t('save.name')}</span><input type="text" maxlength="60" autocomplete="off" bind:value={name} /></label>
                {#if taken}<p class="note bad" role="status">{t('saved.nameTaken')}</p>{/if}
                <div class="acts">
                  <button class="btn" type="submit" disabled={!name.trim() || taken || name.trim() === m.name}>{t('saved.rename')}</button>
                  <button class="btn danger" type="button" aria-label={t('add.deleteSaved', { name: m.name })} onclick={() => remove(m)}><Icon name="trash" size={16} />{t('common.delete')}</button>
                </div>
              </form>
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  </div>
</Sheet>

<style>
  .back { align-self: flex-start; min-height: 44px; display: inline-flex; align-items: center; gap: 8px; margin: -8px 0 -4px -6px; padding: 0 10px 0 6px; border: 0; border-radius: 999px; background: transparent; color: var(--accent); font-family: var(--label); font-size: 0.8125em; font-weight: 600; letter-spacing: 0.05em; text-transform: uppercase; text-align: left; }
  .manage { display: flex; flex-direction: column; gap: 12px; outline: none; }
  .meals, .foods { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
  .meals > li { background: var(--card); border: 1px solid var(--line); border-radius: 20px; }
  .head { width: 100%; min-height: 60px; display: flex; align-items: center; gap: 12px; padding: 10px 16px; border: 0; background: transparent; text-align: left; }
  .info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
  .name { font-weight: 600; line-height: 1.2; overflow-wrap: anywhere; }
  .chev { display: inline-flex; color: var(--muted); }
  .chev.open { transform: rotate(180deg); }
  .body { padding: 4px 16px 16px; display: flex; flex-direction: column; gap: 16px; }
  .foods { font-size: 0.875em; }
  .foods li { align-items: baseline; }
  .fname { min-width: 0; overflow-wrap: anywhere; }
  .kcal { white-space: nowrap; }
  form { display: flex; flex-direction: column; gap: 10px; }
  .field { display: flex; flex-direction: column; gap: 6px; }
  .field input { min-height: 48px; border-radius: 14px; border: 1px solid var(--line-2); background: var(--bg); padding: 0 14px; font-size: 1em; width: 100%; }
  .acts { display: flex; flex-wrap: wrap; gap: 8px; }
  .acts .btn { flex: 1 1 auto; min-height: 48px; font-size: 0.8125em; padding: 0 14px; }
  .danger { color: var(--warn-text); border-color: var(--warn-a50); }
  .bad { color: var(--warn-text); }
</style>
