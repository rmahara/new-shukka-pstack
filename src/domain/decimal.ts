import { Decimal } from 'decimal.js';

// decimal.js を import してよいのはこのファイルだけ。
// Dec は数値型でないので、a * b や a + 1.015 は型エラーになり、Number が計算に紛れ込まない。
declare const decBrand: unique symbol;
export type Dec = { readonly [decBrand]: true };

const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

const DEC_PATTERN = /^[0-9]+(\.[0-9]+)?$/;

// 中身は Decimal。包む・開けるはこの 2 つだけで行う
const wrap = (x: Decimal): Dec => x as unknown as Dec;
const unwrap = (a: Dec): Decimal => a as unknown as Decimal;

/** `^[0-9]+(\.[0-9]+)?$` だけを受ける。前後の空白は取る (01 R-C01)。 */
export function parseDec(text: string): Dec | null {
  const trimmed = text.trim();
  return DEC_PATTERN.test(trimmed) ? wrap(new D(trimmed)) : null;
}

/**
 * 定数用。dec('1.015') のように文字列で書く。形が違えば例外にする。
 * 計算の結果は負になる (差など) ので、先頭の - だけは受ける。外から来る文字には使わず、parseDec を使う。
 */
export function dec(literal: string): Dec {
  const negative = literal.startsWith('-');
  const parsed = parseDec(negative ? literal.slice(1) : literal);
  if (parsed === null) throw new Error(`10 進の文字ではありません: ${JSON.stringify(literal)}`);
  return negative ? wrap(unwrap(parsed).negated()) : parsed;
}

export const add = (a: Dec, b: Dec): Dec => wrap(unwrap(a).plus(unwrap(b)));
export const sub = (a: Dec, b: Dec): Dec => wrap(unwrap(a).minus(unwrap(b)));
export const mul = (a: Dec, b: Dec): Dec => wrap(unwrap(a).times(unwrap(b)));

export function div(a: Dec, b: Dec): Dec {
  if (unwrap(b).isZero()) throw new RangeError('0 で割れません');
  return wrap(unwrap(a).div(unwrap(b)));
}

/** 空なら null (03 R-T10)。 */
export function sum(values: readonly Dec[]): Dec | null {
  const [first, ...rest] = values;
  return first === undefined ? null : rest.reduce(add, first);
}

/** 0.5 は 0 から遠い方へ。丸めの方式は毎回渡し、全体の設定に頼らない。 */
export function round(a: Dec, keta: number): Dec {
  return wrap(unwrap(a).toDecimalPlaces(keta, D.ROUND_HALF_UP));
}

export function cmp(a: Dec, b: Dec): -1 | 0 | 1 {
  const result = unwrap(a).cmp(unwrap(b));
  return result < 0 ? -1 : result > 0 ? 1 : 0;
}

export const isPositive = (a: Dec): boolean => unwrap(a).gt(0);

/** 丸めてから固定小数にする。桁区切りなし。-0 は符号なしの 0 (03 R-T34)。 */
export function toFixed(a: Dec, keta: number): string {
  return unwrap(round(a, keta)).toFixed(keta, D.ROUND_HALF_UP);
}

/** 末尾の 0 を数えない小数桁 (01 R-D07)。 */
export const shosuKeta = (a: Dec): number => unwrap(a).decimalPlaces();

/** DB に保存する文字。指数を使わない。末尾の 0 は残らないが、値は同じ。 */
export const toText = (a: Dec): string => unwrap(a).toFixed();
