<script>
  import Icon from './Icon.svelte';
  import { ui, t } from '../lib/ui.svelte.js';
  import { db } from '../lib/store.svelte.js';

  const TABS = [
    { k: 'fuel', icon: 'flame' },
    { k: 'stats', icon: 'gauge' },
    { k: 'trends', icon: 'trend' },
    { k: 'settings', icon: 'sliders' }
  ];
  const idx = $derived(TABS.findIndex((x) => x.k === ui.tab));

  function open(k) {
    if (k === 'fuel' && ui.tab === 'fuel') ui.date = ui.today; // tapping Fuel again leaves a past day
    ui.tab = k;
  }
</script>

<nav aria-label={t('nav.main')} class:away={!!ui.sheet} class:plain={db.settings.labelFont === 'body'} inert={ui.covered}>
  <span class="pill" style="transform: translateX({idx * 100}%)"></span>
  {#each TABS as tab (tab.k)}
    <button aria-current={ui.tab === tab.k ? 'page' : undefined} class:on={ui.tab === tab.k} onclick={() => open(tab.k)}>
      <Icon name={tab.icon} size={22} stroke={2} />
      <span>{t('tab.' + tab.k)}</span>
    </button>
  {/each}
</nav>

<style>
  nav {
    position: fixed; left: 50%; bottom: calc(14px + var(--safe-bottom)); z-index: 30; width: min(540px, calc(100% - 20px));
    transform: translateX(-50%); height: 68px; padding: 6px; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr));
    background: color-mix(in srgb, var(--card) 92%, transparent); -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px);
    border: 1px solid var(--line); border-radius: 999px; box-shadow: 0 12px 40px var(--shadow);
    transition: transform 0.3s var(--ease), opacity 0.2s;
  }
  nav.away { transform: translate(-50%, 140%); opacity: 0; }
  .pill { position: absolute; top: 6px; bottom: 6px; left: 6px; width: calc(25% - 3px); border-radius: 999px; background: var(--accent-a14); border: 1px solid var(--accent-a35); transition: transform var(--slide) var(--ease); }
  button { position: relative; min-height: 54px; border: 0; background: transparent; color: var(--muted); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; padding: 0 2px; transition: color var(--quick); }
  button.on { color: var(--accent); }
  button span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--label); font-size: min(0.75em, 3.75vw); font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; }
  /* The body fonts are wider than the condensed label font: small letters keep the longest Russian name on one line. */
  nav.plain button span { text-transform: none; letter-spacing: 0; }
</style>
