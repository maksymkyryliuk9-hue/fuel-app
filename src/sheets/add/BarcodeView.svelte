<script>
  // Scan a pack's barcode (live camera), or read it from a photo, or type the digits.
  // The code is looked up in Open Food Facts through /api/catalogue?barcode=.
  import { onMount, onDestroy, tick } from 'svelte';
  import Icon from '../../components/Icon.svelte';
  import ProductAmount from './ProductAmount.svelte';
  import { t, fmt } from '../../lib/ui.svelte.js';
  import { lookupBarcode } from '../../lib/api.js';
  import { productOnly } from '../../lib/recent.js';
  import { startScan, decodeImage, cameraAvailable, warmUp } from '../../lib/barcode.js';
  import { normaliseGtin } from '../../lib/gtin.js';
  import { isNative, nativePhoto } from '../../lib/native.js';

  let { log, added, go, errorText } = $props();
  const int = (n) => fmt().int(n);

  // phase: starting | scanning | denied | nocamera | loadfail | off (stopped on purpose)
  //      | reading (a photo) | looking | found | notfound | nonutrition | error
  let phase = $state('starting');
  let code = $state('');
  let product = $state(null);
  let message = $state('');
  let typed = $state('');
  let video = $state();
  let photoInput = $state();
  let nameEl = $state();
  let scan = null; // AbortController of the running, or still starting, camera
  let gone = false;
  let addedOnce = $state(false);

  const camOk = cameraAvailable();

  async function startCamera() {
    stopCamera();
    message = '';
    if (!camOk) {
      phase = 'nocamera';
      return;
    }
    phase = 'starting';
    const mine = (scan = new AbortController());
    await tick();
    try {
      await startScan(video, lookup, mine.signal);
      if (!mine.signal.aborted && phase === 'starting') phase = 'scanning';
    } catch (e) {
      if (mine.signal.aborted) return; // left, or moved on to a photo or a typed number, while it was starting
      const name = e?.name || '';
      phase = name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'NotReadableError' ? 'nocamera' : 'loadfail';
    }
  }

  function stopCamera() {
    scan?.abort();
    scan = null;
  }

  async function lookup(c) {
    stopCamera();
    code = c;
    product = null;
    message = '';
    phase = 'looking';
    try {
      const r = await lookupBarcode(c);
      if (gone) return;
      product = r.product;
      addedOnce = false;
      phase = 'found';
      await tick();
      nameEl?.focus({ preventScroll: true });
    } catch (e) {
      if (gone) return;
      if (e?.code === 'not_found') phase = 'notfound';
      else if (e?.code === 'no_nutrition') phase = 'nonutrition';
      else if (e?.code === 'bad_barcode') {
        phase = 'off';
        message = t('bc.invalid');
      } else {
        phase = 'error';
        message = errorText(e, 'barcode');
      }
    }
  }

  async function takePhoto() {
    if (!isNative()) return photoInput.click();
    // Let go of the live camera first, so the phone's camera screen can use it.
    stopCamera();
    phase = 'nocamera';
    try {
      const file = await nativePhoto('camera');
      if (gone) return;
      if (file) await readPhoto(file);
      else startCamera();
    } catch (err) {
      if (err?.code === 'camera_denied') phase = 'denied';
      else message = t('bc.badImage');
    }
  }

  function onPhoto(e) {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (file) readPhoto(file);
  }

  async function readPhoto(file) {
    stopCamera();
    message = '';
    phase = 'reading';
    let problem = 'bc.noneInPhoto';
    try {
      const c = await decodeImage(file);
      if (gone) return;
      if (c) return lookup(c);
    } catch (err) {
      problem = err?.code === 'bad_image' ? 'bc.badImage' : 'bc.loadFail';
    }
    message = t(problem);
    phase = 'off';
  }

  function submitTyped(e) {
    e.preventDefault();
    const c = normaliseGtin(typed);
    if (!c) {
      message = t('bc.invalid');
      return;
    }
    lookup(c);
  }

  function addProduct(grams) {
    const p = product;
    log({ name: p.name, brand: p.brand, source: 'barcode', product: productOnly($state.snapshot(p)), base: $state.snapshot(p.per100), baseQty: 100, qty: grams, unit: p.liquid ? 'ml' : 'g' });
    addedOnce = true;
    nameEl?.focus({ preventScroll: true }); // the button is about to be disabled, which would drop focus
    added(false);
  }

  function again() {
    product = null;
    code = '';
    typed = '';
    addedOnce = false;
    startCamera();
  }

  onMount(() => {
    warmUp();
    startCamera();
  });
  onDestroy(() => {
    gone = true;
    stopCamera();
  });

  const live = $derived(phase === 'starting' || phase === 'scanning');
</script>

{#if phase !== 'found'}
  <div class="frame" class:live>
    <video bind:this={video} class:on={phase === 'scanning'} muted playsinline aria-hidden="true"></video>
    {#if !live}
      <span class="placeholder"><Icon name="barcode" size={40} stroke={1.6} /></span>
    {/if}
    <i class="c tl"></i><i class="c tr"></i><i class="c bl"></i><i class="c br"></i>
    {#if phase === 'scanning'}<span class="laser" aria-hidden="true"></span>{/if}
  </div>
{/if}

<p class="status" class:sr-only={phase === 'found'} aria-live="polite">
  {#if message}<span class="err">{message}</span>
  {:else if phase === 'starting'}{t('bc.starting')}
  {:else if phase === 'scanning'}{t('bc.point')}
  {:else if phase === 'reading'}{t('bc.reading')}
  {:else if phase === 'looking'}{t('bc.looking', { code })}
  {:else if phase === 'found'}{t('bc.found', { name: product.name })}
  {:else if phase === 'denied'}<span class="err">{t('bc.denied')}</span>
  {:else if phase === 'nocamera'}{t('bc.noCamera')}
  {:else if phase === 'loadfail'}<span class="err">{t('bc.loadFail')}</span>
  {:else if phase === 'notfound'}{t('bc.notFound', { code })}
  {:else if phase === 'nonutrition'}{t('bc.noNutrition', { code })}{/if}
</p>

{#if phase === 'found' && product}
  <section class="card found" class:added={addedOnce}>
    <div class="card-body">
      <div class="between"><span class="tag outline">{product.code}</span>{#if addedOnce}<span class="tag">{t('bc.added')}</span>{/if}</div>
      <div class="pinfo">
        <span class="label pname" tabindex="-1" bind:this={nameEl}>{product.name}</span>
        <span class="psub">{[product.brand, product.quantity].filter(Boolean).join(' · ')}</span>
        <span class="psub"><b class="acc">{int(product.per100.kcal)} {t('common.kcal')}</b> {t(product.liquid ? 'add.per100ml' : 'add.per100')} · {t('macro.short', { p: fmt().one(product.per100.p), c: fmt().one(product.per100.c), f: fmt().one(product.per100.f) })}</span>
      </div>
      {#key product.code}<ProductAmount {product} idPrefix="bc" added={addedOnce} onadd={addProduct} />{/key}
    </div>
  </section>
  <button class="btn" class:primary={addedOnce} onclick={again}><Icon name="barcode" size={18} />{t('bc.again')}</button>
  <p class="note">{t('bc.source')}</p>
{:else if phase === 'notfound' || phase === 'nonutrition'}
  <div class="grid2">
    <button class="btn primary" onclick={() => go('quick')}>{t('bc.useQuick')}</button>
    <button class="btn" onclick={again}>{t('bc.again')}</button>
  </div>
{:else if !live && phase !== 'looking' && phase !== 'reading'}
  {#if phase === 'error'}<button class="btn primary" onclick={() => lookup(code)}>{t('common.retry')}</button>{/if}
  {#if camOk}<button class="btn" onclick={again}>{t('bc.retry')}</button>{/if}
{/if}

{#if phase !== 'found' && phase !== 'looking' && phase !== 'reading'}
  <div class="fallbacks">
    <input bind:this={photoInput} type="file" accept="image/*" capture="environment" class="sr-only" tabindex="-1" aria-hidden="true" onchange={onPhoto} />
    <button class="btn" onclick={takePhoto}><Icon name="camera" size={18} />{t('bc.photo')}</button>
    <form class="typed" onsubmit={submitTyped}>
      <label class="sr-only" for="bc-number">{t('bc.number')}</label>
      <input id="bc-number" type="text" inputmode="numeric" autocomplete="off" enterkeyhint="search" placeholder={t('bc.numberPh')} bind:value={typed} />
      <button class="btn primary" type="submit" disabled={typed.replace(/\D/g, '').length < 8}>{t('bc.find')}</button>
    </form>
  </div>
{/if}

<style>
  .frame { position: relative; height: 220px; background: var(--bg); border: 1px solid var(--line); border-radius: 24px; display: flex; align-items: center; justify-content: center; color: var(--muted); overflow: hidden; flex-shrink: 0; }
  video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; opacity: 0; transition: opacity 0.3s; }
  video.on { opacity: 1; }
  .placeholder { position: relative; }
  .c { position: absolute; width: 28px; height: 28px; border: 0 solid var(--accent); z-index: 1; }
  .tl { top: 18px; left: 18px; border-top-width: 3px; border-left-width: 3px; border-radius: 8px 0 0 0; }
  .tr { top: 18px; right: 18px; border-top-width: 3px; border-right-width: 3px; border-radius: 0 8px 0 0; }
  .bl { bottom: 18px; left: 18px; border-bottom-width: 3px; border-left-width: 3px; border-radius: 0 0 0 8px; }
  .br { bottom: 18px; right: 18px; border-bottom-width: 3px; border-right-width: 3px; border-radius: 0 0 8px 0; }
  .laser { position: absolute; left: 30px; right: 30px; top: 50%; height: 2px; background: var(--accent); box-shadow: 0 0 12px var(--accent); z-index: 1; }
  .status { margin: 0; min-height: 1.2em; text-align: center; font-size: 0.875em; font-weight: 700; color: var(--muted); }
  .err { color: var(--warn-text); }
  .found { border-color: var(--line); }
  .found.added { border-color: var(--accent-a50); }
  .pinfo { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
  .pname { font-size: 1.125em; font-weight: 600; text-transform: uppercase; line-height: 1.15; }
  .pname:focus { outline: none; }
  .psub { font-size: 0.75em; color: var(--muted); }
  .acc { color: var(--accent); }
  .fallbacks { display: flex; flex-direction: column; gap: 10px; }
  .typed { display: flex; gap: 8px; }
  .typed input { flex: 1; min-width: 0; min-height: 52px; border-radius: 999px; border: 1px solid var(--line-2); background: var(--card); padding: 0 18px; font-family: var(--label); font-size: 1.0625em; letter-spacing: 0.08em; }
</style>
