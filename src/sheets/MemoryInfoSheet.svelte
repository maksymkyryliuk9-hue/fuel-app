<script>
  // Quick reference: what the food memory holds, where it lives and when it leaves the device.
  import Sheet from '../components/Sheet.svelte';
  import { t } from '../lib/ui.svelte.js';
  const POINTS = ['where', 'shared', 'why', 'control'];
</script>

<Sheet label={t('memory.info.title')} title={t('memory.title')}>
  <p class="lead">{t('memory.info.lead')}</p>
  <ul class="points">
    {#each POINTS as k (k)}
      <li><b>{t('memory.info.' + k)}</b> {t('memory.info.' + k + 'Text')}</li>
    {/each}
  </ul>
</Sheet>

<style>
  .lead { margin: 0; line-height: 1.5; }
  .points { margin: 0; padding-left: 1.2em; display: flex; flex-direction: column; gap: 12px; line-height: 1.5; }
  .points b { font-weight: 700; }
</style>
