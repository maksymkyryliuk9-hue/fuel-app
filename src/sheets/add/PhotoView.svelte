<script>
  // Photo of a plate, read by Claude through /api/analyze. The scan knows which shop the food came from and
  // the user's food memory (usual products, portions and past corrections); Clarify re-reads the same photo
  // with the user's note.
  import { onMount, untrack } from 'svelte';
  import Icon from '../../components/Icon.svelte';
  import { db } from '../../lib/store.svelte.js';
  import { t, fmt, i18n } from '../../lib/ui.svelte.js';
  import { macroOrder } from '../../lib/i18n.js';
  import { scan, scanFile, retryScan, sendClarify, cancelScan, discardScan, watchScan, scanErrorText, certainty, readyText } from '../../lib/scan.svelte.js';
  import { isNative, nativePhoto } from '../../lib/native.js';
  import { buildMemory, memoryPayload } from '../../lib/memory.js';
  import { STORES, savedStore, rememberStore } from './stores.js';

  let { log, added } = $props();
  const int = (n) => fmt().int(n);

  let camInput = $state();
  let libInput = $state();
  let clarifyBox = $state();
  let resultTitle = $state();
  let cancelBtn = $state();
  let retryBtn = $state();
  let takeBtn = $state();
  let store = $state(savedStore());

  const busy = $derived(scan.status === 'busy');
  // A typed correction that hasn't been sent yet: logging now would silently ignore it.
  const unsent = $derived(scan.clarifying && !!scan.clarifyText.trim());
  const macros = $derived(macroOrder(i18n.lang));

  onMount(watchScan);

  // Buttons come and go with each step, so move focus to what matters next instead of losing it.
  let shown = untrack(() => ({ status: scan.status, arrived: scan.arrived }));
  $effect(() => {
    const now = { status: scan.status, arrived: scan.arrived };
    if (now.status === shown.status && now.arrived === shown.arrived) return;
    const isNew = now.arrived !== shown.arrived;
    shown = now;
    untrack(() => {
      const next = isNew ? resultTitle : busy ? cancelBtn : scan.clarifying ? clarifyBox : retryBtn || resultTitle || takeBtn;
      next?.focus();
    });
  });

  function pickStore(v) {
    store = v;
    rememberStore(v);
  }

  // Which shop the food came from, plus the user's food memory (usual products, portions and past corrections).
  const storeHints = () => ({
    store,
    memory: memoryPayload(buildMemory($state.snapshot(db.days), $state.snapshot(db.memoryHidden)))
  });

  /** source: 'camera' | 'library'. The iOS app uses the phone's own screens, the web app a file input. */
  async function choose(source) {
    if (!isNative()) return (source === 'camera' ? camInput : libInput).click();
    try {
      const file = await nativePhoto(source);
      if (file) await scanPhoto(file);
    } catch (err) {
      scan.error = { code: err?.code === 'camera_denied' ? 'camera_denied' : 'cant_open' };
    }
  }

  function onPhoto(e) {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (file) scanPhoto(file);
  }

  function scanPhoto(file) {
    return scanFile(file, storeHints());
  }

  function openClarify() {
    scan.clarifying = true;
    requestAnimationFrame(() => clarifyBox?.focus());
  }

  /** While the update runs this stops it and keeps the text; otherwise it closes the box and drops the text. */
  function cancelClarify() {
    if (busy) return cancelScan();
    scan.clarifying = false;
    scan.clarifyText = '';
  }

  function addScan() {
    const r = $state.snapshot(scan.result);
    const base = { kcal: r.total.kcal, p: r.total.protein, c: r.total.carbs, f: r.total.fat };
    log({ name: r.title, source: 'photo', base, baseQty: 1, qty: 1, unit: 'portion', parts: r.items, ...(r.clarified ? { clarify: r.clarified, guess: r.guess } : {}) });
    added(true);
    discardScan();
  }
</script>

<div class="stack0">
  <span class="tiny">{t('add.shopAt')}</span>
  <div class="stores" role="group" aria-label={t('add.shopAt')}>
    {#each STORES as s (s.value)}
      <button class="chip" aria-pressed={store === s.value} disabled={busy} onclick={() => pickStore(s.value)}>{s.label}</button>
    {/each}
  </div>
</div>

<div class="frame" class:busy>
  {#if scan.preview}
    <img src={scan.preview} alt="" />
  {:else}
    <Icon name="camera" size={36} stroke={1.6} />
    <span class="note">{t('add.photoHint')}</span>
  {/if}
  <i class="c tl"></i><i class="c tr"></i><i class="c bl"></i><i class="c br"></i>
  {#if busy}<span class="sweep" aria-hidden="true"></span>{/if}
</div>

<input bind:this={camInput} type="file" accept="image/*" capture="environment" class="sr-only" tabindex="-1" aria-hidden="true" onchange={onPhoto} />
<input bind:this={libInput} type="file" accept="image/*" class="sr-only" tabindex="-1" aria-hidden="true" onchange={onPhoto} />

<p class="status" aria-live="polite">
  {#if busy}{t(scan.clarifying ? 'add.reanalysing' : 'add.analysing')}{:else if scan.error}<span class="err">{scanErrorText(scan.error)}</span>{:else if scan.result}<span class="sr-only">{readyText(scan.result)}</span>{/if}
</p>

{#if scan.failed && !busy}
  <button class="btn primary" bind:this={retryBtn} onclick={() => retryScan(storeHints())}>{t('add.tryAgain')}</button>
{/if}

{#if scan.result}
  {@const r = scan.result}
  {@const sure = certainty(r)}
  <section class="card">
    <div class="card-body">
      <div class="between rhead">
        <span class="tag" class:rough={sure.rough}>{t(sure.rough ? 'add.roughEstimate' : 'add.estimate', { pct: sure.pct })}</span>
        {#if !scan.clarifying}
          <div class="row tools">
            <button class="chip edit" onclick={openClarify}><Icon name="edit" size={14} />{t('add.clarify')}</button>
            <button class="chip" onclick={discardScan}>{t('add.discard')}</button>
          </div>
        {/if}
      </div>
      <span class="label rtitle" tabindex="-1" bind:this={resultTitle}>{r.title}</span>
      {#if sure.rough && !scan.clarifying}<p class="rough-hint">{t('add.roughHint')}</p>{/if}
      <ul class="parts">
        {#each r.items as it}
          <li>
            <span class="between"><span>{it.name}</span><span class="muted">~{int(it.grams)} {t('common.g')} · {int(it.kcal)} {t('common.kcal')}</span></span>
            {#if it.matched}<span class="matched"><Icon name="check" size={12} stroke={2.6} />{t('add.matched', { what: it.matched })}</span>{/if}
          </li>
        {/each}
      </ul>
      <div class="totals">
        <div class="grid4">
          <div><b class="num-xl acc">{int(r.total.kcal)}</b><span class="tiny">{t('common.kcal')}</span></div>
          {#each macros as m (m)}
            <div><b class="num-xl">{int(r.total[m])}</b><span class="tiny">{t('macro.' + m)}</span></div>
          {/each}
        </div>
      </div>
      {#if r.notes}<p class="note">{r.notes}</p>{/if}
      {#if r.clarified}<p class="note"><b>{t('add.yourNote')}</b> {r.clarified}</p>{/if}
    </div>
  </section>
  {#if scan.clarifying}
    <div class="clarify">
      <label class="field">
        <span class="tiny">{t('add.clarifyLabel')}</span>
        <textarea bind:this={clarifyBox} rows="3" maxlength="600" placeholder={t('add.clarifyPh')} bind:value={scan.clarifyText} disabled={busy}></textarea>
      </label>
      <div class="row">
        <button class="btn grow" bind:this={cancelBtn} onclick={cancelClarify}>{t('common.cancel')}</button>
        <button class="btn primary grow2" disabled={busy || !unsent} onclick={() => sendClarify(storeHints())}>{t('add.clarifySend')}</button>
      </div>
    </div>
  {/if}
  {#if unsent && !busy}<p class="note" id="unsent-note">{t('add.clarifyPending')}</p>{/if}
  <div class="row">
    <button class="btn grow" disabled={busy} onclick={() => choose('camera')}>{t('add.retake')}</button>
    <button class="btn primary grow2" disabled={busy || unsent} aria-describedby={unsent ? 'unsent-note' : undefined} onclick={addScan}>{t('add.addToLog')}</button>
  </div>
{:else if busy}
  <button class="btn" bind:this={cancelBtn} onclick={cancelScan}>{t('common.cancel')}</button>
{:else}
  <div class="grid2">
    <button class="btn" class:primary={!scan.failed} data-autofocus bind:this={takeBtn} onclick={() => choose('camera')}><Icon name="camera" size={18} />{t('add.takePhoto')}</button>
    <button class="btn" onclick={() => choose('library')}><Icon name="image" size={18} />{t('add.choosePhoto')}</button>
  </div>
{/if}

<style>
  .stack0 { display: flex; flex-direction: column; gap: 6px; }
  .stores { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; margin: 0 -18px; padding: 0 18px; flex-shrink: 0; }
  .stores::-webkit-scrollbar { display: none; }
  .frame { position: relative; height: 240px; background: var(--bg); border: 1px solid var(--line); border-radius: 24px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; color: var(--muted); overflow: hidden; padding: 24px; text-align: center; flex-shrink: 0; }
  .frame img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .frame.busy img { filter: brightness(0.6); }
  .c { position: absolute; width: 28px; height: 28px; border: 0 solid var(--accent); }
  .tl { top: 18px; left: 18px; border-top-width: 3px; border-left-width: 3px; border-radius: 8px 0 0 0; }
  .tr { top: 18px; right: 18px; border-top-width: 3px; border-right-width: 3px; border-radius: 0 8px 0 0; }
  .bl { bottom: 18px; left: 18px; border-bottom-width: 3px; border-left-width: 3px; border-radius: 0 0 0 8px; }
  .br { bottom: 18px; right: 18px; border-bottom-width: 3px; border-right-width: 3px; border-radius: 0 0 8px 0; }
  @keyframes sweep { from { transform: translateY(-100px); } to { transform: translateY(100px); } }
  /* Reduced motion: no moving line; the viewfinder corners pulse instead while the photo is read. */
  :global(.reduce) .sweep { display: none; }
  :global(.reduce) .frame.busy .c { animation: pulse 1.2s ease-in-out infinite; }
  .sweep { position: absolute; left: 24px; right: 24px; top: 50%; height: 2px; background: var(--accent); animation: sweep 1.6s cubic-bezier(0.45, 0, 0.55, 1) infinite alternate; }
  .status { margin: 0; min-height: 1.2em; text-align: center; font-size: 0.875em; font-weight: 700; color: var(--muted); }
  .err { color: var(--warn-text); }
  .rough { background: transparent; color: var(--warn-text); border: 1px solid var(--warn-a50); }
  .rough-hint { margin: 0; font-size: 0.8125em; font-weight: 700; line-height: 1.4; color: var(--warn-text); }
  .tools { flex-wrap: wrap; }
  .rtitle { font-size: 1.375em; font-weight: 700; text-transform: uppercase; line-height: 1.1; }
  .parts { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; font-size: 0.8125em; }
  .parts li { display: flex; flex-direction: column; gap: 3px; }
  .matched { align-self: flex-start; display: inline-flex; align-items: center; gap: 4px; font-size: 0.875em; font-weight: 700; color: var(--accent); }
  .grid4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
  /* Large text or a narrow phone: long labels such as «Углеводы» need two columns. */
  .totals { container-type: inline-size; }
  @container (max-width: 19em) { .grid4 { grid-template-columns: repeat(2, minmax(0, 1fr)); row-gap: 12px; } }
  .grid4 div { display: flex; flex-direction: column; gap: 2px; }
  .grid4 b { font-size: 1.5em; }
  .acc { color: var(--accent); }
  .grow { flex: 1; }
  .grow2 { flex: 1.4; }
  .clarify { display: flex; flex-direction: column; gap: 10px; }
  .rhead { flex-wrap: wrap; }
  .edit { display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; }
  .field { display: flex; flex-direction: column; gap: 6px; }
  .field textarea { border-radius: 14px; border: 1px solid var(--line-2); background: var(--bg); padding: 12px 14px; font: inherit; font-size: 1em; color: var(--text); width: 100%; resize: vertical; min-height: 84px; }
</style>
