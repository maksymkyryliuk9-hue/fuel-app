// How a day is judged against its target, and what the Fuel screen and the weekly chart say about it.
import { clamp } from './calc.js';

export const OVER = 1.05; // above this share of the target a day counts as over

/** Which opening line fits the day: a translation key ending. */
export function dayLead({ logged, pct, isToday }) {
  if (!logged) return isToday ? 'empty' : 'pastEmpty';
  if (pct > OVER) return 'over';
  if (!isToday) return pct < 0.95 ? 'pastUnder' : 'pastHit';
  if (pct < 0.35) return 'start';
  if (pct < 0.8) return 'good';
  return pct < 0.995 ? 'near' : 'done';
}

/**
 * The note under today's board: { key, kcal, left }, or null when there is nothing useful to say.
 * What is already eaten comes first. Pace only matters while there is still a dinner to plan.
 */
export function paceNote({ logged, kcal, target, hour, dinner }) {
  if (!logged) return null;
  const left = target - kcal;
  if (kcal > target * OVER) return { key: 'over', kcal: -left };
  if (kcal >= target * 0.95) return { key: 'atTarget' };
  if (dinner || hour >= 21) return { key: 'left', kcal: left };
  if (hour < 10) return { key: 'morning' };
  const diff = Math.round((kcal - target * clamp((hour - 7) / 15, 0, 1)) / 10) * 10;
  if (diff > 50) return { key: 'ahead', kcal: diff, left };
  if (diff < -50) return { key: 'behind', kcal: -diff };
  return { key: 'onPace' };
}

/** More protein than planned is still a hit; everything else should land near its target. */
export function onTarget(macro, v, target) {
  return macro === 'protein' ? v >= target * 0.95 : Math.abs(v - target) / target <= 0.075;
}

/** Finished days ({ v, target }) of the week: how many hit, and which comment fits the misses. */
export function weekSummary(days, macro) {
  const misses = days.filter((d) => !onTarget(macro, d.v, d.target));
  const hits = days.length - misses.length;
  if (!days.length) return { hits, comment: null };
  const share = hits / days.length;
  if (share >= 0.8) return { hits, comment: 'great' };
  const over = misses.filter((d) => d.v > d.target).length;
  const under = misses.length - over;
  const side = over > under ? 'Over' : under > over ? 'Under' : 'Mixed';
  return { hits, comment: (share >= 0.5 ? 'ok' : 'loose') + side };
}
