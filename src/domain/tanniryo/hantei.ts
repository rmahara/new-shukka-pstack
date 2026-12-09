// 判定: 設定値の単位量〔A〕、運搬車 1 台平均単位量〔B〕、差、合否 (03 R-T10〜R-T18)。
// A と B は設定値・計量値の合計 (動荷重の値。順算の k ではない) から出す。
import { cmp, dec, div, mul, round, sub, sum, type Dec } from '../decimal.ts';
import type { BinNo, SaKeta } from '../primitives.ts';
import { isKotsuzai, ZAIRYO_KBNS, type KotsuzaiKbn, type ZairyoKbn } from '../zairyo-kbn.ts';
import { keiryoCells, setteiCells } from './cells.ts';
import type { ReportBin } from './retsu.ts';
import { TANNI_KETA_TSUIKA, type BatchForCalc, type HanteiKijun } from './types.ts';

const ZERO = dec('0');
const HYAKU = dec('100');

/** 判定の 1 列。個別のビンの列か、骨材の区分の計の列 */
export type Taisho =
  | { readonly kind: 'bin'; readonly binNo: BinNo }
  | { readonly kind: 'kei'; readonly kbn: KotsuzaiKbn };

export type HanteiRetsu = {
  readonly taisho: Taisho;
  readonly kbn: ZairyoKbn;
  /** 設定計・計量値計 (R-T10)。バッチの合計。値がなければ null。計の列は null */
  readonly setteiKei: Dec | null;
  readonly keiryoKei: Dec | null;
  /** 〔A〕〔B〕。計の列は丸めた後の各列の合計 (R-T13) */
  readonly a: Dec | null;
  readonly b: Dec | null;
  /** 差 (%)。丸めた後の値。差を出す列だけ (R-T14) */
  readonly sa: Dec | null;
  readonly kijun: Dec | null;
  /** 合否。true 合格、false 不合格 */
  readonly gokaku: boolean | null;
};

type Tanni = { readonly a: Dec | null; readonly b: Dec | null };

/** 差と合否。丸めた後の A と B から出し、合否は丸めた後の差で決める。境界は合格 (R-T15、R-T16) */
function sabun(a: Dec | null, b: Dec | null, kbn: ZairyoKbn, kijun: HanteiKijun, saKeta: SaKeta): Pick<HanteiRetsu, 'sa' | 'kijun' | 'gokaku'> {
  if (a === null || b === null || cmp(a, ZERO) === 0) return { sa: null, kijun: null, gokaku: null };
  const sa = round(mul(div(sub(b, a), a), HYAKU), saKeta);
  const k = kijun[kbn];
  return { sa, kijun: k, gokaku: cmp(sub(ZERO, k), sa) <= 0 && cmp(sa, k) <= 0 };
}

export function hantei(
  cols: readonly ReportBin[], batches: readonly BatchForCalc[], warukazu: Dec, kijun: HanteiKijun, saKeta: SaKeta,
): readonly HanteiRetsu[] {
  const kei = (pick: typeof setteiCells, col: ReportBin): Dec | null =>
    sum(batches.flatMap((b) => pick(b, cols).get(col.binNo) ?? []));
  const tanni = (total: Dec | null, col: ReportBin): Dec | null =>
    total === null ? null : round(div(total, warukazu), col.keta + TANNI_KETA_TSUIKA);

  return ZAIRYO_KBNS.flatMap((kbn) => {
    const kbnCols = cols.filter((c) => c.kbn === kbn);
    const rows = kbnCols.map((col): HanteiRetsu => {
      const setteiKei = kei(setteiCells, col);
      const keiryoKei = kei(keiryoCells, col);
      const [a, b] = [tanni(setteiKei, col), tanni(keiryoKei, col)];
      // 骨材の個別の列は差を出さない。計の列で出す (R-T14)
      const s: Pick<HanteiRetsu, 'sa' | 'kijun' | 'gokaku'> = isKotsuzai(kbn) ? { sa: null, kijun: null, gokaku: null } : sabun(a, b, kbn, kijun, saKeta);
      return { taisho: { kind: 'bin', binNo: col.binNo }, kbn, setteiKei, keiryoKei, a, b, ...s };
    });
    if (!isKotsuzai(kbn) || kbnCols.length === 0) return rows;
    const t: Tanni = { a: sum(rows.flatMap((r) => r.a ?? [])), b: sum(rows.flatMap((r) => r.b ?? [])) };
    return [...rows, { taisho: { kind: 'kei', kbn }, kbn, setteiKei: null, keiryoKei: null, ...t, ...sabun(t.a, t.b, kbn, kijun, saKeta) }];
  });
}
