<script>
  // First-run setup: body, activity, goal. Nothing touches the profile until Done; the draft is
  // stored as it is typed, so closing the sheet half way loses nothing.
  import { tick, untrack } from 'svelte';
  import Sheet from '../components/Sheet.svelte';
  import Icon from '../components/Icon.svelte';
  import { db, setProfileField, setMode, logWeight, finishSetup } from '../lib/store.svelte.js';
  import { ui, t, fmt, toast, closeSheet } from '../lib/ui.svelte.js';
  import { FIELDS } from '../lib/fields.js';
  import { MODES, targets, clamp } from '../lib/calc.js';
  import { JOBS, PAGES, TYPICAL_STEPS, readDraft, readNumber, missing, goalAllowed, draftProfile, typicalFat } from '../lib/setup.js';

  const GOALS = ['maint', 'recomp', 'cut'];

  let d = $state(untrack(() => readDraft($state.snapshot(db.setup?.draft), db.profile)));
  $effect(() => {
    const draft = $state.snapshot(d);
    untrack(() => (db.setup = { ...db.setup, draft }));
  });

  // Fields whose problem is shown: once left with something in them, or once Next was tapped.
  let checked = $state({});
  const bad = $derived(missing(d, d.page));
  const wrong = (k) => checked[k] && bad.includes(k);

  const next = $derived(draftProfile(d));
  const tg = $derived(d.page === 2 ? targets({ ...db.profile, ...next }) : null);
  const minor = $derived(next.age !== null && next.age < 18);

  let pageEl;
  async function go(page) {
    d.page = page;
    checked = {};
    await tick();
    pageEl.closest('[role="dialog"]').scrollTop = 0;
    pageEl.focus({ preventScroll: true });
  }

  async function submit(e) {
    e.preventDefault();
    if (bad.length) {
      checked = Object.fromEntries(PAGES[d.page].map((k) => [k, true]));
      await tick();
      pageEl.querySelector(`[data-field="${bad[0]}"]`)?.focus();
      return;
    }
    if (d.page < 2) return go(d.page + 1);
    const { mode, ...fields } = next;
    for (const [k, v] of Object.entries(fields)) setProfileField(k, v);
    setMode(mode);
    logWeight(ui.today, next.w, d.bf.trim() ? next.bf : undefined);
    finishSetup();
    db.setup = null;
    toast(t('setup.saved', { kcal: fmt().int(targets(db.profile).kcal) }));
    closeSheet();
  }

  function pickJob(job) {
    // Move the suggested steps with the job, unless the person typed their own.
    if (d.workSteps === String(TYPICAL_STEPS[d.job])) d.workSteps = String(TYPICAL_STEPS[job]);
    d.job = job;
  }

  function step(k, dir) {
    const f = FIELDS[k];
    d[k] = String(clamp((readNumber(k, d[k]) ?? f.min) + dir * f.step, f.min, f.max));
  }

  const problem = (k) => t('editor.range', { min: fmt().int(FIELDS[k].min), max: fmt().int(FIELDS[k].max), unit: t(FIELDS[k].unit) });
</script>

{#snippet option(on, title, sub, onclick, disabled = false)}
  <button type="button" class="opt" aria-pressed={on} {disabled} {onclick}>
    <span class="opt-t">{title}</span>{#if sub}<span class="opt-s">{sub}</span>{/if}
  </button>
{/snippet}

{#snippet number(k, label = t(FIELDS[k].label), steppers = false)}
  <div class="field">
    <div class="line">
      <label for="setup-{k}">{label}</label>
      {#if steppers}<button type="button" class="icon-btn" aria-label={t('setup.less', { what: label })} onclick={() => step(k, -1)}><Icon name="minus" size={16} stroke={2.6} /></button>{/if}
      <input
        id="setup-{k}" data-field={k} type="text" inputmode={FIELDS[k].dp ? 'decimal' : 'numeric'} autocomplete="off" bind:value={d[k]}
        aria-invalid={!!wrong(k)} aria-describedby={wrong(k) ? `setup-${k}-msg` : undefined} onblur={() => d[k].trim() && (checked[k] = true)}
      />
      {#if steppers}<button type="button" class="icon-btn" aria-label={t('setup.more', { what: label })} onclick={() => step(k, 1)}><Icon name="plus" size={16} stroke={2.6} /></button>{:else}<span class="unit">{t(FIELDS[k].unit)}</span>{/if}
    </div>
    {#if wrong(k)}<p class="note err" id="setup-{k}-msg">{problem(k)}</p>{/if}
  </div>
{/snippet}

<Sheet label={t('fuel.setup.title')} eyebrow={t('setup.step', { n: d.page + 1, total: PAGES.length })} title={t('setup.page.' + d.page)}>
  <form novalidate onsubmit={submit}>
    <div class="page" role="group" aria-label={t('setup.page.' + d.page)} tabindex="-1" data-autofocus bind:this={pageEl}>
      {#if d.page === 0}
        <div class="group" role="group" aria-label={t('setup.sex')}>
          <span class="tiny">{t('setup.sex')}</span>
          <div class="grid2" data-field="sex" tabindex="-1">
            {#each ['male', 'female'] as s (s)}{@render option(d.sex === s, t('stats.' + s), '', () => (d.sex = s))}{/each}
          </div>
          <p class="note" class:err={wrong('sex')}>{t(wrong('sex') ? 'setup.sexMissing' : 'setup.sexHint')}</p>
        </div>
        {@render number('age')}
        {@render number('h')}
        {@render number('w')}
        {@render number('bf', t('setup.bf'))}
        {#if d.sex && !d.bf.trim()}<p class="note">{t('setup.bfHint', { value: typicalFat(d.sex) })}</p>{/if}
      {:else if d.page === 1}
        <p class="note">{t('setup.activityHint')}</p>
        <div class="group" role="group" aria-label={t('setup.job')}>
          <span class="tiny">{t('setup.job')}</span>
          {#each JOBS as j (j)}{@render option(d.job === j, t('setup.job.' + j), t(`setup.job.${j}Sub`), () => pickJob(j))}{/each}
        </div>
        {@render number('workDays', undefined, true)}
        {@render number('workSteps', undefined, true)}
        {@render number('offSteps', undefined, true)}
        {@render number('lifts', undefined, true)}
      {:else}
        <div class="group" role="group" aria-label={t('setup.page.2')}>
          {#each GOALS as g (g)}
            {@const deficit = MODES[g].deficit}
            {@render option(next.mode === g, t('setup.goal.' + g), deficit ? t('setup.goal.deficit', { kcal: fmt().int(deficit) }) : t('setup.goal.maintSub'), () => (d.mode = g), !goalAllowed(g, next.age))}
          {/each}
        </div>
        {#if minor}<p class="note">{t('setup.minor')}</p>{/if}
        <div class="card result" aria-live="polite">
          <span class="tiny">{t('setup.target')}</span>
          <span class="num-xl kcal">{fmt().int(tg.kcal)} <small>{t('common.kcal')}</small></span>
          <span class="note">{t('setup.macros', { p: fmt().int(tg.protein), c: fmt().int(tg.carbs), f: fmt().int(tg.fat) })}</span>
        </div>
      {/if}
    </div>
    <div class="row">
      {#if d.page > 0}<button type="button" class="btn grow1" onclick={() => go(d.page - 1)}>{t('setup.back')}</button>{/if}
      <button type="submit" class="btn primary grow2">{t(d.page < 2 ? 'setup.next' : 'setup.done')}</button>
    </div>
  </form>
</Sheet>

<style>
  form, .page { display: flex; flex-direction: column; gap: 14px; }
  form { gap: 20px; }
  .page:focus, .grid2:focus { outline: none; }
  .group { display: flex; flex-direction: column; gap: 8px; }
  .opt { min-height: 52px; padding: 10px 14px; border: 1px solid var(--line-2); border-radius: 18px; background: transparent; text-align: left; display: flex; flex-direction: column; justify-content: center; gap: 2px; transition: border-color var(--quick), background-color var(--quick); }
  .opt[aria-pressed='true'] { border-color: var(--accent); background: var(--accent-a14); box-shadow: inset 0 0 0 1px var(--accent); }
  .opt:disabled { opacity: 0.45; }
  .opt-t { font-weight: 700; }
  .opt-s { font-size: 0.75em; color: var(--muted); }
  .field { display: flex; flex-direction: column; gap: 4px; }
  .line { display: flex; align-items: center; gap: 8px; }
  .line label { flex: 1; min-width: 0; font-size: 0.875em; font-weight: 700; }
  .line input { width: 84px; min-height: 48px; padding: 0 6px; text-align: center; border: 1px solid var(--line-2); border-radius: 14px; background: var(--bg); font-family: var(--label); font-size: 1.25em; font-weight: 700; }
  .line input[aria-invalid='true'] { border-color: var(--warn-text); }
  .line .icon-btn + input { width: 72px; }
  .unit { width: 34px; font-size: 0.75em; font-weight: 600; color: var(--muted); }
  .err { color: var(--warn-text); }
  .result { padding: 14px 16px; display: flex; flex-direction: column; gap: 8px; }
  .kcal { font-size: 2.5em; color: var(--accent); }
  .kcal small { font-size: 0.4em; color: var(--muted); }
  .grow1 { flex: 1; }
  .grow2 { flex: 2; }
</style>
