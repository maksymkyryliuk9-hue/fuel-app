<script>
  // Edits one number as a draft. Nothing changes until Save; ✕, Escape or the backdrop discard it.
  // kind: 'field' (profile number) or 'portion' (logged food amount).
  import Sheet from '../components/Sheet.svelte';
  import Icon from '../components/Icon.svelte';
  import { t, fmt, closeSheet, toast } from '../lib/ui.svelte.js';
  import { db, setProfileField, updateItem, removeItem } from '../lib/store.svelte.js';
  import { FIELDS, roundTo } from '../lib/fields.js';
  import { maintenance, itemTotals, clamp } from '../lib/calc.js';

  import { untrack } from 'svelte';
  let { opts: optsProp } = $props();
  const opts = untrack(() => optsProp);
  const kind = opts.field ? 'field' : 'portion';

  // ---- configuration for this edit (fixed for the life of the sheet) ----
  const { cfg, item } = (() => {
    if (kind === 'field') {
      const f = FIELDS[opts.field];
      return { item: null, cfg: { ...f, title: t(f.label), unitTxt: t(f.unit), orig: db.profile[opts.field] } };
    }
    const it = $state.snapshot((db.days[opts.date] || []).find((x) => x.id === opts.itemId));
    const grams = it.unit === 'g' || it.unit === 'ml';
    return {
      item: it,
      cfg: grams
        ? { step: 5, min: 5, max: 2000, dp: 0, presets: [50, 100, 150, 200], title: t('editor.grams'), unitTxt: it.unit, orig: it.qty }
        : { step: 0.25, min: 0.25, max: 4, dp: 2, presets: [0.5, 1, 1.5, 2], title: t('editor.portion'), unitTxt: '×', orig: it.qty, mult: true }
    };
  })();
  if (cfg.around) cfg.presets = cfg.around.map((d) => clamp(roundTo(cfg.orig + d, cfg.step), cfg.min, cfg.max)).filter((v, i, a) => a.indexOf(v) === i);

  const show = (v) => (cfg.mult ? '×' + Number(v.toFixed(2)) : cfg.dp ? fmt().one(v) : fmt().int(v));
  const raw = (v) => (cfg.mult ? String(Number(v.toFixed(2))) : cfg.dp ? v.toFixed(cfg.dp) : String(Math.round(v)));

  let draft = $state(raw(cfg.orig));

  const parsed = $derived(parseFloat(String(draft).replace(',', '.')));
  const valid = $derived(Number.isFinite(parsed) && parsed >= cfg.min && parsed <= cfg.max);
  const value = $derived(valid ? roundTo(parsed, cfg.step) : cfg.orig);
  const changed = $derived(valid && Math.abs(value - cfg.orig) > 1e-9);

  function step(dir) {
    const base = valid ? value : cfg.orig;
    draft = raw(clamp(roundTo(base + dir * (cfg.bigStep || cfg.step), cfg.step), cfg.min, cfg.max));
  }

  const impact = $derived.by(() => {
    if (kind === 'portion') {
      const now = itemTotals(item).kcal;
      const next = itemTotals({ ...item, qty: value }).kcal;
      return { label: t('editor.thisItem'), text: changed ? `${fmt().int(now)} → ${fmt().int(next)} ${t('common.kcal')}` : `${fmt().int(now)} ${t('common.kcal')}` };
    }
    const now = maintenance(db.profile);
    const next = maintenance({ ...db.profile, [opts.field]: value });
    return { label: t('editor.maintenance'), text: now !== next ? `${fmt().int(now)} → ${fmt().int(next)} ${t('common.kcal')}` : `${fmt().int(now)} ${t('common.kcal')}` };
  });

  const message = $derived(
    !valid
      ? cfg.mult
        ? t('editor.rangeBare', { min: show(cfg.min), max: show(cfg.max) })
        : t('editor.range', { min: show(cfg.min), max: show(cfg.max), unit: cfg.unitTxt })
      : changed
        ? t('common.notSavedYet')
        : kind === 'field' && (opts.field === 'w' || opts.field === 'bf')
          ? t('editor.weightLogs')
          : ''
  );

  function save() {
    if (!valid) return;
    if (kind === 'field') {
      setProfileField(opts.field, value);
    } else {
      updateItem(opts.date, opts.itemId, { qty: value });
    }
    closeSheet();
  }

  function remove() {
    removeItem(opts.date, opts.itemId);
    toast(t('common.delete') + ' ✓');
    closeSheet();
  }
</script>

<Sheet label={t('editor.dialog', { what: cfg.title.toLowerCase() })} eyebrow={kind === 'portion' ? item.name : t('editor.edit')} title={cfg.title}>
  <div class="stepper card">
    <button class="round" aria-label={t('editor.decrease', { what: cfg.title })} onclick={() => step(-1)}><Icon name="minus" size={22} stroke={2.6} /></button>
    <div class="center">
      <label class="sr-only" for="ed-input">{cfg.title}</label>
      <input id="ed-input" data-autofocus type="text" inputmode="decimal" autocomplete="off" bind:value={draft} aria-invalid={!valid} aria-describedby="ed-msg" onfocus={(e) => e.currentTarget.select()} onkeydown={(e) => e.key === 'Enter' && save()} class:bad={!valid} />
      <span class="tiny">{cfg.unitTxt}</span>
    </div>
    <button class="round plus" aria-label={t('editor.increase', { what: cfg.title })} onclick={() => step(1)}><Icon name="plus" size={22} stroke={2.6} /></button>
  </div>

  <div class="presets">
    {#each cfg.presets as p (p)}
      <button class="chip" aria-pressed={valid && Math.abs(value - p) < 1e-9} onclick={() => (draft = raw(p))}>{show(p)}</button>
    {/each}
  </div>

  <p id="ed-msg" class="msg" class:bad={!valid} aria-live="polite">{message}</p>

  <div class="between impact">
    <span class="tiny">{impact.label}</span>
    <span class="label impact-v">{impact.text}</span>
  </div>

  <div class="row actions">
    {#if kind === 'portion'}
      <button class="icon-btn danger" aria-label={t('editor.deleteItem')} onclick={remove}><Icon name="trash" size={18} /></button>
    {/if}
    <button class="btn grow1" disabled={!changed} onclick={() => (draft = raw(cfg.orig))}>{t('common.undo')}</button>
    <button class="btn primary glow grow2" disabled={!valid || !changed} onclick={save}>{t('common.save')}</button>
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
  input#ed-input:focus-visible { outline: none; box-shadow: 0 2px 0 var(--accent); border-radius: 0; }
  .presets { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
  .presets .chip { font-family: var(--label); font-size: 0.875em; letter-spacing: 0; text-transform: none; }
  .presets .chip[aria-pressed='true'] { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); }
  .msg { margin: -6px 0 0; min-height: 1.2em; text-align: center; font-size: 0.8125em; font-weight: 700; color: var(--muted); }
  .msg.bad { color: var(--warn-text); }
  .impact { padding: 12px 14px; border-radius: 18px; border: 1px solid var(--line); }
  .impact-v { font-size: 1.125em; font-weight: 700; color: var(--accent); }
  .actions .grow1 { flex: 1; }
  .actions .grow2 { flex: 2; }
  .danger { color: var(--warn-text); width: 52px; height: 52px; border-radius: 26px; }
</style>
