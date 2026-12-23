<script>
  import Screen from '../components/Screen.svelte';
  import Seg from '../components/Seg.svelte';
  import Icon from '../components/Icon.svelte';
  import LineChart from '../components/LineChart.svelte';
  import CountUp from '../components/CountUp.svelte';
  import { tick } from 'svelte';
  import { db, applyAdjust, undoAdjust, removeWeight, restoreWeight } from '../lib/store.svelte.js';
  import { ui, t, fmt, openSheet, toast } from '../lib/ui.svelte.js';
  import { sumItems, checkIn, targets, CHECKIN_PAUSE_DAYS } from '../lib/calc.js';
  import { addDays, daysBetween, fromIso } from '../lib/dates.js';

  let { active } = $props();
  let range = $state('3M');
  let metric = $state('weight');
  let allWeighIns = $state(false);
  let allChanges = $state(false);

  const RD = { '7D': 6, '1M': 29, '3M': 90, '6M': 181, '1Y': 364 };
  const D = $derived(RD[range]);
  const start = $derived(addDays(ui.today, -D));

  const calorieDays = $derived(
    Object.entries(db.days)
      .filter(([d, items]) => d >= start && d <= ui.today && items.length)
      .map(([d, items]) => ({ date: d, ...sumItems(items) }))
      .sort((a, b) => (a.date < b.date ? -1 : 1))
  );
  const weighIns = $derived(db.weights.filter((w) => w.date >= start && w.date <= ui.today));

  // Today is still in progress, so calories use finished days when there are any.
  const finished = $derived(calorieDays.some((d) => d.date !== ui.today) ? calorieDays.filter((d) => d.date !== ui.today) : calorieDays);

  // The real entries. Every number on the page comes from these; only the line may be averaged.
  const raw = $derived(
    metric === 'weight'
      ? weighIns.map((w) => ({ date: w.date, y: w.kg }))
      : metric === 'bodyfat'
        ? weighIns.filter((w) => w.bf != null).map((w) => ({ date: w.date, y: w.bf }))
        : finished.map((d) => ({ date: d.date, y: d.kcal }))
  );

  // Long ranges: average into weekly points so the line reads as a trend, not noise.
  const averaged = $derived(D >= 60 && raw.length > 30);
  const points = $derived.by(() => {
    const pts = raw.map((r) => ({ x: daysBetween(start, r.date), y: r.y }));
    if (!averaged) return pts;
    const buckets = new Map();
    for (const p of pts) {
      const k = Math.floor(p.x / 7);
      const b = buckets.get(k) || { x: 0, y: 0, n: 0 };
      b.x += p.x;
      b.y += p.y;
      b.n++;
      buckets.set(k, b);
    }
    return [...buckets.values()].map((b) => ({ x: b.x / b.n, y: b.y / b.n }));
  });

  const unit = $derived(metric === 'weight' ? t('common.kg') : metric === 'bodyfat' ? '%' : t('common.kcal'));
  const fv = (v) => (metric === 'calories' ? fmt().int(v) : fmt().one(v));
  const withUnit = (v) => fv(v) + (metric === 'bodyfat' ? '%' : ' ' + unit);
  const last = $derived(raw[raw.length - 1]);
  // Rounded as shown, so a change too small to show reads as steady.
  const change = $derived(raw.length >= 2 ? Math.round((last.y - raw[0].y) * 10) / 10 || 0 : 0);
  const rangeName = $derived(t('trends.rangeName.' + range));

  const head = $derived.by(() => {
    if (!raw.length) return { lead: t({ weight: 'trends.head.empty', bodyfat: 'trends.head.emptyBodyfat', calories: 'trends.head.emptyCalories' }[metric]), rest: '' };
    if (raw.length === 1) return { lead: withUnit(last.y), rest: t('trends.head.oneRest', { date: dateLong(last.date) }) };
    const over = t('trends.head.over', { range: rangeName });
    const value = fmt().one(Math.abs(change));
    if (metric === 'weight') return { lead: change ? t(change < 0 ? 'trends.head.down' : 'trends.head.up', { value }) : t('trends.head.flat'), rest: over };
    if (metric === 'bodyfat') return { lead: change ? t(change < 0 ? 'trends.head.bfDown' : 'trends.head.bfUp', { value }) : t('trends.head.bfFlat'), rest: over };
    const avg = raw.reduce((s, r) => s + r.y, 0) / raw.length;
    return { lead: t('trends.head.kcal', { value: fmt().int(avg) }), rest: t('trends.head.kcalRest', { range: rangeName }) };
  });

  const avgOf = (k) => (finished.length ? finished.reduce((s, d) => s + d[k], 0) / finished.length : 0);
  const avgK = $derived(avgOf('kcal'));
  const avgP = $derived(avgOf('p'));

  const ci = $derived(checkIn(db.weights, db.profile, ui.today, db.adjustedOn));
  const ciText = $derived.by(() => {
    if (ci.pausedDays) {
      return t('trends.checkIn.paused', { from: dateLong(db.adjustedOn), until: dateLong(addDays(db.adjustedOn, CHECKIN_PAUSE_DAYS)) });
    }
    if (!ci.ready) {
      const need = Math.max(0, 3 - ci.lastCount) + Math.max(0, 3 - ci.prevCount);
      return need > 0 ? t('trends.checkIn.wait', { n: t('pl.weighIns', { n: need }) }) : t('trends.checkIn.waitDays');
    }
    const vars = { actual: fmt().signedTwo(ci.actual), expected: fmt().signedTwo(ci.expected), kcal: fmt().int(Math.abs(ci.suggest)) };
    if (ci.atFloor) return t('trends.checkIn.floor', vars);
    return ci.suggest === 0 ? t('trends.checkIn.onPace', vars) : t(ci.suggest < 0 ? 'trends.checkIn.slow' : 'trends.checkIn.fast', vars);
  });

  let ciCard;
  function apply() {
    const before = applyAdjust(ci.suggest);
    toast(t('trends.checkIn.applied', { kcal: fmt().int(targets(db.profile).kcal) }), { undo: () => undoAdjust(before) });
    ciCard.focus({ preventScroll: true }); // the button is about to go
  }

  const FEW = 5;
  const entries = $derived(db.weights.slice().reverse());
  const shownEntries = $derived(allWeighIns ? entries : entries.slice(0, FEW));
  let logButton;
  async function deleteEntry(e, date) {
    const row = e.currentTarget.closest('li');
    const near = row.nextElementSibling || row.previousElementSibling;
    const token = removeWeight(date);
    if (token) toast(t('trends.weighInDeleted'), { undo: () => restoreWeight(token) });
    await tick();
    // Keep the keyboard's place in the list instead of dropping to the top of the page.
    ((near?.isConnected && near.querySelector('button')) || logButton).focus({ preventScroll: true });
  }

  // Older versions logged every weigh-in as a plan change; those stay out of the list.
  const isWeighIn = (c) => c.kind === 'field' && (c.field === 'w' || c.field === 'bf');
  const changes = $derived(
    db.changes
      .filter((c) => c.date >= start && !isWeighIn(c))
      .slice()
      .reverse()
      .map((c) => ({ ...c, text: changeText(c) }))
  );
  const shownChanges = $derived(allChanges ? changes : changes.slice(0, FEW));

  function changeText(c) {
    const kcal = fmt().int(c.kcal);
    if (c.kind === 'start') return t('change.start', { kcal });
    if (c.kind === 'mode') return t('change.mode', { mode: t('stats.modeName.' + c.mode), kcal });
    if (c.kind === 'adjust') return t('change.adjust', { delta: fmt().signedInt(c.delta), kcal });
    if (c.kind === 'adjustReset') return t('change.adjustReset', { kcal });
    if (c.kind === 'field') {
      const label = c.field === 'sex' ? t('stats.sex') : t('stats.' + ({ h: 'height', age: 'age', workDays: 'workDays', lifts: 'lifting', workSteps: 'workSteps', offSteps: 'offSteps' }[c.field] || c.field));
      const v = (x) => (typeof x === 'number' ? (Number.isInteger(x) ? fmt().int(x) : fmt().one(x)) : t('stats.' + x));
      return t('change.field', { field: label, from: v(c.from), to: v(c.to) });
    }
    return '';
  }

  const ranges = $derived(Object.keys(RD).map((r) => ({ value: r, label: t('trends.range.' + r), aria: `${t('trends.range.' + r)}, ${t('trends.rangeName.' + r)}` })));
  const metrics = ['weight', 'bodyfat', 'calories'];
  const dateShort = (iso) => fmt().date(fromIso(iso), { day: 'numeric', month: 'short' });
  // For dates that end a sentence: short Russian months bring a full stop of their own.
  const dateLong = (iso) => fmt().date(fromIso(iso), { day: 'numeric', month: 'long' });
  // The list reaches back further than a year, so older dates name theirs.
  const dateRow = (iso) => (iso.slice(0, 4) === ui.today.slice(0, 4) ? dateShort(iso) : fmt().date(fromIso(iso), { day: 'numeric', month: 'short', year: 'numeric' }));
</script>

<Screen {active} id="trends" label={t('tab.trends')}>
  <header class="between top rise" style="--i:0">
    <div class="titles">
      <p class="eyebrow-top">{t('trends.eyebrow')}</p>
      <h1 class="page-title">{t('tab.trends')}</h1>
    </div>
    <button class="fab" bind:this={logButton} aria-label={t('trends.logWeighIn')} onclick={() => openSheet('weigh')}><Icon name="scale" size={22} stroke={2.2} /></button>
  </header>

  <p class="headline rise" style="--i:1"><span class="hl">{head.lead}</span> {head.rest}</p>

  <div class="rise" style="--i:2"><Seg options={ranges} value={range} onchange={(v) => (range = v)} label={t('trends.period')} tone="on-bg" /></div>
  <div class="row chips rise" style="--i:2" role="group" aria-label={t('trends.show')}>
    {#each metrics as m (m)}
      <button class="chip" aria-pressed={metric === m} onclick={() => (metric = m)}>{t('trends.metric.' + m)}</button>
    {/each}
  </div>

  <section class="card rise" style="--i:3" aria-label={t('trends.metric.' + metric)}>
    <div class="card-body">
      {#if raw.length}
        <div class="between top-row">
          <span class="now-wrap">
            <span class="num-xl now">{fv(last.y)}<span class="u"> {unit}</span></span>
            <span class="note">{last.date === ui.today ? t('common.today') : dateShort(last.date)}</span>
          </span>
          {#if raw.length >= 2}<span class="tag">{metric === 'calories' ? fmt().signedInt(change) : fmt().signedOne(change)} {unit}</span>{/if}
        </div>
      {/if}
      {#if raw.length >= 2}
        <LineChart
          {points}
          span={D}
          minSpan={metric === 'calories' ? 150 : 0.6}
          label={t('trends.chartLabel', { metric: t('trends.metric.' + metric), range: rangeName, from: fv(raw[0].y), to: fv(last.y) })}
        />
        <div class="between axis">
          <span>{dateShort(start)}</span>
          <span>{t('trends.low', { value: fv(Math.min(...raw.map((r) => r.y))) })} · {t('trends.high', { value: fv(Math.max(...raw.map((r) => r.y))) })}</span>
          <span>{t('common.today')}</span>
        </div>
        {#if averaged}<p class="note">{t('trends.weeklyLine')}</p>{/if}
      {:else}
        <p class="empty">{t((raw.length ? 'trends.oneMore.' : 'trends.empty.') + metric)}</p>
        {#if metric !== 'calories'}
          <button class="btn primary" onclick={() => openSheet('weigh')}><Icon name="scale" size={18} />{t('trends.logWeighIn')}</button>
        {/if}
      {/if}
    </div>
  </section>

  <div class="grid3">
    <div class="card tile rise" style="--i:4"><span class="tiny">{t('trends.avgIntake')}</span><span class="num-xl tv">{#if avgK}<CountUp value={avgK} format={(n) => fmt().int(n)} />{:else}—{/if}</span></div>
    <div class="card tile rise" style="--i:5"><span class="tiny">{t('trends.avgProtein')}</span><span class="num-xl tv">{#if avgP}<CountUp value={avgP} format={(n) => fmt().int(n) + ' ' + t('common.g')} />{:else}—{/if}</span></div>
    <div class="card tile rise" style="--i:6"><span class="tiny">{t('trends.weighIns')}</span><span class="num-xl tv">{weighIns.length}</span></div>
  </div>

  <section class="card checkin rise" style="--i:7" tabindex="-1" bind:this={ciCard} aria-label={t('trends.checkIn')}>
    <div class="card-body">
      <span class="tag" class:outline={!ci.ready || ci.suggest === 0}>{t('trends.checkIn')}</span>
      <p class="ci-text">{ciText}</p>
      {#if ci.ready && ci.suggest !== 0}
        <button class="btn primary" onclick={apply}>{t('trends.checkIn.apply', { kcal: fmt().signedInt(ci.suggest) })}</button>
      {/if}
    </div>
  </section>

  {#if entries.length}
    <h2 class="section rise" style="--i:8"><span class="num">01</span><span class="rule"></span><span>{t('trends.weighInList')}</span></h2>
    <div class="card rise" style="--i:8">
      <ul class="entries">
        {#each shownEntries as w (w.date)}
          <li>
            <span class="label edate">{dateRow(w.date)}</span>
            <span class="evals"><b class="label">{fmt().one(w.kg)} {t('common.kg')}</b>{#if w.bf != null}<span class="note">{t('trends.metric.bodyfat')} {fmt().one(w.bf)}%</span>{/if}</span>
            <button class="ebtn" aria-label={t('trends.editWeighIn', { date: dateRow(w.date) })} onclick={() => openSheet('weigh', { date: w.date, edit: true })}><Icon name="edit" size={18} /></button>
            <button class="ebtn danger" aria-label={t('trends.deleteWeighIn', { date: dateRow(w.date) })} onclick={(e) => deleteEntry(e, w.date)}><Icon name="trash" size={18} /></button>
          </li>
        {/each}
      </ul>
      {#if entries.length > FEW}
        <button class="card-foot" aria-expanded={allWeighIns} onclick={() => (allWeighIns = !allWeighIns)}>{allWeighIns ? t('trends.showLess') : t('trends.showAll', { n: fmt().int(entries.length) })}<span class="chev" class:open={allWeighIns}><Icon name="chevD" size={18} /></span></button>
      {/if}
    </div>
  {/if}

  <h2 class="section rise" style="--i:8"><span class="num">{entries.length ? '02' : '01'}</span><span class="rule"></span><span>{t('trends.changes')}</span></h2>
  <div class="stack changes">
    {#each shownChanges as c, i (c.date + c.kind + i)}
      <div class="card change rise" style="--i:{9 + Math.min(i, 4)}">
        <span class="num-xl cdate">{dateShort(c.date)}</span>
        <div class="cbody">
          <span class="tag" class:outline={c.kind !== 'mode' && c.kind !== 'adjust'}>{t('change.tag.' + (c.kind === 'adjustReset' ? 'adjust' : c.kind))}</span>
          <span class="ctext">{c.text}</span>
        </div>
      </div>
    {:else}
      <p class="dashed nochanges">{t('trends.noChanges')}</p>
    {/each}
    {#if changes.length > FEW}
      <button class="btn" aria-expanded={allChanges} onclick={() => (allChanges = !allChanges)}>{allChanges ? t('trends.showLess') : t('trends.showAll', { n: fmt().int(changes.length) })}</button>
    {/if}
  </div>
</Screen>

<style>
  .top { align-items: flex-end; }
  .titles { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  .tile .tiny { overflow-wrap: anywhere; hyphens: auto; }
  .chips { flex-wrap: wrap; gap: 8px; }
  .top-row { flex-wrap: wrap; }
  .now-wrap { display: flex; flex-direction: column; gap: 6px; }
  .now { font-size: 2.5em; }
  .u { font-size: 0.4em; color: var(--muted); }
  .axis { font-size: 0.6875em; color: var(--muted); font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; }
  .empty { margin: 0; color: var(--muted); line-height: 1.45; }
  .tile { padding: 14px 12px; display: flex; flex-direction: column; gap: 4px; border-radius: 20px; }
  .tv { font-size: 1.625em; }
  .ci-text { margin: 0; line-height: 1.45; }
  .checkin .tag { align-self: flex-start; }
  .checkin:focus { outline: none; }
  .entries { list-style: none; margin: 0; padding: 4px 6px 4px 16px; }
  .entries li { display: flex; align-items: center; gap: 4px; min-height: 52px; }
  .entries li + li { border-top: 1px solid var(--line); }
  .edate { flex: 0 0 4.6em; font-size: 0.875em; font-weight: 600; color: var(--muted); }
  .evals { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 10px; }
  .ebtn { width: 44px; height: 44px; border: 0; background: transparent; color: var(--muted); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .ebtn.danger { color: var(--warn-text); }
  .chev { color: var(--accent); display: inline-flex; transition: transform 200ms var(--ease); }
  .chev.open { transform: rotate(180deg); }
  .changes { gap: 10px; }
  .change { border-radius: 20px; padding: 14px 16px; display: flex; gap: 14px; align-items: flex-start; }
  .cdate { width: 58px; flex-shrink: 0; font-size: 1.125em; line-height: 1.1; color: var(--accent); text-transform: uppercase; }
  .cbody { display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
  .ctext { font-size: 0.875em; line-height: 1.4; }
  .nochanges { margin: 0; padding: 16px; font-size: 0.875em; }
</style>
