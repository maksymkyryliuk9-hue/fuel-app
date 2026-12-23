<script>
  // The data policy: what stays on the device, what is sent, to whom and why.
  // Keep it (and "Data and privacy" in the README) in step with what the app sends (src/lib/api.js, api/).
  import Sheet from '../components/Sheet.svelte';
  import { t } from '../lib/ui.svelte.js';
  import { MAX_USUAL, MAX_CORRECTIONS } from '../lib/memory.js';
  const SECTIONS = ['device', 'photo', 'anthropic', 'search', 'limits', 'hosting'];
  const CHOICES = ['skip', 'memory', 'backup', 'erase'];
  const ADDRESS = '38 Arran Quay, Smithfield, D07 WNR2, Dublin, Ireland';
  const vars = { usual: MAX_USUAL, corrections: MAX_CORRECTIONS };
</script>

<Sheet label={t('settings.policy')} title={t('settings.policy')}>
  <p>{t('policy.lead')}</p>
  {#each SECTIONS as k (k)}
    <section>
      <h3>{t('policy.' + k)}</h3>
      <p>{t(`policy.${k}Text`, vars)}</p>
    </section>
  {/each}
  <section>
    <h3>{t('policy.choices')}</h3>
    <ul>
      {#each CHOICES as k (k)}<li>{t('policy.choice.' + k)}</li>{/each}
    </ul>
  </section>
  <section>
    <h3>{t('policy.contact')}</h3>
    <p>{t('policy.contactText', { address: ADDRESS })}</p>
  </section>
  <p class="note">{t('policy.updated')}</p>
</Sheet>

<style>
  section { display: flex; flex-direction: column; gap: 6px; }
  h3 { margin: 0; font-size: 1em; font-weight: 700; }
  p, ul { margin: 0; line-height: 1.5; }
  ul { padding-left: 1.2em; display: flex; flex-direction: column; gap: 8px; }
</style>
