// フォームの 1 欄ぶんの検証。フォームの値はすべて文字列で、規則はここと rules/ の各ファイルが持つ (設計書 1.2)。
// 失敗は文言つきで返し、gather で全欄の誤りをまとめる (形の誤りはまとめて出す。設計書 6.3)。
import { cmp, parseDec, shosuKeta, type Dec } from '../decimal.ts';
import type { FieldError } from '../kekka.ts';

export type FormValues = Readonly<Record<string, string | undefined>>;

export type FieldResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string };
type Field<T> = { readonly name: string; readonly result: FieldResult<T> };
export type Parsed<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly errors: readonly FieldError[] };

const succeed = <T>(value: T): FieldResult<T> => ({ ok: true, value });
const fail = (message: string): FieldResult<never> => ({ ok: false, message });

export const field = <T>(name: string, result: FieldResult<T>): Field<T> => ({ name, result });

type Values<S extends Record<string, Field<unknown>>> = { readonly [K in keyof S]: S[K] extends Field<infer T> ? T : never };

/** 全欄を見て、誤りがあればすべて返す。なければ欄ごとの値を同じ名前で返す */
export function gather<S extends Record<string, Field<unknown>>>(spec: S): Parsed<Values<S>> {
  const errors: FieldError[] = [];
  const value: Record<string, unknown> = {};
  for (const [key, f] of Object.entries(spec)) {
    if (f.result.ok) value[key] = f.result.value;
    else errors.push({ field: f.name, message: f.result.message });
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: value as Values<S> };
}

// 1 行の入力欄に、改行などの制御文字は入らない。UTF-8 として読めなかった文字 (U+FFFD) も受けない。送られてきたら誤りにする
const CONTROL_CHARS = /[\u0000-\u001f\u007f\ufffd]/;

/** 前後の空白を除いた文字列。空欄は '' */
export function textField(raw: string | undefined, label: string, max: number, required: boolean): FieldResult<string> {
  const text = (raw ?? '').trim();
  if (CONTROL_CHARS.test(text)) return fail(`${label}に使えない文字があります。`);
  if (text === '') return required ? fail(`${label}を入力してください。`) : succeed('');
  return text.length > max ? fail(`${label}は ${max} 文字以内で入力してください。`) : succeed(text);
}

/** コード類。parse は primitives の parse 関数 (大文字にそろえる) */
export function codeField<T>(raw: string | undefined, label: string, parse: (input: string) => T | null, detail: string): FieldResult<T> {
  const parsed = parse(raw ?? '');
  return parsed === null ? fail(`${label}は${detail}で入力してください。`) : succeed(parsed);
}

/** マイナスなし、半角数字だけの整数。空欄は null (必須なら誤り) */
export function intField(raw: string | undefined, label: string, keta: number, required: boolean): FieldResult<number | null> {
  const text = (raw ?? '').trim();
  if (text === '') return required ? fail(`${label}を入力してください。`) : succeed(null);
  return new RegExp(`^[0-9]{1,${keta}}$`).test(text) ? succeed(Number(text)) : fail(`${label}は整数 ${keta} 桁以内の数値で入力してください。`);
}

export type DecimalSpec = {
  readonly seisu: number;
  readonly shosu: number;
  readonly required: boolean;
  /** 登録済みの値。変えていない (数値として同じ) ときは、表示した桁まで許す (02 H-6) */
  readonly stored?: Dec | null;
};

export const digitsMessage = (seisu: number, shosu: number): string =>
  shosu === 0 ? `整数 ${seisu} 桁以内` : `整数 ${seisu} 桁・小数 ${shosu} 桁以内`;

/** マイナス、指数、桁区切り、全角を受けない小数。空欄は null (必須なら誤り) */
export function decimalField(raw: string | undefined, label: string, spec: DecimalSpec): FieldResult<Dec | null> {
  const text = (raw ?? '').trim();
  if (text === '') return spec.required ? fail(`${label}を入力してください。`) : succeed(null);
  const message = `${label}は${digitsMessage(spec.seisu, spec.shosu)}の数値で入力してください。`;
  const value = parseDec(text);
  if (value === null) return fail(message);
  // 登録済みの値と数値として同じなら、その値の桁まで許す。整数部の桁は変えない
  const stored = spec.stored ?? null;
  const shosu = stored !== null && cmp(stored, value) === 0 ? Math.max(spec.shosu, shosuKeta(stored)) : spec.shosu;
  const pattern = shosu > 0 ? `^[0-9]{1,${spec.seisu}}(\\.[0-9]{1,${shosu}})?$` : `^[0-9]{1,${spec.seisu}}$`;
  return new RegExp(pattern).test(text) ? succeed(value) : fail(message);
}

/** チェックボックス。送られていなければ false */
export const flagField = (raw: string | undefined): boolean => raw === 'on' || raw === '1';

/** 更新と削除の行の version (フォームの隠し項目)。1 以上の整数 */
export function parseVersion(raw: string | undefined): number | null {
  const text = (raw ?? '').trim();
  const n = /^[0-9]{1,15}$/.test(text) ? Number(text) : 0;
  return n >= 1 ? n : null;
}
