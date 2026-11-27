import { describe, it, expect } from 'vitest';
import { DICTS, translate } from './i18n.js';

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

  it('picks Russian plural forms', () => {
    expect(translate('ru', 'pl.weighIns', { n: 1 })).toBe('1 взвешивание');
    expect(translate('ru', 'pl.weighIns', { n: 3 })).toBe('3 взвешивания');
    expect(translate('ru', 'pl.weighIns', { n: 5 })).toBe('5 взвешиваний');
    expect(translate('en', 'pl.weighIns', { n: 2 })).toBe('2 more weigh-ins');
  });
});
