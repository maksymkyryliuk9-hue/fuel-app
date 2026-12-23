<script>
  // Edits one number as a draft. Nothing changes until Save; ✕, Escape or the backdrop discard it.
  // kind: 'field' (profile number), 'portion' (a logged food: amount and meal, plus name and nutrition
  // where the user or a photo gave them) or 'weigh' (weigh-in).
  import Sheet from '../components/Sheet.svelte';
  import Icon from '../components/Icon.svelte';
  import ManualFields from './add/ManualFields.svelte';
  import { t, fmt, i18n, closeSheet, toast, ui, unitLabel } from '../lib/ui.svelte.js';
  import { db, setProfileField, updateItem, removeItem, restoreItem, logWeight } from '../lib/store.svelte.js';
  import { FIELDS, AMOUNT } from '../lib/fields.js';
  import { maintenance, itemTotals, clamp } from '../lib/calc.js';
  import { parseNum, roundDp, toInput, stepBy, selectOnFocus } from '../lib/num.js';
  import { manualText, manualPatch, readManual } from '../lib/manual.js';

  import { untrack } from 'svelte';
  let { opts: optsProp } = $props();
  const opts = untrack(() => optsProp);
  const kind = opts.kind === 'weigh' ? 'weigh' : opts.field ? 'field' : 'portion';

  // ---- configuration for this edit (fixed for the life of the sheet) ----
  const { cfg, item } = (() => {
    if (kind === 'field') {
      const f = FIELDS[opts.field];
      return { item: null, cfg: { ...f, title: t(f.label), unitTxt: t(f.unit), orig: db.profile[opts.field] } };
    }
    if (kind === 'weigh') {
      const last = db.weights.find((w) => w.date === ui.today) || db.weights[db.weights.length - 1];
      return { item: null, cfg: { ...FIELDS.w, title: t('editor.weighIn'), unitTxt: t('stats.unit.kg'), orig: last?.kg ?? db.profile.w } };
    }
    const it = $state.snapshot((db.days[opts.date] || []).find((x) => x.id === opts.itemId));
    const grams = it.unit === 'g' || it.unit === 'ml';
    return {
      item: it,
      cfg: grams
        ? { step: 5, ...AMOUNT, dp: 0, presets: [50, 100, 150, 200], title: t('editor.grams'), unitTxt: unitLabel(it.unit), orig: it.qty }
        : { step: 0.25, min: 0.25, max: 4, dp: 2, presets: [0.5, 1, 1.5, 2], title: t('editor.portion'), unitTxt: '×', orig: it.qty, mult: true }
    };
  })();
  if (cfg.around) cfg.presets = cfg.around.map((d) => clamp(roundDp(cfg.orig + d, cfg.dp), cfg.min, cfg.max)).filter((v, i, a) => a.indexOf(v) === i);

  const show = (v) => (cfg.mult ? '×' + fmt().portion(v) : cfg.dp ? fmt().one(v) : fmt().int(v));
  const raw = (v) => toInput(v, cfg.dp, i18n.lang);
  const spoken = (v) => (cfg.mult ? `${cfg.title} ${fmt().portion(v)}` : `${show(v)} ${cfg.unitTxt}`);

  let draft = $state(raw(cfg.orig));
  let bfDraft = $state(kind === 'weigh' ? String(db.weights.find((w) => w.date === ui.today)?.bf ?? '') : '');

  let announce = $state(''); // the value after + or −, for screen readers

  // The number is kept as typed; `step` is only for + and −. Text nobody touched stands for the stored
  // value itself, so opening an old odd amount neither changes it nor calls it invalid.
  const parsed = $derived(parseNum(draft, { whole: !cfg.dp }));
  const untouched = $derived(draft === raw(cfg.orig));
  const valid = $derived(untouched || (parsed >= cfg.min && parsed <= cfg.max));
  const value = $derived(valid && !untouched ? roundDp(parsed, cfg.dp) : cfg.orig);
  const changed = $derived(valid && Math.abs(value - cfg.orig) > 1e-9);
  const bfVal = $derived(bfDraft.trim() === '' ? null : parseFloat(bfDraft.replace(',', '.')));
  const bfValid = $derived(bfVal === null || (Number.isFinite(bfVal) && bfVal >= 5 && bfVal <= 45));

  function step(dir) {
    const base = valid ? value : cfg.orig;
    const next = clamp(stepBy(base, dir, cfg.step, cfg.bigStep), cfg.min, cfg.max);
    draft = raw(next);
    announce = spoken(next);
  }

  // ---- a logged food's meal, name and nutrition ----
  const MEALS = ['breakfast', 'lunch', 'snack', 'dinner'];
  const isManual = item?.source === 'manual';
  const canRename = isManual || item?.source === 'photo';
  const before = canRename ? manualText(item, i18n.lang) : null;
  let details = $state(before && { ...before });
  let meal = $state(item?.meal);
  const read = $derived(details && readManual(details));
  const patch = $derived(details ? manualPatch(item, before, details) : {});
  const detailsChanged = $derived(Object.keys(patch).length > 0);
  const detailsOk = $derived(!detailsChanged || (isManual ? read.ok : !!read.name));
  const anyChange = $derived(changed || detailsChanged || meal !== item?.meal);

  function revert() {
    draft = raw(cfg.orig);
    meal = item?.meal;
    details = before && { ...before };
  }

  const impact = $derived.by(() => {
    if (kind === 'portion') {
      const now = itemTotals(item).kcal;
      const next = itemTotals({ ...item, ...(detailsOk ? patch : {}), qty: value }).kcal;
      return { label: t('editor.thisItem'), text: Math.round(now) !== Math.round(next) ? `${fmt().int(now)} → ${fmt().int(next)} ${t('common.kcal')}` : `${fmt().int(now)} ${t('common.kcal')}` };
    }
    const field = kind === 'weigh' ? 'w' : opts.field;
    const now = maintenance(db.profile);
    const next = maintenance({ ...db.profile, [field]: value });
    return { label: t('editor.maintenance'), text: now !== next ? `${fmt().int(now)} → ${fmt().int(next)} ${t('common.kcal')}` : `${fmt().int(now)} ${t('common.kcal')}` };
  });

  const message = $derived(
    !valid
      ? cfg.mult
        ? t('editor.rangeBare', { min: show(cfg.min), max: show(cfg.max) })
        : t('editor.range', { min: show(cfg.min), max: show(cfg.max), unit: cfg.unitTxt })
      : anyChange
        ? t('common.notSavedYet')
        : kind === 'field' && opts.field === 'w'
          ? t('editor.weightLogs')
          : ''
  );

  function save() {
    if (!valid || !bfValid || !detailsOk) return;
    if (kind === 'field') {
      setProfileField(opts.field, value);
      if (opts.field === 'w') logWeight(ui.today, value);
    } else if (kind === 'weigh') {
      logWeight(ui.today, value, bfVal);
      setProfileField('w', value);
      if (bfVal !== null) setProfileField('bf', bfVal);
    } else {
      updateItem(opts.date, opts.itemId, { qty: value, meal, ...patch });
    }
    closeSheet();
  }

  function remove() {
    const gone = removeItem(opts.date, opts.itemId);
    if (gone) toast(t('editor.removed', { name: gone.item.name }), { undo: () => restoreItem(gone) });
    closeSheet();
  }
</script>

<Sheet label={t('editor.dialog', { what: cfg.title.toLowerCase() })} eyebrow={kind === 'portion' ? item.name : t('editor.edit')} title={cfg.title}>
  <div class="stepper card">
    <button class="round" aria-label={t('editor.decrease', { what: cfg.title })} onclick={() => step(-1)}><Icon name="minus" size={22} stroke={2.6} /></button>
    <div class="center">
      <label class="sr-only" for="ed-input">{cfg.mult ? cfg.title : t('editor.inputName', { what: cfg.title, unit: cfg.unitTxt })}</label>
      <input id="ed-input" data-autofocus type="text" inputmode={cfg.dp ? 'decimal' : 'numeric'} autocomplete="off" bind:value={draft} aria-invalid={!valid} aria-describedby="ed-msg" onfocus={selectOnFocus} onkeydown={(e) => e.key === 'Enter' && save()} class:bad={!valid} />
      <span class="tiny">{cfg.unitTxt}</span>
    </div>
    <button class="round plus" aria-label={t('editor.increase', { what: cfg.title })} onclick={() => step(1)}><Icon name="plus" size={22} stroke={2.6} /></button>
  </div>

  <span class="sr-only" role="status">{announce}</span>

  <div class="presets">
    {#each cfg.presets as p (p)}
      <button class="chip" aria-pressed={valid && Math.abs(value - p) < 1e-9} onclick={() => (draft = raw(p))}>{show(p)}</button>
    {/each}
  </div>

  {#if kind === 'weigh'}
    <label class="bf card">
      <span class="tiny">{t('stats.bodyFat')} (%)</span>
      <input type="text" inputmode="decimal" bind:value={bfDraft} placeholder="—" aria-invalid={!bfValid} />
    </label>
  {/if}

  <p id="ed-msg" class="msg" class:bad={!valid} aria-live="polite">{message}</p>

  <div class="between impact">
    <span class="tiny">{impact.label}</span>
    <span class="label impact-v">{impact.text}</span>
  </div>

  {#if item}
    <div class="stack group">
      <span class="tiny">{t('add.meal')}</span>
      <div class="meals" role="group" aria-label={t('add.meal')}>
        {#each MEALS as k (k)}
          <button class="chip" aria-pressed={meal === k} onclick={() => (meal = k)}>{t('meal.' + k)}</button>
        {/each}
      </div>
      {#if isManual}
        <ManualFields bind:m={details} {read} id="ed" />
        {#if value !== 1}<p class="note">{t('editor.onePortion')}</p>{/if}
      {:else if canRename}
        <label class="field"><span class="tiny">{t('add.name')}</span><input type="text" autocomplete="off" aria-invalid={!detailsOk} bind:value={details.name} /></label>
        {#if !detailsOk}<p class="note bad" role="status">{t('add.needName')}</p>{/if}
      {/if}
    </div>
  {/if}

  <div class="row actions" class:pinned={item}>
    {#if kind === 'portion'}
      <button class="icon-btn danger" aria-label={t('editor.deleteItem')} onclick={remove}><Icon name="trash" size={18} /></button>
    {/if}
    <button class="btn grow1" disabled={!anyChange} onclick={revert}>{t('common.undo')}</button>
    <button class="btn primary glow grow2" disabled={!valid || !bfValid || !detailsOk || (!anyChange && kind !== 'weigh' && bfVal === null)} onclick={save}>{t('common.save')}</button>
  </div>
</Sheet>

<style>
  .stepper { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px; }
  .round { width: 56px; height: 56px; border-radius: 28px; border: 1px solid var(--line-2); background: var(--bg); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .round.plus { background: var(--accent); color: var(--accent-ink); border-color: var(--accent); }
  .center { display: flex; flex-direction: column; align-items: center; gap: 2px; min-width: 0; }
  input#ed-input { width: 100%; max-width: 170px; text-align: center; background: transparent; border: 0; outline: none; color: var(--accent); font-family: var(--label); font-size: 3.25em; font-weight: 700; line-height: 1; padding: 0; }
  input#ed-input.bad { color: var(--warn-text); }
  /* Keyboard focus: the big number gets an accent underline (the outline is off for looks). */
  input#ed-input:focus-visible, .bf input:focus-visible { outline: none; box-shadow: 0 2px 0 var(--accent); border-radius: 0; }
  .presets { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
  .presets .chip { font-family: var(--label); font-size: 0.875em; letter-spacing: 0; text-transform: none; }
  .presets .chip[aria-pressed='true'] { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); }
  .bf { display: flex; align-items: center; justify-content: space-between; padding: 0 16px; min-height: 56px; }
  .bf input { width: 90px; text-align: right; background: transparent; border: 0; outline: none; font-family: var(--label); font-size: 1.5em; font-weight: 700; }
  .msg { margin: -6px 0 0; min-height: 1.2em; text-align: center; font-size: 0.8125em; font-weight: 700; color: var(--muted); }
  .msg.bad { color: var(--warn-text); }
  .impact { padding: 12px 14px; border-radius: 18px; border: 1px solid var(--line); }
  .impact-v { font-size: 1.125em; font-weight: 700; color: var(--accent); }
  .group { gap: 12px; }
  .meals { display: flex; flex-wrap: wrap; gap: 6px; }
  .meals .chip { flex: 1 0 auto; padding: 0 10px; }
  .field { display: flex; flex-direction: column; gap: 6px; }
  .field input { min-height: 48px; border-radius: 14px; border: 1px solid var(--line-2); background: var(--bg); padding: 0 14px; font-size: 1em; width: 100%; }
  .note.bad { color: var(--warn-text); font-weight: 700; }
  .actions { flex-wrap: wrap; }
  .actions .btn { padding: 0 4px; } /* they grow to fill the row, so the padding only counts on narrow screens */
  .actions .grow1 { flex: 1 0 auto; }
  .actions .grow2 { flex: 2 0 auto; }
  /* A food has more below the amount, so Save stays in reach at the bottom of the sheet while it scrolls. */
  .pinned { position: sticky; bottom: calc(-24px - var(--safe-bottom)); z-index: 1; margin: 0 -18px calc(-24px - var(--safe-bottom)); padding: 12px 18px calc(16px + var(--safe-bottom)); background: var(--sheet); }
  .danger { color: var(--warn-text); width: 52px; height: 52px; border-radius: 26px; }
</style>
