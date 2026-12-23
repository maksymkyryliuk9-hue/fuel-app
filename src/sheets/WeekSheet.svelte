<script>
  import Sheet from '../components/Sheet.svelte';
  import Seg from '../components/Seg.svelte';
  import CountUp from '../components/CountUp.svelte';
  import { reveal } from '../lib/reveal.js';
  import { db, targetsOn } from '../lib/store.svelte.js';
  import { ui, t, fmt, unitLabel } from '../lib/ui.svelte.js';
  import { sumItems } from '../lib/calc.js';
  import { weekSummary } from '../lib/day.js';
  import { addDays, fromIso } from '../lib/dates.js';

  import { untrack } from 'svelte';
  let { opts } = $props();
  let macro = $state(untrack(() => opts.macro) || 'calories');

  const KEYS = ['calories', 'protein', 'carbs', 'fat'];
  const COLOR = { calories: 'var(--accent)', protein: 'var(--protein)', carbs: 'var(--carbs)', fat: 'var(--fat)' };
  const pick = (tot, k) => (k === 'calories' ? tot.kcal : k === 'protein' ? tot.p : k === 'carbs' ? tot.c : tot.f);

  const goal = (tg, k) => (k === 'calories' ? tg.kcal : tg[k]);

  const unit = $derived(macro === 'calories' ? t('common.kcal') : unitLabel('g'));
  const days = $derived(
    Array.from({ length: 7 }, (_, i) => {
      const date = addDays(ui.today, i - 6);
      const items = db.days[date] || [];
      return { date, logged: items.length > 0, target: goal(targetsOn(date), macro), v: items.length ? pick(sumItems(items), macro) : 0, today: i === 6 };
    })
  );
  const past = $derived(days.filter((d) => d.logged && !d.today));
  const avg = $derived(past.length ? past.reduce((s, d) => s + d.v, 0) / past.length : 0);
  const summary = $derived(weekSummary(past, macro));
  const target = $derived(days[6].target);
  const steady = $derived(days.every((d) => d.target === target));
  const top = $derived(Math.max(...days.flatMap((d) => [d.v, d.target])) * 1.12);
  const dayLabel = (d) => (d.today ? t('week.today') : fmt().date(fromIso(d.date), { weekday: 'short' }).replace('.', ''));
  const val = (v) => fmt().int(v);
  const amount = (v) => val(v) + ' ' + unit;
  const targetText = $derived(t(db.setupDone ? 'week.target' : 'week.targetExample', { value: amount(target) }));
  // Read out in place of the picture. A day's own target is named only when the target changed during the week.
  const spoken = $derived(
    [targetText, ...days.map((d) => {
      const v = d.logged ? amount(d.v) : '—';
      return `${dayLabel(d)} ${steady ? v : t('week.dayTarget', { value: v, target: amount(d.target) })}`;
    })].join('. ')
  );
</script>

<Sheet label={t('fuel.weeklyChart')} eyebrow={t('week.last7')} title={t('macro.' + macro)}>
  <Seg options={KEYS.map((k) => ({ value: k, label: t('macro.' + k) }))} value={macro} onchange={(v) => (macro = v)} label={t('fuel.weeklyChart')} pillColor={COLOR[macro]} />
  <div class="between end">
    <div class="avg">
      <span class="tiny">{t('week.dailyAvg')}</span>
      <span class="num-xl big" style="color:{COLOR[macro]}">{#if past.length}<CountUp value={avg} format={val} /><span class="u"> {unit}</span>{:else}<span class="u none">{t(days[6].logged ? 'week.onlyToday' : 'week.noData')}</span>{/if}</span>
    </div>
    {#if past.length}<span class="tag" style="background:{COLOR[macro]}">{t('week.onTarget', { n: summary.hits, d: past.length })}</span>{/if}
  </div>
  <div class="chart" use:reveal role="img" aria-label={spoken}>
    {#each days as d, i (d.date)}
      <div class="col">
        <div class="target" style="--p:{d.target / top}">{#if d.today}<span>{targetText}</span>{/if}</div>
        <div class="bar" class:today={d.today} style="--v:{d.v / top}; --d:{i}; background:{COLOR[macro]}"></div>
      </div>
    {/each}
  </div>
  <div class="labels">{#each days as d (d.date)}<span>{dayLabel(d)}</span>{/each}</div>
  {#if summary.comment}<p class="note">{t('week.comment.' + summary.comment)}</p>{/if}
</Sheet>

<style>
  .end { align-items: flex-end; }
  .avg { display: flex; flex-direction: column; gap: 4px; }
  .big { font-size: 2.75em; }
  .u { font-size: 0.35em; color: var(--muted); }
  .u.none { display: block; line-height: 1.35; font-size: 0.3em; font-family: var(--body); font-weight: 600; }
  .chart { position: relative; height: 190px; display: flex; align-items: flex-end; gap: 10px; border-bottom: 1px solid var(--line); }
  .col { position: relative; flex: 1; min-width: 0; height: 100%; display: flex; align-items: flex-end; }
  .bar { width: 100%; height: 100%; border-radius: 10px 10px 4px 4px; transform-origin: bottom; transform: scaleY(0); transition: transform 0.6s var(--ease) calc(0.1s + var(--d) * 30ms), background-color var(--quick); }
  .chart:global(.in) .bar { transform: scaleY(var(--v)); }
  /* After the first reveal, switching macro updates the bars together and quickly. */
  .chart:global(.settled) .bar { transition: transform 280ms var(--ease), background-color var(--quick); }
  .bar.today { opacity: 0.45; }
  /* Each day carries its own piece of the line, so a target that changed during the week shows as a step. */
  .target { position: absolute; left: -5px; right: -5px; bottom: 0; border-top: 2px dashed var(--text); opacity: 0.6; z-index: 1; transform: translateY(calc(var(--p) * -190px)); transition: transform 280ms var(--ease); }
  .target span { position: absolute; right: 5px; white-space: nowrap; bottom: 4px; font-size: 0.6875em; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; background: var(--sheet); padding: 0 6px; }
  .labels { display: flex; gap: 10px; margin-top: -8px; }
  .labels span { flex: 1; text-align: center; font-size: 0.6875em; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase; color: var(--muted); }
</style>
