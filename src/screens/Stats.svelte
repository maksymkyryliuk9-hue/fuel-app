<script>
  import Screen from '../components/Screen.svelte';
  import Seg from '../components/Seg.svelte';
  import EditCard from '../components/EditCard.svelte';
  import CountUp from '../components/CountUp.svelte';
  import Icon from '../components/Icon.svelte';
  import { reveal } from '../lib/reveal.js';
  import { db, setMode, resetAdjust, setProfileField } from '../lib/store.svelte.js';
  import { ui, t, tSplit, fmt, openSheet } from '../lib/ui.svelte.js';
  import { FIELDS } from '../lib/fields.js';
  import { dayTypes, weeklyAverage, maintenance, targets, weekPlan, stepRate, leanMass, bmr, ffmi, ffmiBand, clamp } from '../lib/calc.js';

  let { active } = $props();
  let breakdown = $state(false);

  const p = $derived(db.profile);
  const tg = $derived(targets(p));
  const weekly = $derived(weeklyAverage(p));
  const maint = $derived(maintenance(p));
  const days = $derived(dayTypes(p));
  const plan = $derived(weekPlan(p));
  const totals = $derived(Object.values(days).map((d) => d.total));
  const maxDay = $derived(Math.max(...totals));
  const minDay = $derived(Math.min(...totals));
  const b = $derived(bmr(p));
  const lbm = $derived(leanMass(p));
  const ff = $derived(ffmi(p));
  const band = $derived(ffmiBand(ff.value));

  const int = (n) => fmt().int(n);
  const one = (n) => fmt().one(n);
  const kSteps = (n) => fmt().one(n / 1000).replace(/[.,]0$/, '') + 'k';

  const SEG = [
    { k: 'bmr', color: 'var(--line-2)' },
    { k: 'neat', color: 'var(--neat)' },
    { k: 'steps', color: 'var(--fat)' },
    { k: 'labour', color: 'var(--protein)' },
    { k: 'lift', color: 'var(--accent)' },
    { k: 'tef', color: 'var(--text)' }
  ];
  const DAYS = [
    { k: 'work', steps: () => p.workSteps, gym: false },
    { k: 'workGym', steps: () => p.workSteps, gym: true },
    { k: 'off', steps: () => p.offSteps, gym: false },
    { k: 'offGym', steps: () => p.offSteps, gym: true }
  ];
  const WEEKDAYS = $derived(Array.from({ length: 7 }, (_, i) => fmt().date(new Date(2024, 0, 1 + i), { weekday: 'short' }).replace('.', '')));

  const fieldText = (k) => {
    const f = FIELDS[k];
    const v = p[k];
    return k.endsWith('Steps') ? int(v) : f.dp ? one(v) : String(v);
  };
  const edit = (field) => () => openSheet('edit', { field });

  const modes = $derived(['maint', 'recomp', 'cut'].map((m) => ({ value: m, label: t('stats.mode.' + m) })));
  const pages = $derived([
    { value: 'burn', label: t('stats.burnTarget') },
    { value: 'body', label: t('stats.bodyFfmi') }
  ]);
  function goPage(pg) {
    ui.statsPage = pg;
    window.scrollTo(0, 0);
  }
</script>

<Screen {active} id="stats" label={t('tab.stats')}>
  <header class="titles rise" style="--i:0">
    <p class="eyebrow-top">{t('stats.eyebrow')}</p>
    <h1 class="page-title">{t('tab.stats')}</h1>
    {#if !db.setupDone}<p class="note">{t('stats.example')}</p>{/if}
  </header>

  <div class="rise" style="--i:0"><Seg options={pages} value={ui.statsPage} onchange={goPage} label={t('stats.pages')} role="tabs" controls="stats-panel" tone="on-bg" /></div>

  {#if ui.statsPage === 'burn'}
    <div class="stack" role="tabpanel" id="stats-panel" aria-label={pages.find((x) => x.value === ui.statsPage).label}>
      <p class="headline rise" style="--i:1">
        {#each [tSplit('stats.burnHead', 'kcal', { kcal: int(weekly) + ' ' + t('common.kcal'), mode: t('stats.modeName.' + p.mode), target: int(tg.kcal) })] as h}{h[0]}<span class="hl">{h[1]}</span>{h[2]}{/each}
      </p>

      <section class="card rise" style="--i:2" aria-label={t('stats.weeklyAvg')}>
        <div class="sticker"><small>{t('stats.maintain')}</small><b>{int(maint)}</b></div>
        <div class="card-body">
          <span class="tiny">{t('stats.weeklyAvg')}</span>
          <div class="row base">
            <span class="num-xl hero"><CountUp value={weekly} format={int} /></span>
            <span class="label muted up">{t('stats.kcalDay')}</span>
          </div>
          <div class="week" use:reveal>
            {#each plan as d, i}
              <div class="wcol">
                <div class="wbar-wrap"><div class="wbar" style="--v:{d.total / maxDay}; --d:{i}; background:{d.gym ? 'var(--accent)' : d.work ? 'var(--text)' : 'var(--line-2)'}"></div></div>
                <span class="wday" class:gym={d.gym}>{WEEKDAYS[i]}</span>
                <span class="wcode">{d.work ? t('stats.weekCode.work') : t('stats.weekCode.off')}{d.gym ? t('stats.weekCode.gym') : ''}</span>
              </div>
            {/each}
          </div>
          <p class="note">{t('stats.legend', { range: `${int(minDay)}–${int(maxDay)}` })}</p>
        </div>
      </section>

      <h2 class="section rise" style="--i:3"><span class="num">01</span><span class="rule"></span><span>{t('stats.yourWeek')}</span></h2>
      <div class="grid2">
        {#each ['workDays', 'lifts', 'workSteps', 'offSteps'] as k, i (k)}
          <EditCard label={t(FIELDS[k].label)} value={fieldText(k)} unit={t(FIELDS[k].unit)} onedit={edit(k)} i={4 + i} />
        {/each}
      </div>

      <h2 class="section rise" style="--i:8"><span class="num">02</span><span class="rule"></span><span>{t('stats.dayBurns')}</span></h2>
      <button class="card toggle rise" style="--i:8" aria-expanded={breakdown} onclick={() => (breakdown = !breakdown)}>
        <span>{breakdown ? t('stats.hideBreakdown') : t('stats.showBreakdown')}</span>
        <span class="chev" class:open={breakdown}><Icon name="chevD" size={18} stroke={2.4} /></span>
      </button>
      {#if breakdown}
        <div class="stack days">
          {#each DAYS as d (d.k)}
            {@const day = days[d.k]}
            <div class="card day" class:gymday={d.gym}>
              <div class="card-body">
                <div class="between">
                  <span class="num-xl dk">{int(day.total)}</span>
                  <span class="label muted code">{t('stats.code.' + d.k)}</span>
                </div>
                <div>
                  <span class="label dname">{t('stats.day.' + d.k)}</span>
                  <p class="note">{t('stats.day.' + d.k + 'Sub', { steps: kSteps(d.steps()) })}</p>
                </div>
                <div class="stackbar" use:reveal style="--w:{day.total / maxDay}">
                  {#each SEG.filter((s) => day.parts[s.k] > 0) as s (s.k)}
                    <span style="flex:{day.parts[s.k]}; background:{s.color}"></span>
                  {/each}
                </div>
              </div>
            </div>
          {/each}
          <div class="legend">
            {#each SEG as s (s.k)}<span><i style="background:{s.color}"></i>{t('stats.seg.' + s.k)}</span>{/each}
          </div>
          <p class="note">{t('stats.formula', { rate: Math.round(stepRate(p)) })}</p>
        </div>
      {/if}

      <h2 class="section rise" style="--i:9"><span class="num">03</span><span class="rule"></span><span>{t('stats.dailyTarget')}</span></h2>
      <section class="card rise" style="--i:9" aria-label={t('stats.dailyTarget')}>
        <div class="card-body">
          <Seg options={modes} value={p.mode} onchange={setMode} label={t('stats.dailyTarget')} />
          <div class="between">
            <span class="num-xl target"><CountUp value={tg.kcal} format={int} /><span class="kunit"> {t('common.kcal').toUpperCase()}</span></span>
            <span class="tag outline">{tg.weeklyChangeKg ? t('stats.pace', { kg: fmt().signedTwo(tg.weeklyChangeKg) }) : t('stats.hold')}</span>
          </div>
          {#each ['protein', 'carbs', 'fat'] as k (k)}
            <div class="mrow">
              <div class="row">
                <span class="label mname">{t('macro.' + k)}</span>
                <span class="label mg">{tg[k]} {t('common.g').toUpperCase()}</span>
                <span class="mk">{int(tg[k] * (k === 'fat' ? 9 : 4))} {t('common.kcal')} · {one(tg.pct[k] * 100)}%</span>
              </div>
              <div class="track thin" use:reveal><div class="fill" style="--v:{tg.pct[k]}; background: var(--{k})"></div></div>
            </div>
          {/each}
          {#if p.adjust}
            <div class="between adj">
              <p class="note">{t('stats.adjustNote', { kcal: fmt().signedInt(p.adjust) })}</p>
              <button class="chip" onclick={resetAdjust}>{t('stats.adjustReset')}</button>
            </div>
          {/if}
          <p class="note">{t('stats.targetNote')}</p>
        </div>
      </section>

      <button class="btn primary cta rise" style="--i:10" onclick={() => goPage('body')}>{t('stats.bodyFfmi')}<Icon name="arrow" size={18} stroke={2.6} /></button>
    </div>
  {:else}
    <div class="stack" role="tabpanel" id="stats-panel" aria-label={pages.find((x) => x.value === ui.statsPage).label}>
      {#if db.setupDone}
      <p class="headline rise" style="--i:1">
        {#each [tSplit('stats.ffmiHead', 'value', { value: one(ff.value), band: t('band.' + band).toLowerCase() })] as h}{h[0]}<span class="hl">{h[1]}</span>{h[2]}{/each}
        {ff.value < 22 ? t('stats.ffmiTail.low') : t('stats.ffmiTail.high')}
      </p>
      {/if}

      <h2 class="section rise" style="--i:2"><span class="num">01</span><span class="rule"></span><span>{t('stats.body')}</span></h2>
      <div class="grid2">
        {#each ['h', 'w', 'bf', 'age'] as k, i (k)}
          <EditCard label={t(FIELDS[k].label)} value={fieldText(k)} unit={t(FIELDS[k].unit)} onedit={edit(k)} i={2 + i} />
        {/each}
      </div>
      <div class="rise" style="--i:6">
        <Seg
          options={[{ value: 'male', label: t('stats.male') }, { value: 'female', label: t('stats.female') }]}
          value={p.sex}
          onchange={(v) => setProfileField('sex', v)}
          label={t('stats.sex')}
          tone="on-bg"
        />
      </div>

      <h2 class="section rise" style="--i:7"><span class="num">02</span><span class="rule"></span><span>{t('stats.composition')}</span></h2>
      <div class="grid3">
        <div class="card tile rise" style="--i:7"><span class="tiny">{t('stats.leanMass')}</span><span class="num-xl tv"><CountUp value={lbm} format={one} /></span><span class="tsub">{t('common.kg')}</span></div>
        <div class="card tile rise" style="--i:8"><span class="tiny">{t('stats.fatMass')}</span><span class="num-xl tv"><CountUp value={p.w - lbm} format={one} /></span><span class="tsub">{t('common.kg')}</span></div>
        <div class="card tile rise" style="--i:9"><span class="tiny">{t('stats.bmr')}</span><span class="num-xl tv"><CountUp value={b.avg} format={int} /></span><span class="tsub">{t('stats.bmrSub', { m: int(b.mifflin), k: int(b.katch) })}</span></div>
      </div>

      <h2 class="section rise" style="--i:10"><span class="num">03</span><span class="rule"></span><span>{t('stats.ffmiScale')}</span></h2>
      <section class="card rise" style="--i:10" aria-label="FFMI">
        {#if db.setupDone}<div class="sticker"><b class="band">{t('band.' + band)}</b></div>{/if}
        <div class="card-body">
          <div class="row base">
            <span class="num-xl hero"><CountUp value={ff.value} format={one} /></span>
            <span class="muted small">{t('stats.normalised', { value: one(ff.normalised) })}</span>
          </div>
          <div class="scale" use:reveal>
            <div class="zones">
              {#each [[2, 'var(--zone-1)'], [2, 'var(--zone-2)'], [2, 'var(--zone-3)'], [1, 'var(--zone-4)'], [2, 'var(--zone-5)'], [3, 'var(--zone-6)']] as z}<span style="flex:{z[0]}; background:{z[1]}"></span>{/each}
            </div>
            <span class="mtrack" style="--x:{clamp((ff.value - 16) / 12, 0, 1)}"><span class="marker"></span></span>
          </div>
          <div class="ticks label">{#each [16, 18, 20, 22, 23, 25, 28] as n}<span>{n}</span>{/each}</div>
          <p class="note">{t('stats.ffmiNote')}</p>
        </div>
      </section>

      <button class="btn" onclick={() => goPage('burn')}><Icon name="back" size={18} stroke={2.6} />{t('stats.burnTarget')}</button>
    </div>
  {/if}
</Screen>

<style>
  .titles { display: flex; flex-direction: column; gap: 6px; }
  .base { align-items: baseline; gap: 8px; }
  .hero { font-size: 3.5em; color: var(--accent); }
  .up { font-size: 0.9375em; font-weight: 600; text-transform: uppercase; }
  .small { font-size: 0.8125em; font-weight: 600; }
  .week { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; }
  .wcol { display: flex; flex-direction: column; align-items: center; gap: 6px; }
  .wbar-wrap { height: 64px; width: 100%; display: flex; align-items: flex-end; }
  .wbar { width: 100%; height: 100%; border-radius: 8px 8px 4px 4px; transform-origin: bottom; transform: scaleY(0); transition: transform 0.8s var(--ease) calc(0.25s + var(--d) * 60ms), background-color 0.3s; }
  .week:global(.in) .wbar { transform: scaleY(var(--v)); }
  .wday { font-size: 0.6875em; font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase; }
  .wday.gym { color: var(--accent); }
  .wcode { font-size: 0.6875em; font-weight: 700; color: var(--muted); }
  .toggle { min-height: 52px; padding: 0 18px; display: flex; align-items: center; justify-content: space-between; font-family: var(--label); font-size: 0.9375em; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; }
  .chev { color: var(--accent); display: inline-flex; transition: transform 200ms var(--ease); }
  .chev.open { transform: rotate(180deg); }
  .days { gap: 10px; }
  .day { border-radius: 22px; }
  .day.gymday { border-color: var(--accent-a35); }
  .dk { font-size: 1.75em; color: var(--accent); }
  .code { font-size: 0.75em; font-weight: 600; }
  .dname { font-size: 1em; font-weight: 600; text-transform: uppercase; }
  .stackbar { display: flex; gap: 2px; height: 10px; border-radius: 4px; overflow: hidden; width: 100%; transform-origin: left; transform: scaleX(0); transition: transform 0.9s var(--ease) 0.1s; }
  .stackbar:global(.in) { transform: scaleX(var(--w)); }
  .legend { display: flex; flex-wrap: wrap; gap: 6px 14px; padding: 0 4px; }
  .legend span { display: inline-flex; align-items: center; gap: 6px; font-size: 0.75em; color: var(--muted); }
  .legend i { width: 10px; height: 10px; border-radius: 3px; display: inline-block; }
  .target { font-size: 3em; color: var(--accent); }
  .kunit { font-size: 0.35em; color: var(--muted); }
  .mrow { display: flex; flex-direction: column; gap: 6px; padding-top: 10px; border-top: 1px solid var(--line); }
  .mname { flex: 1; font-size: 1em; font-weight: 600; text-transform: uppercase; }
  .mg { font-size: 1.25em; font-weight: 700; }
  .mk { min-width: 96px; text-align: right; font-size: 0.75em; color: var(--muted); }
  .thin { height: 4px; }
  .adj { align-items: center; }
  .cta { box-shadow: none; }
  .tile { padding: 14px 12px; display: flex; flex-direction: column; gap: 4px; border-radius: 20px; }
  .tv { font-size: 1.625em; }
  .tsub { font-size: 0.6875em; color: var(--muted); }
  .band { font-size: 0.9375em; text-transform: uppercase; }
  .scale { position: relative; padding-top: 6px; }
  .zones { display: flex; gap: 3px; height: 14px; }
  .zones span { border-radius: 4px; }
  /* The marker rides a full-width track so it can move with transform (no layout per frame). */
  .mtrack { position: absolute; top: 0; left: 0; right: 0; height: 26px; pointer-events: none; transform: translateX(0); transition: transform 0.6s var(--ease) 0.1s; }
  .scale:global(.in) .mtrack { transform: translateX(calc(var(--x) * 100%)); }
  .scale:global(.settled) .mtrack { transition: transform 0.45s var(--ease); }
  .marker { position: absolute; top: 0; left: -2px; width: 4px; height: 26px; background: var(--text); border-radius: 2px; box-shadow: 0 0 0 2px var(--bg); }
  .ticks { display: flex; justify-content: space-between; font-size: 0.75em; color: var(--muted); font-weight: 600; }
</style>
