import { ZAIRYO_KBNS, type ZairyoKbn } from './zairyo-kbn.ts';

// フォームの文字列と DB の値は、ここの parse 関数を通して初めて型になる (設計書 3.2)。
// 失敗は null で返す。文言は呼ぶ側 (web/、usecase/) が付ける。
declare const brand: unique symbol;
type Brand<T, B extends string> = T & { readonly [brand]: B };

export type ShukkaBi = Brand<string, 'ShukkaBi'>;
export type Jikoku = Brand<string, 'Jikoku'>;
export type KeiyakuCd = Brand<string, 'KeiyakuCd'>;
export type HaigoNo = Brand<string, 'HaigoNo'>;
export type BinKigo = Brand<string, 'BinKigo'>;
export type BinNo = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13;
export type KeiryoKeta = 0 | 1 | 2 | 3 | 4;
export type SaKeta = 0 | 1 | 2;
export type ShukkaNo = Brand<number, 'ShukkaNo'>;
export type Edaban = Brand<number, 'Edaban'>;
export type RuikeiDaisu = Brand<number, 'RuikeiDaisu'>;
export type TojitsuRuikeiDaisu = Brand<number, 'TojitsuRuikeiDaisu'>;
export type BatchNo = Brand<number, 'BatchNo'>;
export type RuikeiBatchNo = Brand<number, 'RuikeiBatchNo'>;

// 整数は、フォームの文字 (半角の 0-9 だけ。符号・小数点・全角は不可) と DB の数値のどちらも受ける
const MAX_INT_DIGITS = 15; // Number.MAX_SAFE_INTEGER に収まる桁数
const INT_PATTERN = new RegExp(`^[0-9]{1,${MAX_INT_DIGITS}}$`);

function toInteger(input: string | number): number | null {
  if (typeof input === 'number') return Number.isSafeInteger(input) ? input : null;
  const trimmed = input.trim();
  return INT_PATTERN.test(trimmed) ? Number(trimmed) : null;
}

function rangeParser<T extends number>(min: number, max: number): (input: string | number) => T | null {
  return (input) => {
    const n = toInteger(input);
    return n !== null && n >= min && n <= max ? (n as T) : null;
  };
}

function choiceParser<T extends number>(allowed: readonly T[]): (input: string | number) => T | null {
  return (input) => {
    const n = toInteger(input);
    return allowed.find((a) => a === n) ?? null;
  };
}

function codeParser<T extends string>(pattern: RegExp, maxLength: number): (input: string) => T | null {
  return (input) => {
    const trimmed = input.trim();
    return pattern.test(trimmed) && trimmed.length <= maxLength ? (trimmed.toUpperCase() as T) : null;
  };
}

/** 契約コードと配合番号。半角英数字とハイフン、10 文字以内。大文字にそろえる (02 K-3)。 */
export const parseKeiyakuCd = codeParser<KeiyakuCd>(/^[0-9A-Za-z-]+$/, 10);
export const parseHaigoNo = codeParser<HaigoNo>(/^[0-9A-Za-z-]+$/, 10);

/** ビン記号。半角英数字 1〜5 文字。大文字にそろえる (02 B-3)。 */
export const parseBinKigo = codeParser<BinKigo>(/^[0-9A-Za-z]+$/, 5);

export const parseBinNo = choiceParser<BinNo>([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
export const parseKeiryoKeta = choiceParser<KeiryoKeta>([0, 1, 2, 3, 4]);
export const parseSaKeta = choiceParser<SaKeta>([0, 1, 2]);
export const parseZairyoKbn = choiceParser<ZairyoKbn>(ZAIRYO_KBNS);

export const parseShukkaNo = rangeParser<ShukkaNo>(1, 999);
export const parseEdaban = rangeParser<Edaban>(1, 99);
export const parseBatchNo = rangeParser<BatchNo>(1, 99);
export const parseRuikeiBatchNo = rangeParser<RuikeiBatchNo>(1, 999);
export const parseRuikeiDaisu = rangeParser<RuikeiDaisu>(1, Number.MAX_SAFE_INTEGER);
export const parseTojitsuRuikeiDaisu = rangeParser<TojitsuRuikeiDaisu>(1, Number.MAX_SAFE_INTEGER);

const SHUKKA_BI_PATTERN = /^(20[0-9]{2})-([0-9]{2})-([0-9]{2})$/;
const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

function daysInMonth(year: number, month: number): number {
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return month === 2 && isLeap ? 29 : (MONTH_DAYS[month - 1] ?? 0);
}

/** yyyy-MM-dd。年 2000〜2099 で、実在する日付だけ (01 R-C03)。 */
export function parseShukkaBi(input: string): ShukkaBi | null {
  const trimmed = input.trim();
  const match = SHUKKA_BI_PATTERN.exec(trimmed);
  if (match === null) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  return day >= 1 && day <= daysInMonth(year, month) ? (trimmed as ShukkaBi) : null;
}

const JIKOKU_PATTERN = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

/** HH:mm。00:00〜23:59。時は 2 桁 (01 R-C03)。 */
export function parseJikoku(input: string): Jikoku | null {
  const trimmed = input.trim();
  return JIKOKU_PATTERN.test(trimmed) ? (trimmed as Jikoku) : null;
}
