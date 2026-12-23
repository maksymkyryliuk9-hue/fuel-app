<script>
  import Screen from '../components/Screen.svelte';
  import Icon from '../components/Icon.svelte';
  import Ring from '../components/Ring.svelte';
  import CountUp from '../components/CountUp.svelte';
  import { tick } from 'svelte';
  import { reveal } from '../lib/reveal.js';
  import { db, targetsOn } from '../lib/store.svelte.js';
  import { ui, t, fmt, openSheet, unitLabel } from '../lib/ui.svelte.js';
  import { sumItems, itemTotals, clamp } from '../lib/calc.js';
  import { dayLead, paceNote, OVER } from '../lib/day.js';
  import { addDays, fromIso } from '../lib/dates.js';

  let { active } = $props();

  const tg = $derived(targetsOn(ui.date));
  const items = $derived(db.days[ui.date] || []);
  const tot = $derived(sumItems(items));
  const isToday = $derived(ui.date === ui.today);
  const pct = $derived(tot.kcal / tg.kcal);
  const over = $derived(pct > OVER);
  const example = $derived(!db.setupDone);

  // Clock for the pace comment (minute resolution is enough).
  let now = $state(new Date());
  $effect(() => {
    const id = setInterval(() => (now = new Date()), 60000);
    return () => clearInterval(id);
  });

  const dateLabel = $derived.by(() => {
    const d = fmt().date(fromIso(ui.date), { weekday: 'short', day: 'numeric', month: 'short' });
    return isToday ? `${d} · ${fmt().date(now, { hour: '2-digit', minute: '2-digit' })}` : d;
  });

  const lead = $derived(t('fuel.lead.' + dayLead({ logged: items.length > 0, pct, isToday })));
  const rest = $derived.by(() => {
    if (!items.length) return t(isToday ? 'fuel.head.empty' : 'fuel.head.pastEmpty');
    if (!isToday) return t('fuel.head.past', { kcal: int(tot.kcal), target: int(tg.kcal) });
    const g = Math.round(tg.protein - tot.p);
    if (over) return t(g > 0 ? 'fuel.head.over' : 'fuel.head.overProteinDone', { kcal: int(tot.kcal - tg.kcal), g });
    return t(g > 0 ? 'fuel.head.progress' : 'fuel.head.proteinDone', { pct: Math.round(pct * 100), g });
  });

  const footer = $derived.by(() => {
    if (!isToday) {
      if (!items.length) return '';
      const d = tot.kcal - tg.kcal;
      return Math.abs(d) <= tg.kcal * 0.05 ? t('fuel.footer.pastHit') : t('fuel.footer.pastMiss', { kcal: int(Math.abs(d)), dir: t(d > 0 ? 'fuel.dir.over' : 'fuel.dir.under') });
    }
    const n = paceNote({
      logged: items.length > 0,
      kcal: tot.kcal,
      target: tg.kcal,
      hour: now.getHours() + now.getMinutes() / 60,
      dinner: items.some((x) => x.meal === 'dinner')
    });
    return n ? t('fuel.footer.' + n.key, { kcal: int(n.kcal ?? 0), left: int(n.left ?? 0) }) : '';
  });

  // The date label is a native date input under the text: phones open their own picker.
  let dateInput;
  function openPicker(e) {
    try {
      e.currentTarget.showPicker(); // desktop browsers open it only from the small calendar icon otherwise
    } catch {}
  }
  function pickDate(e) {
    const v = e.currentTarget.value;
    if (v && v >= e.currentTarget.min && v <= ui.today) ui.date = v;
  }
  function goToday() {
    ui.date = ui.today;
    dateInput.focus({ preventScroll: true }); // this button is about to disappear
  }

  let exampleBtn = $state();
  async function keepExample() {
    db.setup = { ...db.setup, hidden: true };
    await tick();
    exampleBtn?.focus({ preventScroll: true });
  }

  const MACROS = ['protein', 'carbs', 'fat'];
  const macroRows = $derived(
    MACROS.map((k) => {
      const val = k === 'protein' ? tot.p : k === 'carbs' ? tot.c : tot.f;
      const target = tg[k];
      const tooMuch = k !== 'protein' && val > target * OVER; // extra protein is not a problem
      const left = Math.round(target - val);
      return {
        k,
        val,
        target,
        over: tooMuch,
        pct: Math.round((val / target) * 100),
        v: clamp(val / target, 0, 1),
        note: tooMuch
          ? t('fuel.overBy', { g: Math.round(val - target) })
          : !isToday && !items.length
            ? t('fuel.notLogged')
            : left > 0
              ? t(isToday ? 'fuel.toGo' : 'fuel.short', { g: left })
              : t('fuel.targetHit')
      };
    })
  );

  const MEALS = ['breakfast', 'lunch', 'snack', 'dinner'];
  const columns = $derived(
    MEALS.map((m) => {
      const list = items.filter((x) => x.meal === m).slice().sort((a, b) => (a.time < b.time ? -1 : 1));
      return { m, list, kcal: list.reduce((s, x) => s + itemTotals(x).kcal, 0) };
    })
  );

  const int = (n) => fmt().int(n);
  const amount = (n) => fmt().two(n).replace(/[.,]?0+$/, ''); // up to two decimals, without trailing zeros
</script>

<Screen {active} id="fuel" label={t('tab.fuel')}>
  <header class="between top rise" style="--i:0">
    <div class="titles">
      <div class="daynav">
        <div class="dayrow">
          <button class="nav-btn" aria-label={t('fuel.prevDay')} onclick={() => (ui.date = addDays(ui.date, -1))}><Icon name="chevL" size={16} /></button>
          <div class="eyebrow-top datepick" class:past={!isToday}>
            {#if isToday}<span class="live-dot"></span>{/if}<span aria-hidden="true">{dateLabel}</span>
            <input type="date" aria-label={t('fuel.pickDay')} bind:this={dateInput} value={ui.date} min="2000-01-01" max={ui.today} onclick={openPicker} onchange={pickDate} onblur={(e) => (e.currentTarget.value = ui.date)} />
          </div>
          <button class="nav-btn" aria-label={t('fuel.nextDay')} disabled={isToday} onclick={() => (ui.date = addDays(ui.date, 1))}><Icon name="chevR" size={16} /></button>
        </div>
        {#if !isToday}<button class="chip today" onclick={goToday}>{t('common.today')}</button>{/if}
      </div>
      <h1 class="page-title">{t('tab.fuel')}</h1>
    </div>
    <button class="fab" aria-label={t('fuel.logFood')} onclick={() => openSheet('add')}><Icon name="plus" size={22} stroke={2.6} /></button>
  </header>

  <p class="headline rise" style="--i:1"><span class="hl" class:over>{lead}</span> {rest}</p>

  {#if example && !db.setup?.hidden}
    <div class="card setup rise" style="--i:2">
      <div class="card-body">
        <span class="label setup-t">{t('fuel.setup.title')}</span>
        <p class="note">{t('fuel.setup.body')}</p>
        <div class="row setup-acts">
          <button class="btn primary" onclick={() => openSheet('setup')}>{t(db.setup?.draft ? 'fuel.setup.resume' : 'fuel.setup.cta')}</button>
          <button class="btn" onclick={keepExample}>{t('fuel.setup.dismiss')}</button>
        </div>
      </div>
    </div>
  {:else if example}
    <div class="between example rise" style="--i:2">
      <p class="note">{t('fuel.setup.example')}</p>
      <button class="chip" bind:this={exampleBtn} onclick={() => openSheet('setup')}>{t('fuel.setup.cta')}</button>
    </div>
  {/if}

  <section class="card cal rise" style="--i:2" aria-label={t('fuel.calories')}>
    {#if isToday || items.length}
      <div class="sticker glow" class:warn={over}>
        <b><CountUp value={Math.abs(tg.kcal - tot.kcal)} format={int} /></b>
        <small>{t(tot.kcal > tg.kcal ? 'fuel.over' : isToday ? 'fuel.left' : 'fuel.under')}</small>
      </div>
    {/if}
    <div class="card-body">
      <span class="tag">{t('fuel.calories')}</span>
      <div class="row cal-row">
        <Ring value={pct} color={over ? 'var(--warn)' : 'var(--accent)'}><CountUp value={Math.round(pct * 100)} format={(n) => Math.round(n) + '%'} /></Ring>
        <div class="cal-nums">
          <span class="tiny">{t('fuel.eaten')}</span>
          <span class="num-xl eaten" class:over><CountUp value={tot.kcal} format={int} countIn /></span>
          <span class="of">{example ? t('fuel.ofExample', { target: int(tg.kcal) }) : isToday ? t('fuel.ofTarget', { target: int(tg.kcal), mode: t('stats.modeName.' + db.profile.mode) }) : t('fuel.ofPast', { target: int(tg.kcal) })}</span>
        </div>
      </div>
      <div class="track" use:reveal><div class="fill" style="--v:{clamp(pct, 0, 1)}; background: {over ? 'var(--warn)' : 'var(--accent)'}"></div></div>
    </div>
    <button class="card-foot" onclick={() => openSheet('week', { macro: 'calories' })}><span>{t('fuel.weeklyChart')}</span><Icon name="arrow" size={18} stroke={2.4} /></button>
  </section>

  <h2 class="section rise" style="--i:3"><span class="num">01</span><span class="rule"></span><span>{t(example ? 'fuel.macrosExample' : 'fuel.macros')}</span></h2>
  <div class="grid2">
    {#each macroRows as m, i (m.k)}
      <section class="card macro rise" style="--i:{4 + i}" aria-label={t('macro.' + m.k)}>
        <div class="card-body">
          <div class="between mhead">
            <span class="tag" style="background: var(--{m.k})">{t('macro.' + m.k)}</span>
            <span class="label muted small">{m.pct}%</span>
          </div>
          <div class="row base">
            <span class="num-xl mval" class:over={m.over}><CountUp value={m.val} format={int} /></span>
            <span class="label muted mtarget">/ {int(m.target)} {unitLabel('g').toUpperCase()}</span>
          </div>
          <div class="track" use:reveal><div class="fill" style="--v:{m.v}; background: {m.over ? 'var(--warn)' : `var(--${m.k})`}"></div></div>
          <span class="mnote" class:over={m.over}>{m.note}</span>
        </div>
        <button class="card-foot" aria-label="{t('common.week')}: {t('macro.' + m.k)}" onclick={() => openSheet('week', { macro: m.k })}><span>{t('common.week')}</span><Icon name="arrow" size={16} stroke={2.4} /></button>
      </section>
    {/each}
    <button class="dashed addcard rise" style="--i:7" onclick={() => openSheet('add')}>
      <span class="plus-ring"><Icon name="plus" size={18} stroke={2.6} /></span>
      <span class="label add-t">{t('fuel.addFood')}</span>
      <span class="add-s">{t('fuel.addFoodSub')}</span>
    </button>
  </div>

  <h2 class="section rise" style="--i:8"><span class="num">02</span><span class="rule"></span><span>{isToday ? t('fuel.board') : t('fuel.boardPast')}</span></h2>
  <div class="grid2 board rise" style="--i:9">
    {#each columns as col (col.m)}
      <section class="column" aria-label={t('meal.' + col.m)}>
        <div class="between colhead">
          <h3 class="label">{t('meal.' + col.m)}</h3>
          <span class="label colk" class:on={col.kcal > 0}>{col.kcal ? int(col.kcal) : '—'}</span>
        </div>
        {#each col.list as it (it.id)}
          {@const tt = itemTotals(it)}
          <article class="food">
            <div class="food-body">
              <div class="between">
                <span class="num-xl ftime">{it.time}</span>
                <span class="label muted qty">{it.unit === 'portion' ? '×' + amount(it.qty) : amount(it.qty) + ' ' + unitLabel(it.unit)}</span>
              </div>
              <span class="label fname">{it.name}</span>
              <span class="tag">{int(tt.kcal)} {t('common.kcal')}</span>
              <span class="fmac">{t('macro.short', { p: Math.round(tt.p), c: Math.round(tt.c), f: Math.round(tt.f) })}</span>
            </div>
            <button class="card-foot small-foot" aria-label="{t('fuel.editPortion')}: {it.name}" onclick={() => openSheet('edit', { date: ui.date, itemId: it.id })}><span>{t('fuel.editPortion')}</span><Icon name="edit" size={15} /></button>
          </article>
        {/each}
        <div class="colacts">
          <button class="dashed coladd" aria-label={t('fuel.addTo', { meal: t('meal.' + col.m) })} onclick={() => openSheet('add', { meal: col.m })}>
            <span class="addicon"><Icon name="plus" size={14} stroke={2.6} /></span><span>{t('common.add')}</span>
          </button>
          {#if col.list.length}
            <button class="dashed colsave" aria-label={t('fuel.saveMeal', { meal: t('meal.' + col.m) })} onclick={() => openSheet('saveMeal', { date: ui.date, meal: col.m })}><Icon name="bookmark" size={15} stroke={2.2} /></button>
          {/if}
        </div>
      </section>
    {/each}
  </div>

  {#if footer}<p class="footer rise" style="--i:10">{footer}</p>{/if}
</Screen>

<style>
  .top { align-items: flex-end; }
  .titles { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
  .daynav { display: flex; flex-wrap: wrap; align-items: center; gap: 2px; margin-left: -12px; }
  .dayrow { display: flex; align-items: center; gap: 2px; min-width: 0; }
  .nav-btn { flex-shrink: 0; width: 44px; height: 44px; border: 0; background: transparent; color: var(--muted); display: inline-flex; align-items: center; justify-content: center; border-radius: 22px; }
  .nav-btn:disabled { opacity: 0.3; }
  .datepick { position: relative; min-width: 0; min-height: 44px; }
  .datepick.past { white-space: nowrap; }
  /* Invisible but on top: it takes the tap and the keyboard focus for the label. */
  .datepick input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; padding: 0; border: 0; opacity: 0; font-size: 16px; cursor: pointer; }
  .datepick:has(input:focus-visible) { outline: 2px solid var(--accent); border-radius: 8px; }
  .today { flex-shrink: 0; margin-left: 12px; padding: 0 12px; }
  .example { padding: 0 4px; flex-wrap: wrap; }
  .example .note { flex: 1 1 180px; }
  .setup-acts { flex-wrap: wrap; }
  .setup .setup-t { font-size: 1.125em; font-weight: 700; text-transform: uppercase; }
  .setup .btn { min-height: 44px; font-size: 0.8125em; }
  .cal { overflow: visible; }
  .cal-row { gap: 18px; }
  .cal-nums { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .eaten { font-size: 2.75em; color: var(--accent); }
  .hl.over, .eaten.over { color: var(--warn-text); }
  .sticker.warn { background: var(--warn); color: #fff; box-shadow: 0 0 22px var(--warn-a50); }
  .of { font-size: 0.8125em; font-weight: 600; color: var(--muted); }
  .macro { display: flex; flex-direction: column; }
  .macro .card-body { padding: 14px 14px 12px; gap: 10px; }
  .small { font-size: 0.75em; }
  /* Names and targets move to a line of their own before they break in the middle. */
  .mhead { flex-wrap: wrap; gap: 4px 8px; }
  .macro .tag { white-space: nowrap; letter-spacing: 0.06em; }
  .mtarget { white-space: nowrap; }
  .base { align-items: baseline; flex-wrap: wrap; gap: 4px; }
  .mval { font-size: 2.25em; }
  .mval.over, .mnote.over { color: var(--warn-text); }
  .mnote { font-size: 0.75em; font-weight: 600; color: var(--muted); }
  .addcard { min-height: 150px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 12px; }
  .plus-ring { width: 40px; height: 40px; border-radius: 20px; border: 1.5px solid var(--accent); color: var(--accent); display: inline-flex; align-items: center; justify-content: center; }
  .add-t { font-size: 0.875em; font-weight: 600; letter-spacing: 0.05em; text-transform: uppercase; color: var(--text); }
  .add-s { font-size: 0.6875em; text-align: center; }
  .board { align-items: start; }
  .column { min-width: 0; background: var(--card-2); border: 1px solid var(--line); border-radius: 24px; padding: 10px; display: flex; flex-direction: column; gap: 10px; }
  .colhead { padding: 2px 4px; flex-wrap: wrap; gap: 2px 8px; }
  .colhead h3 { margin: 0; font-size: 1.0625em; font-weight: 700; text-transform: uppercase; }
  .colk { font-size: 0.875em; font-weight: 600; color: var(--muted); }
  .colk.on { color: var(--accent); }
  .food { background: var(--card); border: 1px solid var(--line); border-radius: 18px; overflow: hidden; display: flex; flex-direction: column; }
  .food-body { padding: 12px 12px 10px; display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
  .food-body .between { width: 100%; flex-wrap: wrap; gap: 2px 8px; }
  .ftime { font-size: 1.375em; color: var(--accent); }
  .qty { white-space: nowrap; font-size: 0.75em; font-weight: 600; }
  .fname { font-size: 1em; font-weight: 600; text-transform: uppercase; line-height: 1.15; overflow-wrap: anywhere; }
  .fmac { font-size: 0.6875em; font-weight: 600; color: var(--muted); }
  .small-foot { min-height: 44px; padding: 0 12px; font-size: 0.75em; border-radius: 0; }
  .colacts { display: flex; gap: 6px; }
  .colsave { width: 44px; min-height: 44px; border-radius: 16px; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .addicon { height: 41px; display: inline-flex; align-items: center; }
  /* When the word does not fit beside the plus it wraps to a second, hidden line, leaving just the plus. */
  .coladd { flex: 1; min-width: 0; height: 44px; padding: 0 6px; flex-wrap: wrap; align-content: flex-start; overflow: hidden; border-radius: 16px; display: inline-flex; align-items: center; justify-content: center; gap: 0 6px; font-family: var(--label); font-size: 0.8125em; font-weight: 600; letter-spacing: 0.05em; text-transform: uppercase; }
  .footer { margin: 0 4px; font-size: 0.875em; line-height: 1.45; color: var(--muted); }
</style>
