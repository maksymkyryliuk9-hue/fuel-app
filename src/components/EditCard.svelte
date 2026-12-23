<script>
  import Icon from './Icon.svelte';
  import { t } from '../lib/ui.svelte.js';

  let { label, value, unit, onedit, i = 0 } = $props();
</script>

<div class="card edit rise" style="--i:{i}">
  <div class="card-body">
    <span class="tiny">{label}</span>
    <span class="num-xl big">{value}</span>
    <span class="unit">{unit}</span>
  </div>
  <button class="card-foot" onclick={onedit} aria-label="{t('common.edit')}: {label}">
    <span>{t('common.edit')}</span><Icon name="edit" size={15} />
  </button>
</div>

<style>
  .edit { display: flex; flex-direction: column; }
  .card-body { gap: 6px; padding: 14px 14px 12px; }
  .big { font-size: min(2.25em, 10.5vw); } /* five digits still fit half of a narrow phone */
  .unit { font-size: 0.75em; font-weight: 600; color: var(--muted); }
</style>
