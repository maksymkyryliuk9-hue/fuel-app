<script>
  import Sheet from '../components/Sheet.svelte';
  import Seg from '../components/Seg.svelte';
  import Icon from '../components/Icon.svelte';
  import { db, addItem } from '../lib/store.svelte.js';
  import { ui, t, fmt, toast, closeSheet } from '../lib/ui.svelte.js';
  import { analyzePhoto, searchCatalogue } from '../lib/api.js';
  import { photoToJpegBase64 } from '../lib/image.js';
  import { mealFor, nowHM } from '../lib/dates.js';
  import { macroKcal } from '../lib/calc.js';
  import { buildMemory, memoryPayload, guessSummary } from '../lib/memory.js';

  import { untrack } from 'svelte';
  let { opts } = $props();
  const o = untrack(() => opts);
  let tab = $state(o.tab || 'scan');
  let meal = $state(o.meal || mealFor());
  const MEALS = ['breakfast', 'lunch', 'snack', 'dinner'];
  const int = (n) => fmt().int(n);

  function errorText(e) {
    const c = e?.code;
    if (c === 'offline' || c === 'network') return t('add.offline');
    if (c === 'not_configured') return t('add.notConfigured');
    if (c === 'bad_key') return t('add.badKey');
    if (c === 'no_credit') return t('add.noCredit');
    if (c === 'access_code') return t('add.needCode');
    if (c === 'timeout') return t('add.timeout');
    if (c === 'busy' || c === 'model_error') return t('add.busy');
    if (c === 'no_food') return t('add.noFood');
    return t('add.scanError');
  }

  function log(entry) {
    addItem(ui.date, { meal, time: ui.date === ui.today ? nowHM() : '12:00', ...entry });
  }

  /* ---------------- photo ---------------- */
  let scan = $state({ status: 'idle', preview: '', base64: '', result: null, error: '' });
  let camInput = $state();
  let libInput = $state();
  let clarifying = $state(false);
  let clarifyText = $state('');
  let clarifyBox = $state();

  // Which shop the food came from, plus the user's food memory (usual products, portions and past corrections).
  const storeHints = () => ({
    store,
    memory: memoryPayload(buildMemory($state.snapshot(db.days), $state.snapshot(db.memoryHidden)))
  });

  async function onPhoto(e) {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;
    clarifying = false;
    clarifyText = '';
    try {
      const { base64, preview } = await photoToJpegBase64(file);
      scan = { status: 'busy', preview, base64, result: null, error: '' };
      const result = await analyzePhoto(base64, db.settings.lang, storeHints());
      scan = { ...scan, status: 'done', result };
    } catch (err) {
      scan = { ...scan, status: 'error', error: errorText(err) };
    }
  }

  function openClarify() {
    clarifying = true;
    requestAnimationFrame(() => clarifyBox?.focus());
  }

  async function sendClarify() {
    const note = clarifyText.trim();
    if (!note || !scan.base64 || !scan.result) return;
    const previous = $state.snapshot(scan.result);
    scan = { ...scan, status: 'busy', error: '' };
    try {
      const result = await analyzePhoto(scan.base64, db.settings.lang, { ...storeHints(), clarify: note, previous: { items: previous.items } });
      // Remember what the AI first guessed, so the food memory can show the correction later.
      scan = { ...scan, status: 'done', result: { ...result, clarified: previous.clarified ? `${previous.clarified}; ${note}` : note, guess: previous.guess || guessSummary(previous.items) } };
      clarifying = false;
      clarifyText = '';
      toast(t('add.clarified'));
    } catch (err) {
      // Keep the earlier estimate on screen so nothing is lost; show why the update failed.
      scan = { ...scan, status: 'done', result: previous, error: errorText(err) };
    }
  }

  function addScan() {
    const r = scan.result;
    const base = { kcal: r.total.kcal, p: r.total.protein, c: r.total.carbs, f: r.total.fat };
    log({ name: r.title, source: 'photo', base, baseQty: 1, qty: 1, unit: 'portion', parts: r.items, ...(r.clarified ? { clarify: r.clarified, guess: r.guess } : {}) });
    toast(t('add.addedToLog', { meal: t('meal.' + meal) }));
    closeSheet();
  }

  /* ---------------- catalogue ---------------- */
  const STORES = [
    { value: 'lidl', label: 'Lidl IE' },
    { value: 'tesco', label: 'Tesco IE' },
    { value: 'dunnes', label: 'Dunnes' },
    { value: 'aldi', label: 'Aldi IE' },
    { value: 'supervalu', label: 'SuperValu' }
  ];
  let store = $state(STORES.some((s) => s.value === db.settings.store) ? db.settings.store : 'lidl');
  function pickStore(v) {
    store = v;
    db.settings.store = v;
  }
  let q = $state('');
  let cat = $state({ status: 'idle', products: [], broadened: false, error: '' });
  let openCode = $state(null);
  let grams = $state('100');
  let addedCodes = $state([]);
  let searchTimer;
  let seq = 0;

  $effect(() => {
    const query = q.trim();
    const s = store;
    clearTimeout(searchTimer);
    if (query.length < 2) {
      cat = { status: 'idle', products: [], broadened: false, error: '' };
      return;
    }
    cat = { status: 'busy', products: untrack(() => cat.products), broadened: false, error: '' };
    const my = ++seq;
    searchTimer = setTimeout(async () => {
      try {
        const r = await searchCatalogue(query, s);
        if (my === seq) cat = { status: 'done', products: r.products, broadened: r.broadened, error: '' };
      } catch (e) {
        if (my === seq) cat = { status: 'error', products: [], broadened: false, error: errorText(e) };
      }
    }, 400);
    return () => clearTimeout(searchTimer);
  });

  const list = $derived(q.trim().length >= 2 ? cat.products : db.recent);
  const storeLabel = $derived(STORES.find((s) => s.value === store).label);

  function expand(p) {
    openCode = openCode === p.code ? null : p.code;
    grams = String(p.servingG || 100);
  }

  function addProduct(p) {
    const g = parseFloat(String(grams).replace(',', '.'));
    if (!Number.isFinite(g) || g <= 0 || g > 3000) return;
    log({
      name: p.name,
      brand: p.brand,
      store: storeLabel,
      source: 'catalogue',
      product: $state.snapshot(p),
      base: p.per100,
      baseQty: 100,
      qty: Math.round(g),
      unit: p.liquid ? 'ml' : 'g'
    });
    addedCodes = [...addedCodes, p.code];
    openCode = null;
    // Keep focus on the product row that was just added instead of losing it with the collapsed panel.
    requestAnimationFrame(() => document.querySelector(`[data-code="${p.code}"]`)?.focus());
    toast(t('add.addedToLog', { meal: t('meal.' + meal) }));
  }

  /* ---------------- quick add ---------------- */
  let m = $state({ name: '', p: '', c: '', f: '' });
  const num = (v) => {
    const n = parseFloat(String(v).replace(',', '.'));
    return Number.isFinite(n) && n >= 0 ? n : 0;
  };
  const manualKcal = $derived(macroKcal({ p: num(m.p), c: num(m.c), f: num(m.f) }));
  function addManual() {
    if (!m.name.trim() || manualKcal <= 0) return;
    log({ name: m.name.trim(), source: 'manual', base: { kcal: manualKcal, p: num(m.p), c: num(m.c), f: num(m.f) }, baseQty: 1, qty: 1, unit: 'portion' });
    toast(t('add.addedToLog', { meal: t('meal.' + meal) }));
    closeSheet();
  }
</script>

<Sheet label={t('add.title')} title={t('add.title')} tall>
  <Seg options={[{ value: 'scan', label: t('add.scan') }, { value: 'catalogue', label: t('add.catalogue') }, { value: 'manual', label: t('add.manual') }]} value={tab} onchange={(v) => (tab = v)} label={t('add.title')} />

  <div class="meals" role="group" aria-label={t('add.meal')}>
    {#each MEALS as k (k)}
      <button class="chip" aria-pressed={meal === k} onclick={() => (meal = k)}>{t('meal.' + k)}</button>
    {/each}
  </div>

  {#if tab === 'scan'}
    <div class="stack0">
      <span class="tiny">{t('add.shopAt')}</span>
      <div class="stores" role="group" aria-label={t('add.shopAt')}>
        {#each STORES as s (s.value)}
          <button class="chip" aria-pressed={store === s.value} disabled={scan.status === 'busy'} onclick={() => pickStore(s.value)}>{s.label}</button>
        {/each}
      </div>
    </div>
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
      {#if scan.status === 'busy'}{t(clarifying ? 'add.reanalysing' : 'add.analysing')}{:else if scan.error}<span class="err">{scan.error}</span>{/if}
    </p>

    {#if scan.result}
      {@const r = scan.result}
      <section class="card">
        <div class="card-body">
          <div class="between rhead">
            <span class="tag">{t('add.estimate', { pct: Math.round(r.confidence * 100) })}</span>
            {#if !clarifying}
              <button class="chip edit" disabled={scan.status === 'busy'} onclick={openClarify}><Icon name="edit" size={14} />{t('add.clarify')}</button>
            {/if}
          </div>
          <span class="label rtitle">{r.title}</span>
          <ul class="parts">
            {#each r.items as it}
              <li>
                <span class="between"><span>{it.name}</span><span class="muted">~{int(it.grams)} {t('common.g')} · {int(it.kcal)} {t('common.kcal')}</span></span>
                {#if it.matched}<span class="matched"><Icon name="check" size={12} stroke={2.6} />{t('add.matched', { what: it.matched })}</span>{/if}
              </li>
            {/each}
          </ul>
          <div class="grid4">
            <div><b class="num-xl acc">{int(r.total.kcal)}</b><span class="tiny">{t('common.kcal')}</span></div>
            <div><b class="num-xl">{int(r.total.protein)}</b><span class="tiny">{t('macro.protein')}</span></div>
            <div><b class="num-xl">{int(r.total.carbs)}</b><span class="tiny">{t('macro.carbs')}</span></div>
            <div><b class="num-xl">{int(r.total.fat)}</b><span class="tiny">{t('macro.fat')}</span></div>
          </div>
          {#if r.notes}<p class="note">{r.notes}</p>{/if}
          {#if r.clarified}<p class="note"><b>{t('add.yourNote')}</b> {r.clarified}</p>{/if}
        </div>
      </section>
      {#if clarifying}
        <div class="clarify">
          <label class="field">
            <span class="tiny">{t('add.clarifyLabel')}</span>
            <textarea bind:this={clarifyBox} rows="3" maxlength="600" placeholder={t('add.clarifyPh')} bind:value={clarifyText} disabled={scan.status === 'busy'}></textarea>
          </label>
          <div class="row">
            <button class="btn grow" disabled={scan.status === 'busy'} onclick={() => ((clarifying = false), (clarifyText = ''))}>{t('common.cancel')}</button>
            <button class="btn primary grow2" disabled={scan.status === 'busy' || !clarifyText.trim()} onclick={sendClarify}>{t('add.clarifySend')}</button>
          </div>
        </div>
      {/if}
      <div class="row">
        <button class="btn grow" disabled={scan.status === 'busy'} onclick={() => camInput.click()}>{t('add.retake')}</button>
        <button class="btn primary grow2" disabled={scan.status === 'busy'} onclick={addScan}>{t('add.addToLog')}</button>
      </div>
    {:else}
      <div class="grid2">
        <button class="btn primary" disabled={scan.status === 'busy'} onclick={() => camInput.click()}><Icon name="camera" size={18} />{t('add.takePhoto')}</button>
        <button class="btn" disabled={scan.status === 'busy'} onclick={() => libInput.click()}><Icon name="image" size={18} />{t('add.choosePhoto')}</button>
      </div>
    {/if}
  {:else if tab === 'catalogue'}
    <div class="stores" role="group" aria-label={t('add.catalogue')}>
      {#each STORES as s (s.value)}
        <button class="chip" aria-pressed={store === s.value} onclick={() => pickStore(s.value)}>{s.label}</button>
      {/each}
    </div>
    <label class="search">
      <Icon name="search" size={18} />
      <span class="sr-only">{t('add.searchPh', { store: storeLabel })}</span>
      <input data-autofocus type="search" enterkeyhint="search" autocomplete="off" placeholder={t('add.searchPh', { store: storeLabel })} bind:value={q} />
    </label>

    <p class="status" aria-live="polite">
      {#if cat.status === 'busy'}{t('add.searching')}{:else if cat.status === 'error'}<span class="err">{cat.error}</span>{:else if cat.status === 'done' && !cat.products.length}{t('add.noResults')}{:else if q.trim().length < 2 && db.recent.length}<span class="tiny">{t('add.recent')}</span>{/if}
    </p>

    <div class="products">
      {#each list as p (p.code)}
        {@const added = addedCodes.includes(p.code)}
        <div class="product" class:added>
          <button class="prow" data-code={p.code} aria-expanded={openCode === p.code} onclick={() => expand(p)}>
            <span class="pinfo">
              <span class="label pname">{p.name}</span>
              <span class="psub">{[p.brand, p.quantity].filter(Boolean).join(' · ')}</span>
              <span class="psub"><b class="acc">{int(p.per100.kcal)} {t('common.kcal')}</b> {t('add.per100')} · {t('macro.short', { p: fmt().one(p.per100.p), c: fmt().one(p.per100.c), f: fmt().one(p.per100.f) })}</span>
            </span>
            <span class="padd" aria-hidden="true">{#if added}<Icon name="check" size={18} stroke={2.8} />{:else}<Icon name="plus" size={18} stroke={2.6} />{/if}</span>
          </button>
          {#if openCode === p.code}
            {@const g = parseFloat(String(grams).replace(',', '.')) || 0}
            <div class="amount">
              <span class="tiny">{t('add.howMuch')}</span>
              <div class="row wrap">
                {#each [...new Set([p.servingG, 100, 150, 200].filter(Boolean))] as opt (opt)}
                  <button class="chip" aria-pressed={String(opt) === grams} onclick={() => (grams = String(opt))}>{opt} {p.liquid ? 'ml' : 'g'}</button>
                {/each}
                <label class="gin"><span class="sr-only">{t('editor.grams')}</span><input type="text" inputmode="decimal" bind:value={grams} /></label>
              </div>
              <button class="btn primary" onclick={() => addProduct(p)}>{t('common.add')} · {int((p.per100.kcal * g) / 100)} {t('common.kcal')}</button>
            </div>
          {/if}
        </div>
      {/each}
    </div>
    {#if q.trim().length >= 2 && cat.status === 'done'}
      <p class="note">{cat.broadened ? t('add.broadened', { store: storeLabel }) + ' ' : ''}{t('add.source', { store: storeLabel })}</p>
    {/if}
  {:else}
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
  {/if}
</Sheet>

<style>
  .meals, .stores { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; margin: 0 -18px; padding: 0 18px; }
  .meals::-webkit-scrollbar, .stores::-webkit-scrollbar { display: none; }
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
  .rtitle { font-size: 1.375em; font-weight: 700; text-transform: uppercase; line-height: 1.1; }
  .parts { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; font-size: 0.8125em; }
  .parts li { display: flex; flex-direction: column; gap: 3px; }
  .matched { align-self: flex-start; display: inline-flex; align-items: center; gap: 4px; font-size: 0.875em; font-weight: 700; color: var(--accent); }
  .grid4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
  .grid4 div { display: flex; flex-direction: column; gap: 2px; }
  .grid4 b { font-size: 1.5em; }
  .acc { color: var(--accent); }
  .grow { flex: 1; }
  .grow2 { flex: 1.4; }
  .search { display: flex; align-items: center; gap: 10px; background: var(--card); border: 1px solid var(--line); border-radius: 999px; padding: 0 16px; min-height: 48px; color: var(--muted); transition: border-color var(--quick), box-shadow var(--quick); }
  .search:focus-within { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
  .search input { flex: 1; min-width: 0; background: transparent; border: 0; outline: none; font-size: 1em; color: var(--text); }
  .products { display: flex; flex-direction: column; gap: 8px; }
  .product { background: var(--card); border: 1px solid var(--line); border-radius: 20px; overflow: hidden; transition: border-color 0.3s; }
  .product.added { border-color: var(--accent-a50); }
  .prow { width: 100%; display: flex; align-items: center; gap: 12px; padding: 12px 12px 12px 16px; border: 0; background: transparent; text-align: left; }
  .pinfo { flex: 1; display: flex; flex-direction: column; gap: 3px; min-width: 0; }
  .pname { font-size: 1em; font-weight: 600; text-transform: uppercase; line-height: 1.15; }
  .psub { font-size: 0.75em; color: var(--muted); }
  .padd { width: 44px; height: 44px; border-radius: 22px; border: 1px solid var(--line-2); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .product.added .padd { background: var(--accent); color: var(--accent-ink); border-color: var(--accent); }
  .amount { padding: 0 16px 16px; display: flex; flex-direction: column; gap: 10px; }
  .wrap { flex-wrap: wrap; gap: 8px; }
  .gin input { width: 84px; min-height: 44px; border-radius: 999px; border: 1px solid var(--line-2); background: var(--bg); text-align: center; font-family: var(--label); font-size: 1em; }
  .field { display: flex; flex-direction: column; gap: 6px; }
  .stack0 { display: flex; flex-direction: column; gap: 6px; }
  .clarify { display: flex; flex-direction: column; gap: 10px; }
  .rhead { flex-wrap: wrap; }
  .edit { display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; }
  .field textarea { border-radius: 14px; border: 1px solid var(--line-2); background: var(--bg); padding: 12px 14px; font: inherit; font-size: 1em; color: var(--text); width: 100%; resize: vertical; min-height: 84px; }
  .field input { min-height: 48px; border-radius: 14px; border: 1px solid var(--line-2); background: var(--bg); padding: 0 14px; font-size: 1em; width: 100%; }
</style>
