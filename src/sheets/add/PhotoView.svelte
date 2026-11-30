<script>
  // Photo of a plate, read by Claude through /api/analyze.
  import Icon from '../../components/Icon.svelte';
  import { db } from '../../lib/store.svelte.js';
  import { t, fmt } from '../../lib/ui.svelte.js';
  import { analyzePhoto } from '../../lib/api.js';
  import { photoToJpegBase64 } from '../../lib/image.js';

  let { log, added, errorText } = $props();
  const int = (n) => fmt().int(n);

  let scan = $state({ status: 'idle', preview: '', result: null, error: '' });
  let camInput = $state();
  let libInput = $state();

  async function onPhoto(e) {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;
    try {
      const { base64, preview } = await photoToJpegBase64(file);
      scan = { status: 'busy', preview, result: null, error: '' };
      const result = await analyzePhoto(base64, db.settings.lang);
      scan = { status: 'done', preview, result, error: '' };
    } catch (err) {
      scan = { ...scan, status: 'error', error: errorText(err) };
    }
  }

  function addScan() {
    const r = scan.result;
    const base = { kcal: r.total.kcal, p: r.total.protein, c: r.total.carbs, f: r.total.fat };
    log({ name: r.title, source: 'photo', base, baseQty: 1, qty: 1, unit: 'portion', parts: r.items });
    added(true);
  }
</script>

<div class="frame" class:busy={scan.status === 'busy'}>
  {#if scan.preview}
    <img src={scan.preview} alt="" />
  {:else}
    <Icon name="camera" size={36} stroke={1.6} />
    <span class="note">{t('add.photoHint')}</span>
  {/if}
  <i class="c tl"></i><i class="c tr"></i><i class="c bl"></i><i class="c br"></i>
  {#if scan.status === 'busy'}<span class="sweep" aria-hidden="true"></span>{/if}
</div>

<input bind:this={camInput} type="file" accept="image/*" capture="environment" class="sr-only" tabindex="-1" aria-hidden="true" onchange={onPhoto} />
<input bind:this={libInput} type="file" accept="image/*" class="sr-only" tabindex="-1" aria-hidden="true" onchange={onPhoto} />

<p class="status" aria-live="polite">
  {#if scan.status === 'busy'}{t('add.analysing')}{:else if scan.status === 'error'}<span class="err">{scan.error}</span>{/if}
</p>

{#if scan.status === 'done'}
  {@const r = scan.result}
  <section class="card">
    <div class="card-body">
      <div class="between"><span class="tag">{t('add.estimate', { pct: Math.round(r.confidence * 100) })}</span></div>
      <span class="label rtitle">{r.title}</span>
      <ul class="parts">
        {#each r.items as it}
          <li class="between"><span>{it.name}</span><span class="muted">~{int(it.grams)} {t('common.g')} · {int(it.kcal)} {t('common.kcal')}</span></li>
        {/each}
      </ul>
      <div class="grid4">
        <div><b class="num-xl acc">{int(r.total.kcal)}</b><span class="tiny">{t('common.kcal')}</span></div>
        <div><b class="num-xl">{int(r.total.protein)}</b><span class="tiny">{t('macro.protein')}</span></div>
        <div><b class="num-xl">{int(r.total.carbs)}</b><span class="tiny">{t('macro.carbs')}</span></div>
        <div><b class="num-xl">{int(r.total.fat)}</b><span class="tiny">{t('macro.fat')}</span></div>
      </div>
      {#if r.notes}<p class="note">{r.notes}</p>{/if}
    </div>
  </section>
  <div class="row">
    <button class="btn grow" onclick={() => camInput.click()}>{t('add.retake')}</button>
    <button class="btn primary grow2" onclick={addScan}>{t('add.addToLog')}</button>
  </div>
{:else}
  <div class="grid2">
    <button class="btn primary" data-autofocus disabled={scan.status === 'busy'} onclick={() => camInput.click()}><Icon name="camera" size={18} />{t('add.takePhoto')}</button>
    <button class="btn" disabled={scan.status === 'busy'} onclick={() => libInput.click()}><Icon name="image" size={18} />{t('add.choosePhoto')}</button>
  </div>
{/if}

<style>
  .frame { position: relative; height: 240px; background: var(--bg); border: 1px solid var(--line); border-radius: 24px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; color: var(--muted); overflow: hidden; padding: 24px; text-align: center; flex-shrink: 0; }
  .frame img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .frame.busy img { filter: brightness(0.6); }
  .c { position: absolute; width: 28px; height: 28px; border: 0 solid var(--accent); }
  .tl { top: 18px; left: 18px; border-top-width: 3px; border-left-width: 3px; border-radius: 8px 0 0 0; }
  .tr { top: 18px; right: 18px; border-top-width: 3px; border-right-width: 3px; border-radius: 0 8px 0 0; }
  .bl { bottom: 18px; left: 18px; border-bottom-width: 3px; border-left-width: 3px; border-radius: 0 0 0 8px; }
  .br { bottom: 18px; right: 18px; border-bottom-width: 3px; border-right-width: 3px; border-radius: 0 0 8px 0; }
  @keyframes sweep { from { transform: translateY(-100px); } to { transform: translateY(100px); } }
  .sweep { position: absolute; left: 24px; right: 24px; top: 50%; height: 2px; background: var(--accent); animation: sweep 1.6s cubic-bezier(0.45, 0, 0.55, 1) infinite alternate; }
  .status { margin: 0; min-height: 1.2em; text-align: center; font-size: 0.875em; font-weight: 700; color: var(--muted); }
  .err { color: var(--warn-text); }
  .rtitle { font-size: 1.375em; font-weight: 700; text-transform: uppercase; line-height: 1.1; }
  .parts { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; font-size: 0.8125em; }
  .grid4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
  .grid4 div { display: flex; flex-direction: column; gap: 2px; }
  .grid4 b { font-size: 1.5em; }
  .acc { color: var(--accent); }
  .grow { flex: 1; }
  .grow2 { flex: 1.4; }
</style>
