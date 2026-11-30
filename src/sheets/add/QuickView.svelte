<script>
  // Type a food's name and macros; calories follow from the macros.
  import { t, fmt } from '../../lib/ui.svelte.js';
  import { macroKcal } from '../../lib/calc.js';

  let { log, added } = $props();
  const int = (n) => fmt().int(n);

  let m = $state({ name: '', p: '', c: '', f: '' });
  const num = (v) => {
    const n = parseFloat(String(v).replace(',', '.'));
    return Number.isFinite(n) && n >= 0 ? n : 0;
  };
  const manualKcal = $derived(macroKcal({ p: num(m.p), c: num(m.c), f: num(m.f) }));

  function addManual() {
    if (!m.name.trim() || manualKcal <= 0) return;
    log({ name: m.name.trim(), source: 'manual', base: { kcal: manualKcal, p: num(m.p), c: num(m.c), f: num(m.f) }, baseQty: 1, qty: 1, unit: 'portion' });
    added(true);
  }
</script>

<div class="stack manual">
  <label class="field"><span class="tiny">{t('add.name')}</span><input data-autofocus type="text" placeholder={t('add.namePh')} bind:value={m.name} /></label>
  <div class="grid3">
    <label class="field"><span class="tiny">{t('add.protein')}</span><input type="text" inputmode="decimal" bind:value={m.p} /></label>
    <label class="field"><span class="tiny">{t('add.carbs')}</span><input type="text" inputmode="decimal" bind:value={m.c} /></label>
    <label class="field"><span class="tiny">{t('add.fat')}</span><input type="text" inputmode="decimal" bind:value={m.f} /></label>
  </div>
  <p class="note">{t('add.kcalAuto', { kcal: int(manualKcal) })}</p>
  <button class="btn primary glow" disabled={!m.name.trim() || manualKcal <= 0} onclick={addManual}>{t('add.addToLog')}</button>
</div>

<style>
  .field { display: flex; flex-direction: column; gap: 6px; }
  .field input { min-height: 48px; border-radius: 14px; border: 1px solid var(--line-2); background: var(--bg); padding: 0 14px; font-size: 1em; width: 100%; }
</style>
