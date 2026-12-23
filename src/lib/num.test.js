import { describe, it, expect } from 'vitest';
import { parseNum, roundDp, toInput, stepBy } from './num.js';

const whole = (s) => parseNum(s, { whole: true });

describe('parseNum', () => {
  it('reads thousands separators in whole-number fields', () => {
    for (const s of ['8000', '8,000', '8 000', '8\u00a0000', '8\u202f000', '8.000', ' 8,000 ']) expect(whole(s), s).toBe(8000);
    expect(whole('1,234,567')).toBe(1234567);
    expect(whole('12.5')).toBe(12.5);
    expect(whole('0.500')).toBe(0.5);
  });

  it('reads a comma or a dot as the decimal point elsewhere', () => {
    for (const [s, v] of [['1,5', 1.5], ['1.5', 1.5], ['1,255', 1.255], ['.5', 0.5], [',5', 0.5], ['5.', 5], ['007', 7], ['0', 0]]) expect(parseNum(s), s).toBe(v);
  });

  it('reads thousands and decimals together, either way round', () => {
    for (const s of ['1,200.5', '1.200,5', '1 200,5', '1 200.5', '1\u00a0200,5', '1200,5']) expect(parseNum(s), s).toBe(1200.5);
    expect(parseNum('1 200')).toBe(1200);
    expect(parseNum('1,200,300.25')).toBe(1200300.25);
  });

  it('rejects anything that is not wholly a number', () => {
    for (const s of ['', ' ', '.', ',', 'abc', '3o', '1O0', '-20', '+5', '12 g', '1e3', '1.2.3', '1 5', '1,20,300', '1,200,5', '0,200,300', null, undefined, 'Infinity']) {
      expect(parseNum(s), String(s)).toBeNaN();
    }
  });
});

it('toInput gives text that parses back to the same number', () => {
  expect(toInput(1.5, 2, 'ru')).toBe('1,5');
  expect(toInput(12000, 0, 'en')).toBe('12000');
  for (const lang of ['en', 'ru']) for (const v of [0.25, 1.33, 89.5, 3000]) expect(parseNum(toInput(v, 2, lang))).toBe(v);
  expect(roundDp(1.005 + 0.1, 1)).toBe(1.1);
});

it('+ and − go to the next multiple, or a fixed distance', () => {
  expect(stepBy(32, 1, 5)).toBe(35);
  expect(stepBy(32, -1, 5)).toBe(30);
  expect(stepBy(35, 1, 5)).toBe(40);
  expect(stepBy(1.33, 1, 0.25)).toBe(1.5);
  expect(stepBy(1.5, -1, 0.25)).toBe(1.25);
  expect(stepBy(89.3, 1, 0.1, 0.5)).toBe(89.8);
});
