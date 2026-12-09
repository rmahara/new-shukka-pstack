import { describe, expect, it } from 'vitest';
import { dec } from '../../../src/domain/decimal.ts';
import { formatGohi, formatHyomensui, formatKijun, formatSa, formatSuchi } from '../../../src/domain/tanniryo/format.ts';

describe('表示の書式 (03 R-T34〜R-T38)', () => {
  it.each([
    ['302.45', 1, '302.5', '0 から遠い方へ四捨五入してから固定小数'],
    ['5', 2, '5.00', '桁を足す'],
    ['1234.5', 0, '1235', '桁区切りなし'],
    ['-0.4', 0, '0', '-0 は 0'],
    ['-0.04', 1, '0.0', '-0.0 は 0.0'],
  ])('R-T34: %s を %i 桁にすると %s (%s)', (value, keta, expected) => {
    expect(formatSuchi(dec(value), keta)).toBe(expected);
  });

  it('R-T34: 空欄 (null) は空の文字', () => {
    expect(formatSuchi(null, 1)).toBe('');
  });

  it.each([
    ['0.6', 1, '+0.6%'],
    ['0', 0, '0%'],
    ['-1', 0, '-1%'],
    ['2', 0, '+2%'],
    ['-0.4', 0, '0%'],
  ])('R-T35: 差 %s、差の桁 %i → %s', (sa, keta, expected) => {
    expect(formatSa(dec(sa), keta)).toBe(expected);
  });

  it('R-T35: 差が空欄なら空の文字', () => {
    expect(formatSa(null, 0)).toBe('');
  });

  it.each([
    ['2.50', '±2.5%'],
    ['35', '±35%'],
    ['1', '±1%'],
    ['0', '±0%'],
  ])('R-T36: 基準 %s → %s (末尾の 0 を付けない)', (kijun, expected) => {
    expect(formatKijun(dec(kijun))).toBe(expected);
  });

  it.each([
    [true, '合格'],
    [false, '不合格'],
    [null, ''],
  ])('R-T37: 合否 %s → 「%s」', (gokaku, expected) => {
    expect(formatGohi(gokaku)).toBe(expected);
  });

  it('R-T38: 表面水率は小数 1 桁で表示する', () => {
    expect([formatHyomensui(dec('2.6')), formatHyomensui(dec('2.55')), formatHyomensui(dec('3'))]).toEqual(['2.6', '2.6', '3.0']);
    expect(formatHyomensui(null)).toBe('');
  });
});
