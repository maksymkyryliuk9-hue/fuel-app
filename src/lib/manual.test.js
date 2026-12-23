import { describe, it, expect } from 'vitest';
import { emptyManual, isEmpty, readManual, manualText, manualPatch } from './manual.js';

const m = (o) => ({ ...emptyManual(), name: 'Wrap', ...o });

describe('readManual', () => {
  it('works calories out from the macros', () => {
    const r = readManual(m({ p: '20', c: '22,5', f: '7' }));
    expect(r).toMatchObject({ ok: true, typed: false, base: { kcal: 233, p: 20, c: 22.5, f: 7 } });
  });

  it('calories alone are enough, and win over the macros', () => {
    expect(readManual(m({ kcal: '250' }))).toMatchObject({ ok: true, base: { kcal: 250, p: 0, c: 0, f: 0 } });
    expect(readManual(m({ kcal: '1,250', p: '10' }))).toMatchObject({ ok: true, typed: true, fromMacros: 40, base: { kcal: 1250, p: 10 } });
  });

  it('names the fields that are not usable', () => {
    expect(readManual(m({ p: '3o', c: '-20', f: '1001', kcal: '10001' })).bad).toEqual(['kcal', 'p', 'c', 'f']);
    expect(readManual(m({ p: '1000', c: '0', kcal: '10000' })).ok).toBe(true);
    expect(readManual(m({ kcal: '0', p: '10' })).bad).toEqual(['kcal']);
  });

  it('says what is missing', () => {
    expect(readManual(m({})).missing).toBe('energy');
    expect(readManual(m({ name: ' ', kcal: '90' })).missing).toBe('name');
    expect(isEmpty(emptyManual())).toBe(true);
    expect(isEmpty(m({}))).toBe(false);
  });
});

describe('editing a food typed by hand', () => {
  const item = { name: 'Wrap', base: { kcal: 233, p: 20.123, c: 22.5, f: 7 } };
  item.base.kcal = item.base.p * 4 + item.base.c * 4 + item.base.f * 9;

  it('opening it changes nothing', () => {
    const text = manualText(item, 'ru');
    expect(text).toEqual({ name: 'Wrap', kcal: '', p: '20,12', c: '22,5', f: '7' });
    expect(manualPatch(item, text, { ...text })).toEqual({});
  });

  it('a changed macro moves the calories; untouched macros keep their exact value', () => {
    const text = manualText(item, 'en');
    const { base } = manualPatch(item, text, { ...text, f: '10' });
    expect(base).toMatchObject({ p: 20.123, c: 22.5, f: 10 });
    expect(base.kcal).toBeCloseTo(20.123 * 4 + 90 + 90);
  });

  it('typed calories stay when a macro changes, until they are cleared', () => {
    const own = { name: 'Beer', base: { kcal: 220, p: 0, c: 13, f: 0 } };
    const text = manualText(own, 'en');
    expect(text).toMatchObject({ kcal: '220', p: '', c: '13' });
    expect(manualPatch(own, text, { ...text, c: '15' }).base).toEqual({ kcal: 220, p: 0, c: 15, f: 0 });
    expect(manualPatch(own, text, { ...text, kcal: '' }).base.kcal).toBe(52);
    expect(manualPatch(own, text, { ...text, name: 'Stout ' })).toEqual({ name: 'Stout' });
  });
});
