<script>
  import Screen from '../components/Screen.svelte';
  import Seg from '../components/Seg.svelte';
  import EditCard from '../components/EditCard.svelte';
  import CountUp from '../components/CountUp.svelte';
  import Icon from '../components/Icon.svelte';
  import { reveal } from '../lib/reveal.js';
  import { db, setMode, resetAdjust, setProfileField } from '../lib/store.svelte.js';
  import { ui, t, tSplit, fmt, openSheet, planName } from '../lib/ui.svelte.js';
  import { FIELDS } from '../lib/fields.js';
  import { ADULT, JOBS, MODES, MIN_KCAL, REF_LEAN, dayTypes, maintenance, targets, weekPlan, stepRate, leanMass, bmr, ffmi, ffmiBand, ffmiScale } from '../lib/calc.js';
  import { toInput } from '../lib/num.js';

  let { active } = $props();
  let breakdown = $state(false);

  const p = $derived(db.profile);
  const tg = $derived(targets(p));
  const minor = $derived(p.age < ADULT);
  const maint = $derived(maintenance(p));
  const days = $derived(dayTypes(p));
  const plan = $derived(weekPlan(p));
  const totals = $derived(Object.values(days).map((d) => d.total));
  const maxType = $derived(Math.max(...totals));
  // The week card is about the days this person really has, not every possible kind of day.
  const maxDay = $derived(Math.max(...plan.map((d) => d.total)));
  const minDay = $derived(Math.min(...plan.map((d) => d.total)));
  const kind = (d) => (d.gym ? 'gym' : d.work ? 'work' : 'off');
  const kinds = $derived(['gym', 'work', 'off'].filter((k) => plan.some((d) => kind(d) === k)));
  const b = $derived(bmr(p));
  const lbm = $derived(leanMass(p));
  const ff = $derived(ffmi(p));
  const scale = $derived(ffmiScale(p.sex));
  const band = $derived(ffmiBand(ff.value, p.sex));

  const int = (n) => fmt().int(n);
  const one = (n) => fmt().one(n);

  const KIND_COLOR = { gym: 'var(--accent)', work: 'var(--text)', off: 'var(--muted)' };
  const PARTS = [
    { k: 'bmr', color: 'var(--muted)' },
    { k: 'neat', color: '#c4c4ca' },
    { k: 'steps', color: 'var(--fat)' },
    { k: 'labour', color: 'var(--protein)' },
    { k: 'lift', color: 'var(--accent)' },
    { k: 'tef', color: 'var(--text)' }
  ];
  const DAYS = ['work', 'workGym', 'off', 'offGym'];

  /** The parts of one kind of day, in whole kcal that add up to the total shown above them. */
  function partsOf(k) {
    const { parts, total } = days[k];
    const steps = int(k.startsWith('work') ? p.workSteps : p.offSteps);
    const list = PARTS.filter((s) => parts[s.k] > 0).map((s) => ({
      ...s,
      kcal: Math.round(parts[s.k]),
      label: t('stats.seg.' + (s.k === 'labour' ? p.job : s.k), { steps })
    }));
    list[list.length - 1].kcal += Math.round(total) - list.reduce((sum, s) => sum + s.kcal, 0);
    return list;
  }
  const WEEKDAYS = $derived(Array.from({ length: 7 }, (_, i) => fmt().date(new Date(2024, 0, 1 + i), { weekday: 'short' }).replace('.', '')));

  const fieldText = (k) => {
    const f = FIELDS[k];
    const v = p[k];
    return k.endsWith('Steps') ? int(v) : f.dp ? one(v) : String(v);
  };
  const edit = (field) => () => openSheet('edit', { field });

  const modes = $derived(
    Object.entries(MODES).map(([m, { deficit }]) => ({
      value: m,
      label: t('stats.mode.' + m),
      sub: deficit ? fmt().signedInt(-deficit) : '0',
      disabled: minor && deficit > 0
    }))
  );
  const jobs = $derived(Object.keys(JOBS).map((j) => ({ value: j, label: t('stats.' + j) })));
  const limitText = $derived.by(() => {
    if (tg.limit === 'age') return t('stats.limit.age');
    if (tg.limit !== 'min') return '';
    return maint > MIN_KCAL[p.sex] ? t('stats.limit.min', { min: int(MIN_KCAL[p.sex]) }) : t('stats.limit.minMaint', { kcal: int(maint) });
  });
  const ffmiTail = $derived(ff.value < scale.edges[3] ? 'low' : tg.weeklyChangeKg < 0 ? 'highCut' : 'high');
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
        {#each [tSplit('stats.burnHead', 'kcal', { kcal: int(maint) + ' ' + t('common.kcal'), mode: planName(tg), target: int(tg.kcal) })] as h}{h[0]}<span class="hl">{h[1]}</span>{h[2]}{/each}
      </p>

      <section class="card rise" style="--i:2" aria-label={t('stats.weeklyAvg')}>
        <div class="sticker"><small>{t('stats.maintain')}</small><b>{int(maint)}</b></div>
        <div class="card-body">
          <span class="tiny beside">{t('stats.weeklyAvg')}</span>
          <div class="row base">
            <span class="num-xl hero"><CountUp value={maint} format={int} /></span>
            <span class="label muted up">{t('stats.kcalDay')}</span>
          </div>
          <div class="week" use:reveal>
            {#each plan as d, i}
              <div class="wcol">
                <div class="wbar-wrap"><div class="wbar" style="--v:{d.total / maxDay}; --d:{i}; background:{KIND_COLOR[kind(d)]}"></div></div>
                <span class="wday" class:gym={d.gym}>{WEEKDAYS[i]}</span>
                <span class="wcode">{d.work ? t('stats.weekCode.work') : t('stats.weekCode.off')}{d.gym ? t('stats.weekCode.gym') : ''}</span>
              </div>
            {/each}
          </div>
          <div class="legend">
            {#each kinds as k (k)}<span><i style="background:{KIND_COLOR[k]}"></i>{t('stats.legend.' + k)}</span>{/each}
          </div>
          <p class="note">{int(minDay) === int(maxDay) ? t('stats.rangeSame', { kcal: int(maint) }) : t('stats.range', { min: int(minDay), max: int(maxDay) })}</p>
        </div>
      </section>

      <h2 class="section rise" style="--i:3"><span class="num">01</span><span class="rule"></span><span>{t('stats.yourWeek')}</span></h2>
      <div class="grid2">
        {#each ['workDays', 'lifts', 'workSteps', 'offSteps'] as k, i (k)}
          <EditCard label={t(FIELDS[k].label)} value={fieldText(k)} unit={t(FIELDS[k].unit)} onedit={edit(k)} i={4 + i} />
        {/each}
      </div>
      <section class="card rise" style="--i:8" aria-label={t('stats.job')}>
        <div class="card-body">
          <span class="tiny">{t('stats.job')}</span>
          <Seg options={jobs} value={p.job} onchange={(v) => setProfileField('job', v)} label={t('stats.job')} />
          <p class="note">{t('stats.jobNote.' + p.job, { kcal: JOBS[p.job] })}</p>
        </div>
      </section>

      <h2 class="section rise" style="--i:8"><span class="num">02</span><span class="rule"></span><span>{t('stats.dayBurns')}</span></h2>
      <button class="card toggle rise" style="--i:8" aria-expanded={breakdown} onclick={() => (breakdown = !breakdown)}>
        <span>{breakdown ? t('stats.hideBreakdown') : t('stats.showBreakdown')}</span>
        <span class="chev" class:open={breakdown}><Icon name="chevD" size={18} stroke={2.4} /></span>
      </button>
      {#if breakdown}
        <div class="stack days">
          {#each DAYS as k (k)}
            {@const parts = partsOf(k)}
            <div class="card day" class:gymday={k.endsWith('Gym')}>
              <div class="card-body">
                <div class="between">
                  <span class="label dname">{t('stats.day.' + k)}</span>
                  <span class="num-xl dk">{int(days[k].total)}<span class="kunit"> {t('common.kcal').toUpperCase()}</span></span>
                </div>
                <div class="stackbar" use:reveal style="--w:{days[k].total / maxType}" aria-hidden="true">
                  {#each parts as s (s.k)}<span style="flex:{s.kcal}; background:{s.color}"></span>{/each}
                </div>
                <ul class="parts">
                  {#each parts as s (s.k)}
                    <li><i style="background:{s.color}"></i><span>{s.label}</span><b>{int(s.kcal)} {t('common.kcal')}</b></li>
                  {/each}
                </ul>
              </div>
            </div>
          {/each}
          <p class="note">{t('stats.formula', { rate: Math.round(stepRate(p)) })}</p>
        </div>
      {/if}

      <h2 class="section rise" style="--i:9"><span class="num">03</span><span class="rule"></span><span>{t('stats.dailyTarget')}</span></h2>
      <section class="card rise" style="--i:9" aria-label={t('stats.dailyTarget')}>
        <div class="card-body">
          <div class="row modes">
            <Seg options={modes} value={tg.mode} onchange={setMode} label={t('stats.dailyTarget')} />
            <button class="icon-btn own" class:on={tg.mode === 'custom'} aria-label={t(tg.mode === 'custom' ? 'target.edit' : 'target.add')} onclick={() => openSheet('target')}>
              <Icon name={tg.mode === 'custom' ? 'edit' : 'plus'} size={20} stroke={2.6} />
            </button>
          </div>
          {#if tg.intensity}
            <div class="row ownrow">
              <span class="tag">{planName(tg)}</span>
              <span class="note">{t(p.custom.delta < 0 ? 'target.below' : p.custom.delta ? 'target.above' : 'target.level', { kcal: int(Math.abs(p.custom.delta)) })}</span>
            </div>
          {/if}
          {#if limitText}<p class="limit" role="status">{limitText}</p>{/if}
          <div class="between trow">
            <span class="num-xl target"><CountUp value={tg.kcal} format={int} /><span class="kunit"> {t('common.kcal').toUpperCase()}</span></span>
            <span class="tag outline pace">{tg.weeklyChangeKg ? t('stats.pace', { kg: fmt().signedTwo(tg.weeklyChangeKg) }) : t('stats.hold')}</span>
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
          {#if p.adjust && !(minor && p.adjust < 0)}
            <div class="between adj">
              <p class="note">{t('stats.adjustNote', { kcal: fmt().signedInt(p.adjust) })}</p>
              <button class="chip" onclick={resetAdjust}>{t('stats.adjustReset')}</button>
            </div>
          {/if}
          <p class="note">{tg.mode === 'custom' ? t('target.note') : t('stats.targetNote', { rate: one(MODES[tg.mode].protein / REF_LEAN) })}</p>
        </div>
      </section>

      <button class="btn primary cta rise" style="--i:10" onclick={() => goPage('body')}>{t('stats.bodyFfmi')}<Icon name="arrow" size={18} stroke={2.6} /></button>
    </div>
  {:else}
    <div class="stack" role="tabpanel" id="stats-panel" aria-label={pages.find((x) => x.value === ui.statsPage).label}>
      {#if db.setupDone}
      <p class="headline rise" style="--i:1">
        {#each [tSplit('stats.ffmiHead', 'value', { value: one(ff.value), band: t('band.' + band).toLowerCase() })] as h}{h[0]}<span class="hl">{h[1]}</span>{h[2]}{/each}
        {t('stats.ffmiTail.' + ffmiTail)}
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
        <div class="card-body">
          <div class="row base under">
            <span class="num-xl hero"><CountUp value={ff.value} format={one} /></span>
            <span class="muted small">{t('stats.normalised', { value: one(ff.normalised) })}</span>
          </div>
          <div class="scale" use:reveal>
            <div class="zones">
              {#each scale.bands as z, i (z.key)}<span style="left:{z.from * 100}%; width:calc({(z.to - z.from) * 100}% - 3px); background:var(--zone-{i + 1})"></span>{/each}
            </div>
            <span class="mtrack" style="--x:{scale.at(ff.value)}"><span class="marker"></span><b class="band">{t('band.' + band)}</b></span>
          </div>
          <div class="ticks label">{#each scale.edges as n (n)}<span style="left:{scale.at(n) * 100}%">{toInput(n, 1, db.settings.lang)}</span>{/each}</div>
          <p class="note">{t('stats.ffmiNote.' + (p.sex === 'female' ? 'female' : 'male'))}</p>
        </div>
      </section>

      <button class="btn" onclick={() => goPage('burn')}><Icon name="back" size={18} stroke={2.6} />{t('stats.burnTarget')}</button>
    </div>
  {/if}
</Screen>

<style>
  .titles { display: flex; flex-direction: column; gap: 6px; }
  .base { align-items: baseline; gap: 8px; }
  /* Leaves room for the sticker in the card's top right corner. */
  .beside { padding-right: 11.5em; }
  .hero { font-size: 3.5em; color: var(--accent); }
  .up { font-size: 0.9375em; font-weight: 600; text-transform: uppercase; }
  .small { font-size: 0.8125em; font-weight: 600; }
  .week { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; }
  .wcol { display: flex; flex-direction: column; align-items: center; gap: 6px; }
  .wbar-wrap { height: 64px; width: 100%; display: flex; align-items: flex-end; }
  .wbar { width: 100%; height: 100%; border-radius: 8px 8px 4px 4px; transform-origin: bottom; transform: scaleY(0); transition: transform 0.8s var(--ease) calc(0.25s + var(--d) * 60ms), background-color 0.3s; }
  .week:global(.in) .wbar { transform: scaleY(var(--v)); }
  .wday { font-size: 0.75em; font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase; }
  .wday.gym { color: var(--accent); }
  .wcode { font-size: 0.75em; font-weight: 700; color: var(--muted); }
  .toggle { min-height: 52px; padding: 0 18px; display: flex; align-items: center; justify-content: space-between; font-family: var(--label); font-size: 0.9375em; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; }
  .chev { color: var(--accent); display: inline-flex; transition: transform 200ms var(--ease); }
  .chev.open { transform: rotate(180deg); }
  .days { gap: 10px; }
  .day { border-radius: 22px; }
  .day.gymday { border-color: var(--accent-a35); }
  .dk { font-size: 1.75em; color: var(--accent); }
  .dname { font-size: 1em; font-weight: 600; text-transform: uppercase; }
  .stackbar { display: flex; gap: 2px; height: 10px; border-radius: 4px; overflow: hidden; width: 100%; transform-origin: left; transform: scaleX(0); transition: transform 0.9s var(--ease) 0.1s; }
  .stackbar:global(.in) { transform: scaleX(var(--w)); }
  .parts { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
  .parts li { display: flex; align-items: baseline; gap: 8px; font-size: 0.8125em; }
  .parts span { flex: 1; min-width: 0; }
  .parts b { white-space: nowrap; }
  .legend { display: flex; flex-wrap: wrap; gap: 6px 14px; }
  .legend span { display: inline-flex; align-items: center; gap: 6px; font-size: 0.75em; color: var(--muted); }
  .legend i, .parts i { flex-shrink: 0; width: 10px; height: 10px; border-radius: 3px; display: inline-block; }
  .target { font-size: 3em; color: var(--accent); }
  .kunit { margin-left: 0.3em; font-size: 0.35em; color: var(--muted); }
  .under { padding-top: 10px; }
  .trow, .mrow .row { flex-wrap: wrap; }
  .pace { white-space: nowrap; }
  .modes { gap: 8px; }
  .modes :global(.seg) { flex: 1; min-width: 0; }
  .own { width: 52px; height: 52px; border-radius: 26px; border-color: var(--line-2); background: var(--bg); color: var(--accent); }
  .own.on { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); }
  @media (max-width: 340px) { .modes { gap: 6px; } .own { width: 44px; height: 44px; border-radius: 22px; } }
  .ownrow { flex-wrap: wrap; gap: 6px 10px; }
  .limit { margin: 0; font-size: 0.875em; line-height: 1.4; }
  .mrow { display: flex; flex-direction: column; gap: 6px; padding-top: 10px; border-top: 1px solid var(--line); }
  .mname { flex: 1; font-size: 1em; font-weight: 600; text-transform: uppercase; }
  .mg { font-size: 1.25em; font-weight: 700; white-space: nowrap; }
  .mk { min-width: 96px; margin-left: auto; white-space: nowrap; text-align: right; font-size: 0.75em; color: var(--muted); }
  .thin { height: 4px; }
  .adj { align-items: center; }
  .cta { box-shadow: none; }
  .tile { padding: 14px 12px; display: flex; flex-direction: column; gap: 4px; border-radius: 20px; }
  .tv { font-size: 1.625em; }
  .tsub { font-size: 0.75em; color: var(--muted); }
  .scale { position: relative; padding-top: calc(1.4em + 10px); }
  .zones { position: relative; height: 14px; }
  .zones span { position: absolute; top: 0; bottom: 0; border-radius: 4px; }
  /* The marker rides a full-width track so it can move with transform (no layout per frame). */
  .mtrack { position: absolute; bottom: -6px; left: 0; right: 0; height: 26px; pointer-events: none; transform: translateX(0); transition: transform 0.6s var(--ease) 0.1s; }
  .scale:global(.in) .mtrack { transform: translateX(calc(var(--x) * 100%)); }
  .scale:global(.settled) .mtrack { transition: transform 0.45s var(--ease); }
  .marker { position: absolute; top: 0; left: -2px; width: 4px; height: 26px; background: var(--text); border-radius: 2px; box-shadow: 0 0 0 2px var(--bg); }
  /* Slides back by its own width the further right the marker is, so it stays inside the card at both ends. */
  .band { position: absolute; left: 0; bottom: calc(100% + 4px); transform: translateX(calc(var(--x) * -100%)); font-family: var(--label); font-size: 1em; line-height: 1.2; letter-spacing: 0.04em; text-transform: uppercase; white-space: nowrap; color: var(--accent); }
  .ticks { position: relative; height: 1.3em; margin-top: -6px; font-size: 0.75em; color: var(--muted); font-weight: 600; }
  .ticks span { position: absolute; transform: translateX(-50%); }
  .ticks span:first-child { transform: none; }
  .ticks span:last-child { transform: translateX(-100%); }
</style>
