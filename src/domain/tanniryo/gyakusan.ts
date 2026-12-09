// 逆算: 計量値から配合値へ (03 R-T28〜R-T31)。
import { add, dec, div, mul, round, sub, sum, type Dec } from '../decimal.ts';
import type { BatchNo } from '../primitives.ts';
import { isKotsuzai, KBN_MIZU } from '../zairyo-kbn.ts';
import { cellsOf, hyomensuiCells, keiryoCells, mapCells, type Cells } from './cells.ts';
import type { ReportBin } from './retsu.ts';
import type { BatchForCalc } from './types.ts';

const ZERO = dec('0');
const ONE = dec('1');
const HYAKU = dec('100');

export type GyakusanBatch = {
  readonly batchNo: BatchNo;
  /** q 容量変更 = 計量値 ÷ 練量 */
  readonly yoryoHenko: Cells;
  /** r 表面水補正値 = s − q。骨材と水だけ。骨材はマイナス、水はプラス */
  readonly hoseiChi: Cells;
  /** s 表面水補正。骨材と水だけ */
  readonly hosei: Cells;
  /** t 丸め = s (ない列は q) を列の桁に丸めた値 */
  readonly marume: Cells;
  /** u 容積保証 = t ÷ 容積割増 (丸めない) */
  readonly yoseki: Cells;
  /** v 丸め = u を列の桁に丸めた値 */
  readonly marume2: Cells;
};

export type Gyakusan = {
  readonly batches: readonly GyakusanBatch[];
  /** w 逆算した配合値 = v を練量で重み付けした平均を列の桁に丸めた値 */
  readonly haigoChi: Cells;
};

/** 骨材は q ÷ (1 + 表面水率 ÷ 100)、水は q + 骨材から除いた表面水 (q − s) の合計。表面水率が空欄の骨材は 0% (R-T28、R-T29) */
function hosei(cols: readonly ReportBin[], q: Cells, ritsu: Cells): Cells {
  const kotsuzai = (v: Dec, col: ReportBin): Dec => div(v, add(ONE, div(ritsu.get(col.binNo) ?? ZERO, HYAKU)));
  const modoshi = sum(cols.filter((c) => isKotsuzai(c.kbn)).flatMap((c) => {
    const v = q.get(c.binNo);
    return v === undefined ? [] : [sub(v, kotsuzai(v, c))];
  })) ?? ZERO;
  return mapCells(cols, q, (v, col) => {
    if (isKotsuzai(col.kbn)) return kotsuzai(v, col);
    return col.kbn === KBN_MIZU ? add(v, modoshi) : null;
  });
}

function gyakusanBatch(cols: readonly ReportBin[], warimashi: Dec, batch: BatchForCalc): GyakusanBatch {
  const q = mapCells(cols, keiryoCells(batch, cols), (keiryo) => div(keiryo, batch.neriRyo));
  const s = hosei(cols, q, hyomensuiCells(batch, cols));
  const marume = cellsOf(cols, (col) => {
    const v = s.get(col.binNo) ?? q.get(col.binNo);
    return v === undefined ? null : round(v, col.keta);
  });
  const yoseki = mapCells(cols, marume, (t) => div(t, warimashi));
  return {
    batchNo: batch.batchNo,
    yoryoHenko: q,
    hoseiChi: mapCells(cols, s, (v, col) => sub(v, q.get(col.binNo) ?? v)),
    hosei: s,
    marume,
    yoseki,
    marume2: mapCells(cols, yoseki, (u, col) => round(u, col.keta)),
  };
}

/** v と練量の両方があるバッチだけで平均する (R-T31) */
function haigoChi(cols: readonly ReportBin[], batches: readonly BatchForCalc[], gyaku: readonly GyakusanBatch[]): Cells {
  return cellsOf(cols, (col) => {
    const items = gyaku.flatMap((g, i) => {
      const v = g.marume2.get(col.binNo);
      const batch = batches[i];
      return v === undefined || batch === undefined ? [] : [{ v, neri: batch.neriRyo }];
    });
    const neriKei = sum(items.map((x) => x.neri));
    const vKei = sum(items.map((x) => mul(x.v, x.neri)));
    return neriKei === null || vKei === null ? null : round(div(vKei, neriKei), col.keta);
  });
}

export function gyakusan(cols: readonly ReportBin[], warimashi: Dec, batches: readonly BatchForCalc[]): Gyakusan {
  const gyaku = batches.map((b) => gyakusanBatch(cols, warimashi, b));
  return { batches: gyaku, haigoChi: haigoChi(cols, batches, gyaku) };
}
