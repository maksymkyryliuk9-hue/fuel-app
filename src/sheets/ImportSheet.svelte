<script>
  // Before a backup replaces anything: what is in the file, next to what is here now.
  import { untrack } from 'svelte';
  import Sheet from '../components/Sheet.svelte';
  import { db, contents, applyBackup } from '../lib/store.svelte.js';
  import { t, fmt, toast, closeSheet } from '../lib/ui.svelte.js';
  import { fromIso } from '../lib/dates.js';

  let { opts } = $props();
  const { state: next, skipped, exportedAt } = untrack(() => opts.backup);
  const file = contents(next);
  const phone = $derived(contents(db));
  const day = (d) => fmt().date(d, { day: 'numeric', month: 'short', year: 'numeric' });
  const last = (days) => {
    const d = Object.keys(days).filter((k) => days[k].length).sort().pop();
    return d ? fmt().date(fromIso(d), { day: '2-digit', month: '2-digit', year: '2-digit' }) : '—';
  };
  const rows = $derived([
    ['days', file.days, phone.days],
    ['last', last(next.days), last(db.days)],
    ['weights', file.weights, phone.weights],
    ['meals', file.saved, phone.saved]
  ]);

  function replace() {
    const undoImport = applyBackup(next);
    const undo = () => {
      undoImport();
      toast(t('settings.importUndone'));
    };
    toast(skipped ? t('settings.importSkipped', { n: skipped }) : t('settings.importDone'), { undo });
    closeSheet();
  }
</script>

<Sheet label={t('import.title')} title={t('import.title')}>
  <p class="intro">{t('import.intro')}</p>
  <p class="between made"><span class="muted">{t('import.saved')}</span><b>{exportedAt ? day(exportedAt) : t('import.unknown')}</b></p>
  <table>
    <thead>
      <tr><td></td><th scope="col">{t('import.file')}</th><th scope="col">{t('import.phone')}</th></tr>
    </thead>
    <tbody>
      {#each rows as [k, a, b] (k)}
        <tr><th scope="row">{t('import.' + k)}</th><td>{typeof a === 'number' ? fmt().int(a) : a}</td><td>{typeof b === 'number' ? fmt().int(b) : b}</td></tr>
      {/each}
    </tbody>
  </table>
  {#if skipped}<p class="warn">{t('import.skipped', { n: skipped })}</p>{/if}
  <button class="btn primary" onclick={replace}>{t('import.replace')}</button>
  <button class="btn" data-autofocus onclick={closeSheet}>{t('common.cancel')}</button>
</Sheet>

<style>
  .intro, .made { margin: 0; line-height: 1.45; }
  .warn { margin: 0; color: var(--warn-text); font-weight: 700; font-size: 0.875em; }
  table { width: 100%; border-collapse: collapse; background: var(--card); border: 1px solid var(--line); border-radius: 18px; border-spacing: 0; overflow: hidden; }
  th, td { padding: 10px 8px; text-align: right; vertical-align: top; font-weight: 700; }
  th:first-child, td:first-child { padding-left: 14px; }
  th:last-child, td:last-child { padding-right: 14px; }
  tbody td { font-size: 0.9375em; white-space: nowrap; }
  thead th { font-size: 0.75em; color: var(--muted); }
  tbody tr { border-top: 1px solid var(--line); }
  tbody th { hyphens: auto; text-align: left; font-weight: 500; font-size: 0.875em; overflow-wrap: anywhere; }
</style>
