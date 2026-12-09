import { describe, expect, it } from 'vitest';
import { toDecText } from '../../tools/migrate-legacy/decimal-text.ts';

describe('toDecText (設計書 2.6 の 2: 指数と桁区切りは、値を変えずに 10 進の文字へ直す)', () => {
  it.each([
    ['3.30', '3.30'],
    ['007', '007'],
    ['0', '0'],
    ['172.0', '172.0'],
  ])('10 進の文字 %s は、そのまま返す (末尾の 0 も残す)', (raw, expected) => {
    expect(toDecText(raw)).toBe(expected);
  });

  it.each([
    ['1.5E+2', '150'],
    ['1.5e2', '150'],
    ['2.5E+1', '25'],
    ['1.5E+0', '1.5'],
    ['1.50E+0', '1.50'],
    ['1.25E-3', '0.00125'],
    ['1E-2', '0.01'],
    ['0.5E+1', '5'],
    ['3.0E+0', '3.0'],
    ['12.5E-1', '1.25'],
  ])('指数の文字 %s は、値を変えずに %s に直す', (raw, expected) => {
    expect(toDecText(raw)).toBe(expected);
  });

  it.each([
    ['1,234.5', '1234.5'],
    ['1,234', '1234'],
    ['12,345,678', '12345678'],
  ])('桁区切りの文字 %s は、%s に直す', (raw, expected) => {
    expect(toDecText(raw)).toBe(expected);
  });

  it.each([
    [''],
    [' 1'],
    ['1 '],
    ['-1'],
    ['+1'],
    ['1.'],
    ['.5'],
    ['1.2.3'],
    ['abc'],
    ['１２'],
    ['12,34'],
    ['1,23'],
    ['1E'],
    ['E5'],
    ['1E+999'],
    ['1E-999'],
    ['1.5E+2.0'],
    ['NaN'],
    ['Infinity'],
  ])('直せない文字 %j は null', (raw) => {
    expect(toDecText(raw)).toBeNull();
  });
});
