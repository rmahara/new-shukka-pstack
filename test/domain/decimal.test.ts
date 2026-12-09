import { describe, expect, it } from 'vitest';
import {
  add, cmp, dec, div, isPositive, mul, parseDec, round, shosuKeta, sub, sum, toFixed, toText,
  type Dec,
} from '../../src/domain/decimal.ts';

const text = (a: Dec | null): string | null => (a === null ? null : toText(a));

describe('round (設計書 5.2 の表)', () => {
  it.each([
    ['2.25', 1, '2.3', '旧のコメントの例 (Marume.cs:10)'],
    ['-0.5', 0, '-1', '0 から遠い方へ (03 R-T16)'],
    ['2.5', 0, '3', '偶数丸めなら 2 になる'],
    ['1.005', 2, '1.01', 'Number なら 1.00 になる'],
    ['-0.4', 0, '0', '-0 を 0 にする (03 R-T15)'],
    ['306.53', 0, '307', '03 R-T20'],
    ['-1.5', 0, '-2', '差 -1.5 は -2 (03 R-T16)'],
    ['0.5', 0, '1', '正の 0.5'],
    ['3.074', 3, '3.074', '桁が足りていれば変えない'],
    ['5', 2, '5', '整数'],
  ])('round(%s, %i) = %s (%s)', (input, keta, expected) => {
    expect(toText(round(dec(input), keta))).toBe(expected);
  });

  it('-0.4 を 0 に丸めた結果は符号のない 0 である', () => {
    expect(toText(round(dec('-0.4'), 0))).toBe('0');
    expect(toFixed(round(dec('-0.4'), 0), 0)).toBe('0');
    expect(cmp(round(dec('-0.4'), 0), dec('0'))).toBe(0);
  });

  it('差 -1.5 は丸めて -2 になり、基準 1 では不合格、差 -0.5 は -1 で合格 (03 R-T16)', () => {
    const kijun = dec('1');
    const gokaku = (sa: Dec) => cmp(round(sa, 0), sub(dec('0'), kijun)) >= 0 && cmp(round(sa, 0), kijun) <= 0;
    expect(text(round(dec('-1.5'), 0))).toBe('-2');
    expect(gokaku(dec('-1.5'))).toBe(false);
    expect(text(round(dec('-0.5'), 0))).toBe('-1');
    expect(gokaku(dec('-0.5'))).toBe(true);
  });
});

describe('toFixed', () => {
  it.each([
    ['2.25', 1, '2.3'],
    ['302.4', 1, '302.4'],
    ['3', 3, '3.000'],
    ['-0.04', 1, '0.0'],
    ['-0.4', 0, '0'],
    ['-1.5', 0, '-2'],
    ['1234567.891', 2, '1234567.89'],
  ])('toFixed(%s, %i) = %s (丸めてから固定小数。桁区切りなし。-0 は符号なし)', (input, keta, expected) => {
    expect(toFixed(dec(input), keta)).toBe(expected);
  });
});

describe('計算は decimal で行う', () => {
  it('0.1 + 0.2 は 0.3 になる (Number なら 0.30000000000000004)', () => {
    expect(text(add(dec('0.1'), dec('0.2')))).toBe('0.3');
  });

  it('四則演算', () => {
    expect(text(sub(dec('1'), dec('2.5')))).toBe('-1.5');
    expect(text(mul(dec('3.75'), dec('1.015')))).toBe('3.80625');
    expect(text(div(dec('1'), dec('4')))).toBe('0.25');
  });

  it('割り算の途中を丸めない: 1151 ÷ (3.75 × 1.015) を 1 桁に丸めると 302.4 (03 R-T12)', () => {
    const divisor = mul(dec('3.75'), dec('1.015'));
    expect(text(round(div(dec('1151'), divisor), 1))).toBe('302.4');
  });

  it('割り算は 40 桁の精度で持つ', () => {
    expect(text(div(dec('1'), dec('3')))).toBe('0.3333333333333333333333333333333333333333');
  });

  it('0 で割ると例外にする (Infinity を Dec に入れない)', () => {
    expect(() => div(dec('1'), dec('0'))).toThrow(RangeError);
  });
});

describe('sum', () => {
  it('合計を返す', () => {
    expect(text(sum([dec('1151'), dec('0.5')]))).toBe('1151.5');
  });
  it('空なら null (03 R-T10)', () => {
    expect(sum([])).toBeNull();
  });
});

describe('cmp / isPositive', () => {
  it('比べる。末尾の 0 は値に影響しない', () => {
    expect(cmp(dec('1'), dec('2'))).toBe(-1);
    expect(cmp(dec('2'), dec('1'))).toBe(1);
    expect(cmp(dec('4.5'), dec('4.50'))).toBe(0);
  });
  it('0 より大きいか', () => {
    expect(isPositive(dec('0.01'))).toBe(true);
    expect(isPositive(dec('0'))).toBe(false);
    expect(isPositive(dec('-1'))).toBe(false);
  });
});

describe('shosuKeta (01 R-D07: 末尾の 0 を数えない)', () => {
  it.each([
    ['6.150', 2],
    ['3.074', 3],
    ['615', 0],
    ['4.50', 1],
    ['0.0', 0],
    ['0.00001', 5],
  ])('shosuKeta(%s) = %i', (input, expected) => {
    expect(shosuKeta(dec(input))).toBe(expected);
  });
});

describe('toText (DB に保存する文字)', () => {
  it('指数を使わず、符号なしの 10 進の文字にする', () => {
    expect(toText(dec('0.0000001'))).toBe('0.0000001');
    expect(toText(dec('100000000000000000000000'))).toBe('100000000000000000000000');
    expect(toText(dec('007'))).toBe('7');
  });
  it('末尾の 0 は落ちるが、値は同じである (表示の桁は保存した文字の桁数を使わない)', () => {
    expect(toText(dec('4.50'))).toBe('4.5');
    expect(cmp(dec(toText(dec('4.50'))), dec('4.50'))).toBe(0);
  });
});

describe('parseDec (01 R-C01)', () => {
  it.each(['0', '1', '007', '1.5', '0.50', '123456789012345678901234567890.123', ' 1.5 ', '　1.5　'])(
    '受ける: %j',
    (input) => {
      expect(parseDec(input)).not.toBeNull();
    },
  );

  it.each([
    '', ' ', '-1', '+1', '1,000', '１', '１.５', '1.', '.5', '1.2.3', '1e3', '1E3', '0x10', 'NaN', 'Infinity', '1 2', '--1', '1.5\n2',
  ])('拒む: %j', (input) => {
    expect(parseDec(input)).toBeNull();
  });

  it('前後の空白を取って値にする', () => {
    expect(text(parseDec(' 1.50 '))).toBe('1.5');
  });
});

describe('dec (定数用)', () => {
  it('不正な文字は例外にする', () => {
    expect(() => dec('1.')).toThrow();
    expect(() => dec('abc')).toThrow();
    expect(() => dec('--1')).toThrow();
    expect(() => dec('+1')).toThrow();
  });
});

describe('型', () => {
  it('Dec は数値型でないので、Number の演算子は型エラーになる', () => {
    const a = dec('1');
    const b = dec('2');
    // @ts-expect-error Dec は * で計算できない
    const product = a * b;
    // @ts-expect-error number を足せない
    const sumWithNumber = a + 1.015;
    // @ts-expect-error number は Dec ではない
    add(a, 1.015);
    void product;
    void sumWithNumber;
  });
});
