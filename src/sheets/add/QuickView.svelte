<script>
  // Type a food's name with its calories, its macros, or both. Typed calories win over the macros' sum.
  import { t } from '../../lib/ui.svelte.js';
  import { readManual, isEmpty } from '../../lib/manual.js';
  import { quick, clearQuick } from './quickDraft.svelte.js';
  import ManualFields from './ManualFields.svelte';

  let { log, added } = $props();
  let root;
  let restored = $state(!isEmpty(quick.m));
  const read = $derived(readManual(quick.m));

  function addManual() {
    if (!read.ok) return;
    log({ name: read.name, source: 'manual', base: { ...read.base }, baseQty: 1, qty: 1, unit: 'portion' });
    clearQuick();
    added(true);
  }

  function clear() {
    clearQuick();
    restored = false;
    root.querySelector('input')?.focus();
  }
</script>

<div class="stack" bind:this={root}>
  {#if restored}
    <div class="between">
      <span class="note">{t('add.draftKept')}</span>
      <button class="chip" onclick={clear}>{t('add.clear')}</button>
    </div>
  {/if}
  <ManualFields bind:m={quick.m} {read} id="quick" autofocus />
  <button class="btn primary glow" disabled={!read.ok} onclick={addManual}>{t('add.addToLog')}</button>
</div>
