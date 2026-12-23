<script>
  // Warnings about the user's stored data. The first one stays until saving works again.
  import Icon from './Icon.svelte';
  import { health } from '../lib/store.svelte.js';
  import { t } from '../lib/ui.svelte.js';
  import { saveBackupFile, saveOldData } from '../lib/backup.js';
</script>

<!-- Always mounted, so screen readers announce a warning when it appears. -->
<div class="banners" role="alert">
  {#if health.failed}
    <div class="banner">
      <p>{t('health.failed')}</p>
      <button class="btn" onclick={saveBackupFile}><Icon name="download" size={16} />{t('settings.export')}</button>
    </div>
  {/if}
  {#if health.damaged}
    <div class="banner">
      <p>{health.damaged.skipped ? t('health.partly', { n: health.damaged.skipped }) : t('health.damaged')}</p>
      <div class="acts">
        <button class="btn" onclick={saveOldData}><Icon name="download" size={16} />{t('health.saveOld')}</button>
        <button class="btn" onclick={() => (health.damaged = null)}>{t('common.close')}</button>
      </div>
    </div>
  {/if}
</div>

<style>
  .banners { position: sticky; top: 0; z-index: 30; }
  .banner { padding: 12px 18px; background: var(--card); border-bottom: 2px solid var(--warn); display: flex; flex-direction: column; gap: 10px; }
  .banner:first-child { padding-top: calc(12px + var(--safe-top)); }
  p { margin: 0; font-size: 0.875em; font-weight: 600; line-height: 1.4; }
  .acts { display: flex; flex-wrap: wrap; gap: 8px; }
  .btn { flex: 1 1 auto; min-height: 44px; padding: 0 14px; font-size: 0.8125em; }
</style>
