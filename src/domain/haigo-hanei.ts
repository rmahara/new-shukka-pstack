import { add, cmp, dec, div, mul, round, sub, sum, type Dec } from './decimal.ts';
import type { BinNo, KeiryoKeta } from './primitives.ts';
import type { ZairyoKbn } from './zairyo-kbn.ts';

/** 反映の入力 1 ビン分 (02 §3.3)。hiritsu は配合で入力した比率、haigoRyo は入力した単位量。 */
export type HaneiNyuryoku = {
  readonly binNo: BinNo;
  readonly kbn: ZairyoKbn;
  readonly keta: KeiryoKeta;
  readonly hiritsu: Dec | null;
  readonly haigoRyo: Dec | null;
};

/** 反映の結果 1 ビン分。tanniRyo が配合表単位量。 */
export type HaneiKekka = { readonly binNo: BinNo; readonly tanniRyo: Dec | null };

export type HaneiError = { readonly kind: 'hiritsu-gokei'; readonly kbn: ZairyoKbn; readonly gokei: Dec };

export type HaneiResult =
  | { readonly ok: true; readonly kekka: readonly HaneiKekka[] }
  | { readonly ok: false; readonly error: HaneiError };

const HIRITSU_GOKEI = dec('100');
const ZERO = dec('0');

type KbnResult = { readonly ok: true; readonly ryo: ReadonlyMap<BinNo, Dec | null> } | { readonly ok: false; readonly error: HaneiError };

/**
 * 材料区分ごとに、入力した単位量を比率で分けて配合表単位量を出す。
 * 結果は入力と同じ並びで返す。区分の中ではビン番号の順に見て、比率のある最後のビンで端数をそろえる。
 * 入力が全ビン空欄なら、エラーにせず全ビンを空欄にする (単位量なしの配合に戻す)。
 */
export function hanei(nyuryoku: readonly HaneiNyuryoku[]): HaneiResult {
  const ryoByBin = new Map<BinNo, Dec | null>();
  if (nyuryoku.some((n) => n.haigoRyo !== null)) {
    const kbns = [...new Set(nyuryoku.map((n) => n.kbn))].sort((a, b) => a - b);
    for (const kbn of kbns) {
      const bins = nyuryoku.filter((n) => n.kbn === kbn).toSorted((a, b) => a.binNo - b.binNo);
      const result = haneiKbn(kbn, bins);
      if (!result.ok) return result;
      result.ryo.forEach((ryo, binNo) => ryoByBin.set(binNo, ryo));
    }
  }
  return { ok: true, kekka: nyuryoku.map((n) => ({ binNo: n.binNo, tanniRyo: ryoByBin.get(n.binNo) ?? null })) };
}

// bins はビン番号順
function haneiKbn(kbn: ZairyoKbn, bins: readonly HaneiNyuryoku[]): KbnResult {
  const hiritsuBins = bins.filter((b) => b.hiritsu !== null);

  // 比率を 1 つも入れていない区分は、入力値をそのまま写す
  if (hiritsuBins.length === 0) {
    return { ok: true, ryo: new Map(bins.map((b) => [b.binNo, b.haigoRyo])) };
  }
  // 入力値が全部空欄なら、全ビン空欄 (比率の合計は見ない)
  if (bins.every((b) => b.haigoRyo === null)) {
    return { ok: true, ryo: new Map(bins.map((b) => [b.binNo, null])) };
  }

  const hiritsuGokei = sum(hiritsuBins.flatMap((b) => b.hiritsu ?? [])) ?? ZERO;
  if (cmp(hiritsuGokei, HIRITSU_GOKEI) !== 0) {
    return { ok: false, error: { kind: 'hiritsu-gokei', kbn, gokei: hiritsuGokei } };
  }

  // 合計は比率のないビンに入れた値も含める
  const gokei = sum(bins.flatMap((b) => b.haigoRyo ?? [])) ?? ZERO;
  const ryo = new Map<BinNo, Dec | null>(bins.map((b) => [b.binNo, null]));
  let wariate = ZERO;
  for (const [i, b] of hiritsuBins.entries()) {
    // 最後のビンは丸めず「合計 − ほかのビンの和」にして、和を合計にそろえる。
    // ほかのビンの桁が多いと、最後のビンが自分の小数桁より多い桁になることがある。和を合計にそろえる方を優先する
    const isLast = i === hiritsuBins.length - 1;
    const hiritsu = b.hiritsu ?? ZERO;
    const value = isLast ? sub(gokei, wariate) : round(div(mul(gokei, hiritsu), HIRITSU_GOKEI), b.keta);
    wariate = add(wariate, value);
    ryo.set(b.binNo, value);
  }
  return { ok: true, ryo };
}
