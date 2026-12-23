import { describe, it, expect } from 'vitest';
import { newDraft, readDraft, readNumber, missing, draftProfile, goalAllowed } from './setup.js';
import { DEFAULT_PROFILE } from './calc.js';

const filled = { ...newDraft(DEFAULT_PROFILE), sex: 'female', age: '35', h: '165', w: '65,4' };

describe('setup draft', () => {
  it('never offers the example body as the person’s own', () => {
    const d = newDraft(DEFAULT_PROFILE);
    expect([d.sex, d.age, d.h, d.w, d.bf]).toEqual(['', '', '', '', '']);
    expect(newDraft({ ...DEFAULT_PROFILE, job: undefined }).job).toBe('desk');
    expect(missing(d, 0)).toEqual(['sex', 'age', 'h', 'w']);
    expect(missing(d, 1)).toEqual([]);
  });

  it('keeps numbers already changed in Stats', () => {
    expect(newDraft({ ...DEFAULT_PROFILE, w: 70, mode: 'cut' })).toMatchObject({ w: '70', mode: 'cut', h: '' });
  });

  it('comes back as it was left, and survives damaged data', () => {
    expect(readDraft({ ...filled, page: 1 }, DEFAULT_PROFILE)).toEqual({ ...filled, page: 1 });
    expect(newDraft({ ...DEFAULT_PROFILE, mode: 'custom', custom: { delta: -600 } }).mode).toBe('cut');
    expect(readDraft({ page: 9, sex: 5, w: null, mode: 'toString' }, DEFAULT_PROFILE)).toEqual(newDraft(DEFAULT_PROFILE));
  });

  it('reads numbers the way people type them', () => {
    expect(readNumber('w', '65,4')).toBe(65.4);
    expect(readNumber('workSteps', '12,000')).toBe(12000);
    expect(readNumber('workSteps', '7 300')).toBe(7300);
    expect(readNumber('h', '20')).toBe(null);
    expect(readNumber('age', 'abc')).toBe(null);
    expect(readNumber('age', '')).toBe(null);
  });

  it('uses a typical body fat when it is skipped, and rejects a wrong one', () => {
    expect(draftProfile(filled)).toMatchObject({ sex: 'female', age: 35, h: 165, w: 65.4, bf: 30, job: 'desk', mode: 'maint' });
    expect(missing({ ...filled, bf: '99' }, 0)).toEqual(['bf']);
  });

  it('has no deficit under 18', () => {
    expect(goalAllowed('cut', 17)).toBe(false);
    expect(goalAllowed('maint', 17)).toBe(true);
    expect(goalAllowed('cut', 18)).toBe(true);
    expect(draftProfile({ ...filled, age: '16', mode: 'cut' }).mode).toBe('maint');
  });
});
