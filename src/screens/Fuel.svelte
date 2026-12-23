<script>
  import Screen from '../components/Screen.svelte';
  import Icon from '../components/Icon.svelte';
  import Ring from '../components/Ring.svelte';
  import CountUp from '../components/CountUp.svelte';
  import { reveal } from '../lib/reveal.js';
  import { db } from '../lib/store.svelte.js';
  import { ui, t, fmt, openSheet } from '../lib/ui.svelte.js';
  import { targets, sumItems, itemTotals, clamp } from '../lib/calc.js';
  import { addDays, fromIso } from '../lib/dates.js';

  let { active } = $props();

  const tg = $derived(targets(db.profile));
  const items = $derived(db.days[ui.date] || []);
  const tot = $derived(sumItems(items));
  const isToday = $derived(ui.date === ui.today);
  const pct = $derived(tot.kcal / tg.kcal);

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

  const lead = $derived(
    !items.length ? t('fuel.lead.empty') : pct < 0.35 ? t('fuel.lead.start') : pct < 0.8 ? t('fuel.lead.good') : pct <= 1.02 ? t('fuel.lead.near') : t('fuel.lead.done')
  );
  const rest = $derived.by(() => {
    if (!items.length) return t('fuel.head.empty');
    if (!isToday) return t('fuel.head.past', { kcal: fmt().int(tot.kcal), target: fmt().int(tg.kcal) });
    const left = Math.round(tg.protein - tot.p);
    return left > 0 ? t('fuel.head.progress', { pct: Math.round(pct * 100), g: left }) : t('fuel.head.proteinDone', { pct: Math.round(pct * 100) });
  });

  const footer = $derived.by(() => {
    if (!isToday) {
      if (!items.length) return '';
      const d = tot.kcal - tg.kcal;
      return Math.abs(d) <= tg.kcal * 0.05 ? t('fuel.footer.pastHit') : t('fuel.footer.pastMiss', { kcal: fmt().int(Math.abs(d)), dir: t(d > 0 ? 'fuel.dir.over' : 'fuel.dir.under') });
    }
    const h = now.getHours() + now.getMinutes() / 60;
    if (h < 10) return t('fuel.footer.morning');
    const expected = tg.kcal * clamp((h - 7) / 15, 0, 1);
    const diff = Math.round((tot.kcal - expected) / 10) * 10;
    if (diff > 50) return t('fuel.footer.ahead', { kcal: fmt().int(diff), target: fmt().int(tg.kcal) });
    if (diff < -50) return t('fuel.footer.behind', { kcal: fmt().int(-diff) });
    return t('fuel.footer.onPace');
  });

  const MACROS = ['protein', 'carbs', 'fat'];
  const macroRows = $derived(
    MACROS.map((k) => {
      const val = k === 'protein' ? tot.p : k === 'carbs' ? tot.c : tot.f;
      const target = tg[k];
      const over = val > target * 1.05;
      const left = Math.round(target - val);
      return {
        k,
        val,
        target,
        over,
        pct: Math.round((val / target) * 100),
        v: clamp(val / target, 0, 1),
        note: over ? t('fuel.overBy', { g: Math.round(val - target) }) : left > 0 ? t('fuel.toGo', { g: left }) : t('fuel.targetHit')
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
</script>

<Screen {active} id="fuel" label={t('tab.fuel')}>
  <header class="between top rise" style="--i:0">
    <div class="titles">
      <div class="daynav">
        <button class="nav-btn" aria-label={t('fuel.prevDay')} onclick={() => (ui.date = addDays(ui.date, -1))}><Icon name="chevL" size={16} /></button>
        <p class="eyebrow-top">{#if isToday}<span class="live-dot"></span>{/if}{dateLabel}</p>
        <button class="nav-btn" aria-label={t('fuel.nextDay')} disabled={isToday} onclick={() => (ui.date = addDays(ui.date, 1))}><Icon name="chevR" size={16} /></button>
      </div>
      <h1 class="page-title">{t('tab.fuel')}</h1>
    </div>
    <button class="fab" aria-label={t('fuel.logFood')} onclick={() => openSheet('add')}><Icon name="plus" size={22} stroke={2.6} /></button>
  </header>

  <p class="headline rise" style="--i:1"><span class="hl">{lead}</span> {rest}</p>

  {#if !db.setupDone}
    <div class="card setup rise" style="--i:2">
      <div class="card-body">
        <span class="label setup-t">{t('fuel.setup.title')}</span>
        <p class="note">{t('fuel.setup.body')}</p>
        <div class="row">
          <button class="btn primary" onclick={() => { ui.tab = 'stats'; ui.statsPage = 'body'; }}>{t('fuel.setup.cta')}</button>
          <button class="btn" onclick={() => (db.setupDone = true)}>{t('fuel.setup.dismiss')}</button>
        </div>
      </div>
    </div>
  {/if}

  <section class="card cal rise" style="--i:2" aria-label={t('fuel.calories')}>
    <div class="sticker glow">
      <b><CountUp value={Math.abs(tg.kcal - tot.kcal)} format={int} /></b>
      <small>{tot.kcal > tg.kcal ? t('fuel.over') : t('fuel.left')}</small>
    </div>
    <div class="card-body">
      <span class="tag">{t('fuel.calories')}</span>
      <div class="row cal-row">
        <Ring value={pct}><CountUp value={Math.round(pct * 100)} format={(n) => Math.round(n) + '%'} /></Ring>
        <div class="cal-nums">
          <span class="tiny">{t('fuel.eaten')}</span>
          <span class="num-xl eaten"><CountUp value={tot.kcal} format={int} countIn /></span>
          <span class="of">{t('fuel.ofTarget', { target: int(tg.kcal), mode: t('stats.modeName.' + (tg.mode || db.profile.mode)) })}</span>
        </div>
      </div>
      <div class="track" use:reveal><div class="fill" style="--v:{clamp(pct, 0, 1)}; background: {pct > 1.05 ? 'var(--warn)' : 'var(--accent)'}"></div></div>
    </div>
    <button class="card-foot" onclick={() => openSheet('week', { macro: 'calories' })}><span>{t('fuel.weeklyChart')}</span><Icon name="arrow" size={18} stroke={2.4} /></button>
  </section>

  <h2 class="section rise" style="--i:3"><span class="num">01</span><span class="rule"></span><span>{t('fuel.macros')}</span></h2>
  <div class="grid2">
    {#each macroRows as m, i (m.k)}
      <section class="card macro rise" style="--i:{4 + i}" aria-label={t('macro.' + m.k)}>
        <div class="card-body">
          <div class="between">
            <span class="tag" style="background: var(--{m.k})">{t('macro.' + m.k)}</span>
            <span class="label muted small">{m.pct}%</span>
          </div>
          <div class="row base">
            <span class="num-xl mval" class:over={m.over}><CountUp value={m.val} format={int} /></span>
            <span class="label muted">/ {m.target} {t('common.g').toUpperCase()}</span>
          </div>
          <div class="track" use:reveal><div class="fill" style="--v:{m.v}; background: {m.over ? 'var(--warn)' : `var(--${m.k})`}"></div></div>
          <span class="mnote" class:over={m.over}>{m.note}</span>
        </div>
        <button class="card-foot" onclick={() => openSheet('week', { macro: m.k })}><span>{t('common.week')}</span><Icon name="arrow" size={16} stroke={2.4} /></button>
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
                <span class="label muted qty">{it.unit === 'portion' ? '×' + Number(it.qty.toFixed(2)) : it.qty + ' ' + it.unit}</span>
              </div>
              <span class="label fname">{it.name}</span>
              <span class="tag">{int(tt.kcal)} {t('common.kcal')}</span>
              <span class="fmac">{t('macro.short', { p: Math.round(tt.p), c: Math.round(tt.c), f: Math.round(tt.f) })}</span>
            </div>
            <button class="card-foot small-foot" onclick={() => openSheet('edit', { date: ui.date, itemId: it.id })}><span>{t('fuel.editPortion')}</span><Icon name="edit" size={15} /></button>
          </article>
        {/each}
        <div class="colacts">
          <button class="dashed coladd" aria-label={t('fuel.addTo', { meal: t('meal.' + col.m) })} onclick={() => openSheet('add', { meal: col.m })}>
            <Icon name="plus" size={14} stroke={2.6} />{t('common.add')}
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
  .daynav { display: flex; align-items: center; gap: 2px; margin-left: -12px; }
  .nav-btn { width: 44px; height: 44px; border: 0; background: transparent; color: var(--muted); display: inline-flex; align-items: center; justify-content: center; border-radius: 22px; }
  .nav-btn:disabled { opacity: 0.3; }
  .setup .setup-t { font-size: 1.125em; font-weight: 700; text-transform: uppercase; }
  .setup .btn { min-height: 44px; font-size: 0.8125em; }
  .cal { overflow: visible; }
  .cal-row { gap: 18px; }
  .cal-nums { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .eaten { font-size: 2.75em; color: var(--accent); }
  .of { font-size: 0.8125em; font-weight: 600; color: var(--muted); }
  .macro { display: flex; flex-direction: column; }
  .macro .card-body { padding: 14px 14px 12px; gap: 10px; }
  .small { font-size: 0.75em; }
  .base { align-items: baseline; gap: 4px; }
  .mval { font-size: 2.25em; }
  .mval.over, .mnote.over { color: var(--warn-text); }
  .mnote { font-size: 0.75em; font-weight: 600; color: var(--muted); }
  .addcard { min-height: 150px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 12px; }
  .plus-ring { width: 40px; height: 40px; border-radius: 20px; border: 1.5px solid var(--accent); color: var(--accent); display: inline-flex; align-items: center; justify-content: center; }
  .add-t { font-size: 0.875em; font-weight: 600; letter-spacing: 0.05em; text-transform: uppercase; color: var(--text); }
  .add-s { font-size: 0.6875em; text-align: center; }
  .board { align-items: start; }
  .column { min-width: 0; background: var(--card-2); border: 1px solid var(--line); border-radius: 24px; padding: 10px; display: flex; flex-direction: column; gap: 10px; }
  .colhead { padding: 2px 4px; }
  .colhead h3 { margin: 0; font-size: 1.0625em; font-weight: 700; text-transform: uppercase; }
  .colk { font-size: 0.875em; font-weight: 600; color: var(--muted); }
  .colk.on { color: var(--accent); }
  .food { background: var(--card); border: 1px solid var(--line); border-radius: 18px; overflow: hidden; display: flex; flex-direction: column; }
  .food-body { padding: 12px 12px 10px; display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
  .food-body .between { width: 100%; }
  .ftime { font-size: 1.375em; color: var(--accent); }
  .qty { font-size: 0.75em; font-weight: 600; }
  .fname { font-size: 1em; font-weight: 600; text-transform: uppercase; line-height: 1.15; overflow-wrap: anywhere; }
  .fmac { font-size: 0.6875em; font-weight: 600; color: var(--muted); }
  .small-foot { min-height: 44px; padding: 0 12px; font-size: 0.75em; border-radius: 0; }
  .colacts { display: flex; gap: 6px; }
  .colsave { width: 44px; min-height: 44px; border-radius: 16px; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .coladd { flex: 1; min-height: 44px; border-radius: 16px; display: inline-flex; align-items: center; justify-content: center; gap: 6px; font-family: var(--label); font-size: 0.8125em; font-weight: 600; letter-spacing: 0.05em; text-transform: uppercase; }
  .footer { margin: 0 4px; font-size: 0.875em; line-height: 1.45; color: var(--muted); }
</style>
