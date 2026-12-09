// 旧 DB の値を型にする境界 (設計書 2.6)。失敗は例外にせず、問題として集める。
// 1 件目で止めず全部の問題を数えるため。値が型にならなければ null を返す。
import { toDecText, type DecText } from './decimal-text.ts';
import type { CheckKind, Problem } from './types.ts';

export type Raw = Readonly<Record<string, unknown>>;

export class Problems {
  readonly list: Problem[] = [];

  /** 今までに集めた問題の数。行を読む前後で比べ、その行に問題があったかを見る */
  get count(): number {
    return this.list.length;
  }

  add(kind: CheckKind, table: string, key: string, message: string): void {
    this.list.push({ kind, table, key, message });
  }
}

/** 旧の 1 行を指す。問題の表と行の名前になる */
export type Where = { readonly problems: Problems; readonly table: string; readonly key: string };

/** 行の主キーの表示。" / " でつなぐ */
export const keyText = (...parts: readonly unknown[]): string => parts.map((p) => String(p)).join(' / ');

/** 集合に入れるときの主キー。型も区別する */
export const setKey = (...parts: readonly unknown[]): string => JSON.stringify(parts);

const isBlank = (text: string | null): boolean => text === null || text.trim() === '';

function problem(w: Where, kind: CheckKind, message: string): null {
  w.problems.add(kind, w.table, w.key, message);
  return null;
}

/** 文字の列。NULL は null。文字でない値 (数値や BLOB) は形の誤り */
function asText(w: Where, column: string, raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'string') return raw;
  return problem(w, 'keishiki', `${column} が文字ではありません (${typeof raw}: ${String(raw)})`);
}

/** 任意の文字列。NULL は空の文字 (設計書 2.1 の「空の文字列」) */
export const optText = (w: Where, column: string, raw: unknown): string => asText(w, column, raw) ?? '';

/** 必須の文字列。空白だけも空とみなす (01 R-C02) */
export function reqText(w: Where, column: string, raw: unknown): string | null {
  const text = asText(w, column, raw);
  if (text !== null && !isBlank(text)) return text;
  return problem(w, 'hissu-ake', `${column} が空です`);
}

/** 必須の文字を parse 関数で型にする (コード、日付、時刻) */
export function reqParsed<T>(w: Where, column: string, raw: unknown, parse: (input: string) => T | null, what: string): T | null {
  const text = reqText(w, column, raw);
  if (text === null) return null;
  return parse(text) ?? problem(w, 'keishiki', `${column} が ${what} の形ではありません: ${JSON.stringify(text)}`);
}

/** 必須の整数を parse 関数で型にする (出荷No、枝番など) */
export function reqInt<T>(w: Where, column: string, raw: unknown, parse: (input: number) => T | null, what: string): T | null {
  if (raw === null || raw === undefined) return problem(w, 'hissu-ake', `${column} が空です`);
  if (typeof raw !== 'number') return problem(w, 'keishiki', `${column} が整数ではありません: ${JSON.stringify(raw)}`);
  return parse(raw) ?? problem(w, 'keishiki', `${column} が ${what} の範囲にありません: ${raw}`);
}

/** 任意の整数。NULL は null。範囲外は形の誤り */
export function optInt(w: Where, column: string, raw: unknown, min: number, max: number): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= min && raw <= max) return raw;
  return problem(w, 'keishiki', `${column} が ${min}〜${max} の整数ではありません: ${JSON.stringify(raw)}`);
}

/** 任意の小数。NULL と空の文字は null。直せない文字は数値の誤り (2.6 の 2) */
export function optDecimal(w: Where, column: string, raw: unknown): DecText | null {
  const text = asText(w, column, raw);
  if (text === null || text === '') return null;
  return toDecText(text) ?? problem(w, 'suchi', `${column} が 10 進の数になりません: ${JSON.stringify(text)}`);
}

/** 必須の小数 */
export function reqDecimal(w: Where, column: string, raw: unknown): DecText | null {
  const text = asText(w, column, raw);
  if (text === null || text === '') return problem(w, 'hissu-ake', `${column} が空です`);
  return toDecText(text) ?? problem(w, 'suchi', `${column} が 10 進の数になりません: ${JSON.stringify(text)}`);
}

/** キーごとに行を集める。並びは、キーが最初に出た順 (tsconfig の lib が ES2023 なので Map.groupBy は使えない) */
export function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [item]);
    else group.push(item);
  }
  return groups;
}

/** コードを大文字にそろえたとき重なるものを問題にする (2.6 の 3) */
export function checkCodeCollisions(
  problems: Problems, table: string, column: string, entries: readonly { readonly raw: string; readonly normalized: string }[],
): void {
  const groups = groupBy(entries, (e) => e.normalized);
  for (const [normalized, group] of groups) {
    if (group.length < 2) continue;
    const raws = group.map((e) => e.raw);
    problems.add('code-juufuku', table, raws.join(' / '), `${column} が大文字にすると ${normalized} で重なります: ${raws.join(', ')}`);
  }
}
