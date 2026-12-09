// 単位量計量印字記録 出力条件 (G31) の入力規則 (03 §1.2、設計書 3.5、6.4)。
// 入れた値はこの出力にだけ使い、保存しない (設計書 0.2 の 4)。基準と差の桁の規則は設定 (rules/settei.ts) と同じ。
import { parseSaKeta, type SaKeta, type ShukkaBi } from '../primitives.ts';
import type { DenpyoKey } from '../shukka-key.ts';
import type { HanteiKijun } from '../tanniryo/types.ts';
import type { ZairyoKbn } from '../zairyo-kbn.ts';
import { codeField, field, flagField, gather, type FieldResult, type FormValues, type Parsed } from './field.ts';
import { kijunField, kijunResult } from './settei.ts';
import { shukkaBiField } from './yotei.ts';

/** 001、001-01、001-01-02 の数字の組 (出荷No、枝番、累計台数)。比べるときは数字で比べる (設計書 8 章 No.14) */
export type ShukkaNoPrefix = readonly [number] | readonly [number, number] | readonly [number, number, number];

export type TanniryoJoken = {
  readonly shukkaBiFrom: ShukkaBi;
  readonly shukkaBiTo: ShukkaBi;
  readonly shukkaNoFrom: ShukkaNoPrefix | null;
  readonly shukkaNoTo: ShukkaNoPrefix | null;
  readonly hanteiKijun: HanteiKijun;
  readonly saKeta: SaKeta;
  /** false なら「合否判定基準」の行を印字しない (判定そのものはする。03 §1.2、設計書 8 章 No.40) */
  readonly kijunInji: boolean;
};

/** 数字 3 桁、続けて「-」と数字 2 桁 (100 以上は 3 桁) を 2 つまで (03 §1.2) */
const SHUKKA_NO_PATTERN = /^[0-9]{3}(-[0-9]{2,3}){0,2}$/;
const SHUKKA_NO_MESSAGE = '出荷No は 001、001-01、001-01-02 の形（出荷No、出荷No-枝番、出荷No-枝番-伝票No）で入力してください。';

function shukkaNoField(raw: string | undefined): FieldResult<ShukkaNoPrefix | null> {
  const text = (raw ?? '').trim();
  if (text === '') return { ok: true, value: null };
  if (!SHUKKA_NO_PATTERN.test(text)) return { ok: false, message: SHUKKA_NO_MESSAGE };
  // パターンが 1〜3 個の数字を保証している
  return { ok: true, value: text.split('-').map(Number) as unknown as ShukkaNoPrefix };
}

/** 先頭の n 個 (n は短い方の長さ) を数字で比べる。a が大きければ正 */
function comparePrefix(a: readonly number[], b: readonly number[], n: number): number {
  for (let i = 0; i < n; i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

const keyNumbers = (key: DenpyoKey): readonly number[] => [key.shukkaNo, key.edaban, key.ruikeiDaisu];

/**
 * 伝票が出荷No の範囲に入るか。開始・終了のそれぞれを、入力の長さだけ伝票のキーの先頭と数字で比べる
 * (「002」なら 002-xx-xx、「002-01」なら 002-01-xx が当たる。03 §1.3)。空欄は条件にしない
 */
export function matchesNoRange(key: DenpyoKey, joken: Pick<TanniryoJoken, 'shukkaNoFrom' | 'shukkaNoTo'>): boolean {
  const k = keyNumbers(key);
  const { shukkaNoFrom: from, shukkaNoTo: to } = joken;
  return (from === null || comparePrefix(k, from, from.length) >= 0) && (to === null || comparePrefix(k, to, to.length) <= 0);
}

function rangeErrors(bi: { from: ShukkaBi | null; to: ShukkaBi | null }, no: { from: ShukkaNoPrefix | null; to: ShukkaNoPrefix | null }) {
  const errors: { readonly field: string; readonly message: string }[] = [];
  if (bi.from !== null && bi.to !== null && bi.from > bi.to) errors.push({ field: 'bi_from', message: '出荷日の開始が終了より後になっています。' });
  if (no.from !== null && no.to !== null && comparePrefix(no.from, no.to, Math.min(no.from.length, no.to.length)) > 0) {
    errors.push({ field: 'no_from', message: '出荷No の開始が終了より後になっています。' });
  }
  return errors;
}

export function parseTanniryoJoken(v: FormValues): Parsed<TanniryoJoken> {
  const kijun = (kbn: ZairyoKbn) => field(kijunField(kbn), kijunResult(v[kijunField(kbn)], kbn));
  const parsed = gather({
    biFrom: field('bi_from', shukkaBiField(v['bi_from'])),
    biTo: field('bi_to', shukkaBiField(v['bi_to'])),
    noFrom: field('no_from', shukkaNoField(v['no_from'])),
    noTo: field('no_to', shukkaNoField(v['no_to'])),
    k1: kijun(1), k2: kijun(2), k3: kijun(3), k4: kijun(4), k5: kijun(5), k6: kijun(6),
    saKeta: field('sa_keta', codeField(v['sa_keta'], '差の小数桁', parseSaKeta, '0〜2 の整数')),
  });
  if (!parsed.ok) return parsed;
  const p = parsed.value;
  const errors = rangeErrors({ from: p.biFrom, to: p.biTo }, { from: p.noFrom, to: p.noTo });
  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      shukkaBiFrom: p.biFrom, shukkaBiTo: p.biTo, shukkaNoFrom: p.noFrom, shukkaNoTo: p.noTo,
      hanteiKijun: { 1: p.k1, 2: p.k2, 3: p.k3, 4: p.k4, 5: p.k5, 6: p.k6 } satisfies HanteiKijun,
      saKeta: p.saKeta, kijunInji: flagField(v['kijun_inji']),
    },
  };
}
