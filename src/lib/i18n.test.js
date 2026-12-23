import { describe, it, expect } from 'vitest';
import { DICTS, translate, macroOrder, makeFormat } from './i18n.js';

describe('translations', () => {
  it('Russian covers every English key with the same placeholders', () => {
    const missing = [];
    const badVars = [];
    for (const [k, v] of Object.entries(DICTS.en)) {
      const r = DICTS.ru[k];
      if (r === undefined) {
        missing.push(k);
        continue;
      }
      const vars = (s) => (typeof s === 'string' ? s : Object.values(s).join(' ')).match(/\{\w+\}/g)?.filter((x, i, a) => a.indexOf(x) === i).sort().join() || '';
      if (vars(v) !== vars(r)) badVars.push(k);
    }
    expect(missing).toEqual([]);
    expect(badVars).toEqual([]);
    expect(Object.keys(DICTS.ru).filter((k) => !(k in DICTS.en))).toEqual([]);
  });

  it('orders macros the way the summary lines do', () => {
    for (const lang of ['en', 'ru']) {
      const line = translate(lang, 'macro.short', { p: 'protein', c: 'carbs', f: 'fat' });
      expect(line.match(/protein|carbs|fat/g)).toEqual(macroOrder(lang));
    }
  });

  it('writes portions without needless zeros', () => {
    expect([1, 1.5, 1.333].map(makeFormat('en').portion)).toEqual(['1', '1.5', '1.33']);
    expect(makeFormat('ru').portion(0.25)).toBe('0,25');
  });

  it('picks Russian plural forms', () => {
    expect(translate('ru', 'pl.weighIns', { n: 1 })).toBe('1 взвешивание');
    expect(translate('ru', 'pl.weighIns', { n: 3 })).toBe('3 взвешивания');
    expect(translate('ru', 'pl.weighIns', { n: 5 })).toBe('5 взвешиваний');
    expect(translate('en', 'pl.weighIns', { n: 2 })).toBe('2 more weigh-ins');
  });
});
