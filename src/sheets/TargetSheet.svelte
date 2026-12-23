<script>
  // The person's own daily target: a deficit or surplus, and up to two macros in grams.
  // Nothing changes until Save. The result comes from targets(), so what is shown is what will be used.
  import Sheet from '../components/Sheet.svelte';
  import Seg from '../components/Seg.svelte';
  import Icon from '../components/Icon.svelte';
  import { db, setCustom } from '../lib/store.svelte.js';
  import { t, fmt, i18n, closeSheet, toast, planName } from '../lib/ui.svelte.js';
  import { ADULT, MACROS, MODES, MAX_CUSTOM_DELTA, clamp, macroKcal, targets } from '../lib/calc.js';
  import { macroOrder } from '../lib/i18n.js';
  import { parseNum, stepBy, selectOnFocus } from '../lib/num.js';

  const STEP = 50;
  const PRESETS = [100, 250, 500, 750];
  const int = (n) => fmt().int(n);

  // Opens with the target set last time, otherwise with the preset in use.
  const saved = $state.snapshot(db.profile.custom);
  const start = saved?.delta ?? -(MODES[db.profile.mode]?.deficit || 250);
  const minor = db.profile.age < ADULT;

  let direction = $state(start > 0 || minor ? 'surplus' : 'deficit');
  let amount = $state(String(minor && start < 0 ? 100 : Math.abs(start)));
  let grams = $state(Object.fromEntries(MACROS.map((k) => [k, saved?.[k] == null ? '' : String(saved[k])])));
  let announce = $state(''); // the amount after + or −, for screen readers

  const parsed = $derived(parseNum(amount, { whole: true }));
  const valid = $derived(parsed >= 0 && parsed <= MAX_CUSTOM_DELTA);
  const size = $derived(valid ? Math.round(parsed) : 0);

  const filled = $derived(MACROS.filter((k) => grams[k].trim()));
  const read = $derived(Object.fromEntries(filled.map((k) => [k, Math.round(parseNum(grams[k], { whole: true }))])));
  const badMacro = $derived(filled.filter((k) => Number.isNaN(read[k])));
  const fixed = $derived(badMacro.length ? {} : read);
  const custom = $derived({ delta: direction === 'deficit' ? -size || 0 : size, ...fixed });
  const tg = $derived(targets({ ...db.profile, mode: 'custom', custom }));
  const sum = $derived(macroKcal({ p: fixed.protein ?? 0, c: fixed.carbs ?? 0, f: fixed.fat ?? 0 }));
  const over = $derived(valid && sum > tg.kcal);
  const ok = $derived(valid && !badMacro.length && !over);

  const share = $derived(int(tg.intensity.share * 100));
  const macroNote = $derived(
    badMacro.length ? t('target.macrosBad') : over ? t('target.macrosOver', { sum: int(sum), kcal: int(tg.kcal) }) : t(filled.length === 2 ? 'target.macrosFull' : 'target.macrosNote')
  );
  const order = $derived(macroOrder(i18n.lang));

  function step(dir) {
    const next = clamp(stepBy(size, dir, STEP), 0, MAX_CUSTOM_DELTA);
    amount = String(next);
    announce = `${int(next)} ${t('target.unit')}`;
  }

  function save() {
    if (!ok) return;
    setCustom($state.snapshot(custom));
    toast(t('target.saved', { kcal: int(targets(db.profile).kcal) }));
    closeSheet();
  }
  const onEnter = (e) => e.key === 'Enter' && save();
</script>

<Sheet label={t('target.title')} eyebrow={t('stats.dailyTarget')} title={t('target.title')}>
  <Seg
    options={[{ value: 'deficit', label: t('target.deficit'), disabled: minor }, { value: 'surplus', label: t('target.surplus') }]}
    value={direction}
    onchange={(v) => (direction = v)}
    label={t('target.direction')}
  />
  {#if minor}<p class="note">{t('target.adult')}</p>{/if}

  <div class="stepper card">
    <button class="round" aria-label={t('editor.decrease', { what: t('target.' + direction) })} onclick={() => step(-1)}><Icon name="minus" size={22} stroke={2.6} /></button>
    <div class="center">
      <label class="sr-only" for="tg-input">{t('editor.inputName', { what: t('target.' + direction), unit: t('target.unit') })}</label>
      <input id="tg-input" data-autofocus type="text" inputmode="numeric" autocomplete="off" bind:value={amount} aria-invalid={!valid} aria-describedby="tg-msg" onfocus={selectOnFocus} onkeydown={onEnter} class:bad={!valid} />
      <span class="tiny">{t('target.unit')}</span>
    </div>
    <button class="round plus" aria-label={t('editor.increase', { what: t('target.' + direction) })} onclick={() => step(1)}><Icon name="plus" size={22} stroke={2.6} /></button>
  </div>
  <span class="sr-only" role="status">{announce}</span>
  <p id="tg-msg" class="msg" aria-live="polite" hidden={valid}>{valid ? '' : t('editor.range', { min: 0, max: int(MAX_CUSTOM_DELTA), unit: t('common.kcal') })}</p>

  <div class="presets">
    {#each PRESETS as p (p)}
      <button class="chip" aria-pressed={valid && size === p} onclick={() => (amount = String(p))}>{int(p)}</button>
    {/each}
  </div>

  <section class="card result" class:dim={!valid} aria-label={t('target.intensity')}>
    <div class="between top">
      <div>
        <span class="tiny">{t('target.intensity')}</span>
        <b class="name level{tg.intensity.level}" aria-live="polite">{planName(tg)}</b>
      </div>
      <div class="kcal">
        <span class="tiny">{t('stats.dailyTarget')}</span>
        <b>{int(tg.kcal)} <small>{t('common.kcal')}</small></b>
      </div>
    </div>
    <div class="meter level{tg.intensity.level}" aria-hidden="true">
      {#each [1, 2, 3] as l (l)}<span class:on={tg.intensity.level >= l}></span>{/each}
    </div>
    <div class="between facts">
      <span>{tg.intensity.level ? t(direction === 'deficit' ? 'target.shareBelow' : 'target.shareAbove', { pct: share }) : t('target.level')}</span>
      <span>{tg.weeklyChangeKg ? t('stats.pace', { kg: fmt().signedTwo(tg.weeklyChangeKg) }) : t('stats.hold')}</span>
    </div>
    <p class="note">{t('intensity.about.' + tg.intensity.key)}</p>
    {#if tg.limit === 'min'}<p class="limit" role="status">{t('target.min', { kcal: int(tg.kcal) })}</p>{/if}
    {#if db.profile.adjust && !(minor && db.profile.adjust < 0)}<p class="note">{t('stats.adjustNote', { kcal: fmt().signedInt(db.profile.adjust) })}</p>{/if}
  </section>

  <div class="stack group">
    <span class="tiny">{t('target.macros')}</span>
    <div class="macros">
      {#each order as k (k)}
        {@const rest = filled.length >= 2 && !filled.includes(k)}
        <label class="field">
          <span class="mname"><i style="background:var(--{k})"></i>{t('macro.' + k)}</span>
          <input type="text" inputmode="numeric" autocomplete="off" readonly={rest} placeholder={String(tg[k])} aria-invalid={badMacro.includes(k) || (over && filled.includes(k))} aria-describedby="tg-macros" bind:value={grams[k]} onfocus={selectOnFocus} onkeydown={onEnter} />
          <span class="unit">{t('common.g')}</span>
        </label>
      {/each}
    </div>
    <p id="tg-macros" class="note" class:bad={badMacro.length || over} aria-live="polite">{macroNote}</p>
  </div>

  <div class="actions"><button class="btn primary glow" disabled={!ok} onclick={save}>{t('common.save')}</button></div>
</Sheet>

<style>
  .stepper { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px; }
  .round { width: 56px; height: 56px; border-radius: 28px; border: 1px solid var(--line-2); background: var(--bg); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .round.plus { background: var(--accent); color: var(--accent-ink); border-color: var(--accent); }
  .center { display: flex; flex-direction: column; align-items: center; gap: 2px; min-width: 0; }
  #tg-input { width: 100%; max-width: 170px; text-align: center; background: transparent; border: 0; outline: none; color: var(--accent); font-family: var(--label); font-size: 3.25em; font-weight: 700; line-height: 1; padding: 0; }
  #tg-input.bad { color: var(--warn-text); }
  #tg-input:focus-visible { box-shadow: 0 2px 0 var(--accent); border-radius: 0; }
  .msg { margin: -6px 0 0; text-align: center; font-size: 0.8125em; font-weight: 700; color: var(--warn-text); }
  .presets { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
  .presets .chip { font-family: var(--label); font-size: 0.875em; letter-spacing: 0; }
  .presets .chip[aria-pressed='true'] { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); }
  .result { padding: 16px; display: flex; flex-direction: column; gap: 10px; }
  .result.dim { opacity: 0.45; }
  .top { align-items: flex-start; gap: 12px; }
  .top > div { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
  .top b { font-family: var(--label); font-size: 1.375em; font-weight: 700; line-height: 1.15; }
  .name { text-transform: uppercase; }
  .name.level3 { color: var(--warn-text); }
  .kcal { text-align: right; flex-shrink: 0; }
  .kcal small { font-size: 0.6em; color: var(--muted); }
  .meter { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; }
  .meter span { height: 6px; border-radius: 3px; background: var(--line-2); transition: background-color var(--quick); }
  .meter span.on { background: var(--accent); }
  .meter.level3 span.on { background: var(--warn-text); }
  .facts { flex-wrap: wrap; gap: 4px 12px; font-size: 0.8125em; font-weight: 700; }
  .limit { margin: 0; font-size: 0.8125em; line-height: 1.4; }
  .group { gap: 10px; }
  .macros { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
  .field { position: relative; display: flex; flex-direction: column; gap: 6px; }
  .mname { display: flex; align-items: center; gap: 6px; font-size: 0.8125em; font-weight: 700; }
  .mname i { width: 8px; height: 8px; border-radius: 3px; flex-shrink: 0; }
  .field input { min-height: 48px; width: 100%; border-radius: 14px; border: 1px solid var(--line-2); background: var(--bg); padding: 0 24px 0 12px; font-size: 1em; font-weight: 700; }
  .field input::placeholder { color: var(--muted); font-weight: 400; opacity: 1; }
  .field input[readonly] { border-style: dashed; }
  .field input[aria-invalid='true'] { border-color: var(--warn-text); }
  .unit { position: absolute; right: 11px; bottom: 15px; font-size: 0.8125em; color: var(--muted); pointer-events: none; }
  .note.bad { color: var(--warn-text); font-weight: 700; }
  .actions { position: sticky; bottom: calc(-24px - var(--safe-bottom)); z-index: 1; margin: 0 -18px calc(-24px - var(--safe-bottom)); padding: 12px 18px calc(16px + var(--safe-bottom)); background: var(--sheet); }
  .actions .btn { width: 100%; }
</style>
