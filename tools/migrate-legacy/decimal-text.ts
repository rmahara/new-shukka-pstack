// 旧 DB の小数の文字を、新 DB の DEC の形 (^[0-9]+(\.[0-9]+)?$) にする (設計書 2.6 の 2)。
// 値は変えない。末尾の 0 も残す。直せない文字は null で返し、呼ぶ側が移行を止める。
declare const decTextBrand: unique symbol;
export type DecText = string & { readonly [decTextBrand]: true };

const PLAIN = /^[0-9]+(\.[0-9]+)?$/;
const GROUPED = /^[0-9]{1,3}(,[0-9]{3})+(\.[0-9]+)?$/;
const EXPONENT = /^([0-9]+)(?:\.([0-9]+))?[eE]([+-]?[0-9]+)$/;
/** 指数の絶対値の上限。これを超える文字は、旧の入力欄で作れないので直さない。 */
const MAX_EXPONENT = 40;

const stripLeadingZeros = (digits: string): string => digits.replace(/^0+(?=[0-9])/, '');

function fromExponent(integer: string, fraction: string, exponent: number): string {
  const digits = integer + fraction;
  const point = integer.length + exponent;
  if (point <= 0) return `0.${'0'.repeat(-point)}${digits}`;
  if (point >= digits.length) return stripLeadingZeros(digits + '0'.repeat(point - digits.length));
  return `${stripLeadingZeros(digits.slice(0, point))}.${digits.slice(point)}`;
}

export function toDecText(raw: string): DecText | null {
  if (PLAIN.test(raw)) return raw as DecText;
  if (GROUPED.test(raw)) return raw.replaceAll(',', '') as DecText;
  const match = EXPONENT.exec(raw);
  if (match === null) return null;
  const exponent = Number(match[3]);
  if (Math.abs(exponent) > MAX_EXPONENT) return null;
  return fromExponent(match[1] ?? '', match[2] ?? '', exponent) as DecText;
}
