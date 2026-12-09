import type { Edaban, RuikeiDaisu, ShukkaNo, TojitsuRuikeiDaisu } from './primitives.ts';

export type TsugiNo = { readonly ok: true; readonly no: number } | { readonly ok: false };

/**
 * 最大 + 1 を返す (設計書 4.1)。1 件もなければ 1。
 * 上限を超えるときは振らない。上限のない番号は jogen に null を渡す。
 */
export function tsugiNo(saidai: number | null, jogen: number | null): TsugiNo {
  const no = (saidai ?? 0) + 1;
  return jogen !== null && no > jogen ? { ok: false } : { ok: true, no };
}

/** 出荷No と枝番の上限 (01 R-Y03)。累計台数と当日伝票累計台数に上限はない (設計書 4.2、要確認) */
export const SHUKKA_NO_JOGEN = 999;
export const EDABAN_JOGEN = 99;

type Tsugi<N extends number> = { readonly ok: true; readonly no: N } | { readonly ok: false };

// 上限の内側の最大 + 1 だけを、番号の型にする。上限は parse 関数の範囲 (primitives.ts) と同じ
export const tsugiShukkaNo = (saidai: number | null): Tsugi<ShukkaNo> => tsugiNo(saidai, SHUKKA_NO_JOGEN) as Tsugi<ShukkaNo>;
export const tsugiEdaban = (saidai: number | null): Tsugi<Edaban> => tsugiNo(saidai, EDABAN_JOGEN) as Tsugi<Edaban>;
export const tsugiRuikeiDaisu = (saidai: number | null): RuikeiDaisu => (tsugiNo(saidai, null) as Tsugi<RuikeiDaisu> & { ok: true }).no;
export const tsugiTojitsu = (saidai: number | null): TojitsuRuikeiDaisu => (tsugiNo(saidai, null) as Tsugi<TojitsuRuikeiDaisu> & { ok: true }).no;
