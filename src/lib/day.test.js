import { describe, it, expect } from 'vitest';
import { dayLead, paceNote, weekSummary } from './day.js';

const note = (o) => paceNote({ logged: true, target: 3000, hour: 15, dinner: false, ...o })?.key;

describe('pace note', () => {
  it('says nothing for a day without food', () => {
    expect(paceNote({ logged: false, kcal: 0, target: 3000, hour: 18, dinner: false })).toBe(null);
  });
  it('puts being over or at the target before anything about dinner or the hour', () => {
    for (const hour of [9, 13, 20, 23]) {
      expect(note({ kcal: 4500, hour })).toBe('over');
      expect(note({ kcal: 3000, hour })).toBe('atTarget');
    }
  });
  it('only states what is left once the day is winding down', () => {
    expect(paceNote({ logged: true, kcal: 900, target: 3000, hour: 21, dinner: false })).toEqual({ key: 'left', kcal: 2100 });
    expect(note({ kcal: 2000, hour: 18, dinner: true })).toBe('left');
  });
  it('gives pace advice during the day', () => {
    expect(note({ kcal: 300, hour: 8 })).toBe('morning');
    expect(note({ kcal: 2200 })).toBe('ahead');
    expect(note({ kcal: 500 })).toBe('behind');
    expect(note({ kcal: 1600 })).toBe('onPace');
  });
});

it('the opening line knows over from reached, and today from a finished day', () => {
  const lead = (pct, isToday = true, logged = true) => dayLead({ pct, isToday, logged });
  expect([lead(0.2), lead(0.5), lead(0.9), lead(1), lead(1.06)]).toEqual(['start', 'good', 'near', 'done', 'over']);
  expect([lead(0.74, false), lead(1, false), lead(1.4, false), lead(0, false, false)]).toEqual(['pastUnder', 'pastHit', 'over', 'pastEmpty']);
});

describe('week summary', () => {
  const week = (...v) => v.map((x) => ({ v: x, target: 3000 }));
  it('names the side the misses fell on', () => {
    expect(weekSummary(week(3000, 3000, 3000, 3000, 4300, 4300), 'calories')).toEqual({ hits: 4, comment: 'okOver' });
    expect(weekSummary(week(3000, 3000, 2000), 'calories').comment).toBe('okUnder');
    expect(weekSummary(week(2000, 4000), 'calories').comment).toBe('looseMixed');
    expect(weekSummary(week(3000), 'calories').comment).toBe('great');
    expect(weekSummary([], 'calories')).toEqual({ hits: 0, comment: null });
  });
  it('judges each day by its own target, and never counts extra protein as a miss', () => {
    expect(weekSummary([{ v: 3000, target: 3000 }, { v: 2500, target: 2500 }], 'calories').hits).toBe(2);
    expect(weekSummary([{ v: 260, target: 180 }], 'protein').hits).toBe(1);
  });
});
