<script>
  // Logs or corrects a weigh-in as a draft for one day. Nothing changes until Save.
  // opts: { date } is the day to start on; { edit: true } means that day's entry is being corrected,
  // so picking another date moves it instead of adding a second one.
  import { untrack } from 'svelte';
  import Sheet from '../components/Sheet.svelte';
  import Icon from '../components/Icon.svelte';
  import { t, fmt, i18n, closeSheet, ui } from '../lib/ui.svelte.js';
  import { db, logWeight } from '../lib/store.svelte.js';
  import { FIELDS } from '../lib/fields.js';
  import { parseNum, roundDp, toInput, selectOnFocus } from '../lib/num.js';
  import { maintenance, clamp } from '../lib/calc.js';
  import { fromIso } from '../lib/dates.js';

  let { opts: optsProp } = $props();
  const opts = untrack(() => optsProp);
  const W = FIELDS.w;
  const BF = FIELDS.bf;
  const EARLIEST = '2000-01-01';

  const entryOn = (d) => db.weights.find((w) => w.date === d);
  const raw = (v) => toInput(v, 1, i18n.lang);

  /** What the fields start with on a day: its own entry, or the weight closest before it. */
  function startFor(d) {
    const own = entryOn(d);
    const near = own || db.weights.findLast((w) => w.date < d) || db.weights[0];
    return { kg: raw(near?.kg ?? db.profile.w), bf: own?.bf != null ? raw(own.bf) : '' };
  }

  const startDate = opts.date && opts.date < ui.today ? opts.date : ui.today;
  let date = $state(startDate);
  let start = $state.raw(startFor(startDate));
  let kgDraft = $state(untrack(() => start.kg));
  let bfDraft = $state(untrack(() => start.bf));

  const kg = $derived(parseNum(kgDraft));
  const kgValid = $derived(kg >= W.min && kg <= W.max);
  const value = $derived(kgValid ? roundDp(kg, W.dp) : parseNum(start.kg));
  const bf = $derived(bfDraft.trim() === '' ? null : parseNum(bfDraft));
  const bfValid = $derived(bf === null || (bf >= BF.min && bf <= BF.max));
  const dateValid = $derived(date >= EARLIEST && date <= ui.today);
  const typed = $derived(kgDraft !== start.kg || bfDraft !== start.bf);

  const presets = $derived(W.around.map((d) => clamp(roundDp(parseNum(start.kg) + d, W.dp), W.min, W.max)).filter((v, i, a) => a.indexOf(v) === i));
  const replaced = $derived(opts.edit ? date !== startDate && entryOn(date) : typed && entryOn(date));
  const newest = $derived(!db.weights.some((w) => w.date > date && !(opts.edit && w.date === startDate)));

  const dayName = $derived.by(() => {
    if (!dateValid) return '';
    const thisYear = date.slice(0, 4) === ui.today.slice(0, 4);
    const text = fmt().date(fromIso(date), { ...(date === ui.today ? {} : { weekday: 'short' }), day: 'numeric', month: 'short', ...(thisYear ? {} : { year: 'numeric' }) });
    return date === ui.today ? `${t('common.today')}, ${text}` : text;
  });

  const int = (n) => fmt().int(n);
  const now = $derived(maintenance(db.profile));
  const next = $derived(maintenance({ ...db.profile, w: value, bf: (bfValid ? bf : null) ?? db.profile.bf }));

  const message = $derived(
    !dateValid
      ? t('weigh.dateRange')
      : !kgValid
        ? t('editor.range', { min: int(W.min), max: int(W.max), unit: t(W.unit) })
        : !bfValid
          ? t('weigh.bfRange', { min: int(BF.min), max: int(BF.max) })
          : replaced
            ? t('weigh.replaces', { kg: fmt().one(replaced.kg) })
            : typed || date !== startDate
              ? t('common.notSavedYet')
              : ''
  );
  const valid = $derived(dateValid && kgValid && bfValid);

  function pickDate(e) {
    const d = e.currentTarget.value;
    date = d;
    // Numbers already typed stay; otherwise show what the chosen day has.
    if (!opts.edit && !typed && dateValid) reset(startFor(d));
  }

  function reset(to) {
    start = to;
    kgDraft = to.kg;
    bfDraft = to.bf;
  }

  function step(dir) {
    kgDraft = raw(clamp(roundDp(value + dir * W.bigStep, W.dp), W.min, W.max));
  }

  function save() {
    if (!valid) return;
    logWeight(date, value, bf === null ? null : roundDp(bf, BF.dp), opts.edit ? startDate : date);
    closeSheet();
  }
  const onEnter = (e) => e.key === 'Enter' && save();
</script>

<Sheet label={t('editor.weighIn') + (dayName ? ', ' + dayName : '')} eyebrow={dayName} title={t('editor.weighIn')}>
  <div class="stepper card">
    <button class="round" aria-label={t('editor.decrease', { what: t('stats.weight') })} onclick={() => step(-1)}><Icon name="minus" size={22} stroke={2.6} /></button>
    <div class="center">
      <label class="sr-only" for="weigh-kg">{t('stats.weight')}, {t(W.unit)}</label>
      <input id="weigh-kg" data-autofocus type="text" inputmode="decimal" autocomplete="off" bind:value={kgDraft} aria-invalid={!kgValid} aria-describedby="weigh-msg" onfocus={selectOnFocus} onkeydown={onEnter} class:bad={!kgValid} />
      <span class="tiny">{t(W.unit)}</span>
    </div>
    <button class="round plus" aria-label={t('editor.increase', { what: t('stats.weight') })} onclick={() => step(1)}><Icon name="plus" size={22} stroke={2.6} /></button>
  </div>

  <div class="presets">
    {#each presets as p (p)}
      <button class="chip" aria-pressed={kgValid && Math.abs(value - p) < 1e-9} onclick={() => (kgDraft = raw(p))}>{fmt().one(p)}</button>
    {/each}
  </div>

  <div class="fields">
    <label class="field card">
      <span class="tiny">{t('stats.bodyFat')} (%)</span>
      <input type="text" inputmode="decimal" autocomplete="off" bind:value={bfDraft} placeholder="—" aria-invalid={!bfValid} aria-describedby="weigh-msg" onkeydown={onEnter} class:bad={!bfValid} />
    </label>
    <label class="field card">
      <span class="tiny">{t('weigh.date')}</span>
      <input class="date" type="date" min={EARLIEST} max={ui.today} value={date} oninput={pickDate} aria-invalid={!dateValid} aria-describedby="weigh-msg" class:bad={!dateValid} />
    </label>
  </div>

  <p id="weigh-msg" class="msg" class:bad={!valid} aria-live="polite">{message}</p>

  <div class="between impact">
    {#if newest}
      <span class="tiny">{t('editor.maintenance')}</span>
      <span class="label impact-v">{now !== next ? `${int(now)} → ${int(next)}` : int(now)} {t('common.kcal')}</span>
    {:else}
      <span class="note">{t('weigh.older')}</span>
    {/if}
  </div>

  <div class="row actions">
    <button class="btn grow1" disabled={!typed && date === startDate} onclick={() => { date = startDate; reset(startFor(startDate)); }}>{t('common.undo')}</button>
    <button class="btn primary glow grow2" disabled={!valid} onclick={save}>{t('common.save')}</button>
  </div>
</Sheet>

<style>
  .stepper { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px; }
  .round { width: 56px; height: 56px; border-radius: 28px; border: 1px solid var(--line-2); background: var(--bg); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .round.plus { background: var(--accent); color: var(--accent-ink); border-color: var(--accent); }
  .center { display: flex; flex-direction: column; align-items: center; gap: 2px; min-width: 0; }
  input { background: transparent; border: 0; outline: none; font-family: var(--label); font-weight: 700; }
  input#weigh-kg { width: 100%; max-width: 170px; text-align: center; color: var(--accent); font-size: 3.25em; line-height: 1; padding: 0; }
  input.bad, input#weigh-kg.bad { color: var(--warn-text); }
  /* Keyboard focus: an accent underline instead of the outline. */
  input:focus-visible { outline: none; box-shadow: 0 2px 0 var(--accent); border-radius: 0; }
  .presets { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
  .presets .chip { padding: 0 4px; font-family: var(--label); font-size: 0.875em; letter-spacing: 0; text-transform: none; }
  .presets .chip[aria-pressed='true'] { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); }
  .fields { display: flex; flex-direction: column; gap: 8px; }
  .field { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 0 16px; min-height: 56px; }
  .field input { width: 90px; min-height: 44px; text-align: right; font-size: 1.5em; }
  .field input.date { width: auto; min-width: 0; font-size: 1.0625em; font-weight: 600; }
  .msg { margin: -6px 0 0; min-height: 1.2em; text-align: center; font-size: 0.8125em; font-weight: 700; color: var(--muted); }
  .msg.bad { color: var(--warn-text); }
  .impact { padding: 12px 14px; border-radius: 18px; border: 1px solid var(--line); }
  .impact-v { font-size: 1.125em; font-weight: 700; color: var(--accent); }
  .actions .grow1 { flex: 1; }
  .actions .grow2 { flex: 2; }
</style>
