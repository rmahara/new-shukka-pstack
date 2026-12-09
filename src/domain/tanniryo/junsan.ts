// 順算: 出荷指示配合値から設定値へ (03 R-T19〜R-T25)。
// 途中の値 (× 容積割増、表面水補正、× 練量、÷ 練量) は丸めない。丸めるのは f と k だけ。
import { add, dec, div, mul, round, sub, sum, type Dec } from '../decimal.ts';
import type { BatchNo } from '../primitives.ts';
import { isKotsuzai, KBN_MIZU } from '../zairyo-kbn.ts';
import { cellsOf, hyomensuiCells, mapCells, type Cells } from './cells.ts';
import type { ReportBin } from './retsu.ts';
import type { BatchForCalc } from './types.ts';

const ZERO = dec('0');
const HYAKU = dec('100');

export type JunsanBatch = {
  readonly batchNo: BatchNo;
  /** g 表面水補正 (%)。骨材の入力値 */
  readonly hyomensuiRitsu: Cells;
  /** h 表面水補正値 = i − f。骨材と水だけ */
  readonly hoseiChi: Cells;
  /** i 表面水補正。骨材と水だけ */
  readonly hosei: Cells;
  /** j 容量変更 = (i、ない列は f) × 練量 */
  readonly yoryoHenko: Cells;
  /** k 設定値 = j を列の桁に丸めた値 */
  readonly settei: Cells;
  /** m 設定値単位量 = k ÷ 練量 ÷ 容積割増 (丸めない) */
  readonly setteiTanni: Cells;
};

export type Junsan = {
  /** c 配合計画値 */
  readonly keikaku: Cells;
  /** d 出荷指示配合値 (指示のないビンは配合計画値。R-T19) */
  readonly shiji: Cells;
  /** e 容積保証 = d × 容積割増 (丸めない) */
  readonly yoseki: Cells;
  /** f 丸め = e を列の桁に丸めた値 */
  readonly marume: Cells;
  readonly batches: readonly JunsanBatch[];
};

/** 骨材は f × (1 + 表面水率 ÷ 100)、水は f − 骨材の表面水 (f × 表面水率 ÷ 100) の合計。表面水率が空欄の骨材は 0% (R-T21、R-T22) */
function hosei(cols: readonly ReportBin[], marume: Cells, ritsu: Cells): Cells {
  const hyomensui = (f: Dec, col: ReportBin): Dec => div(mul(f, ritsu.get(col.binNo) ?? ZERO), HYAKU);
  const kotsuzai = cols.filter((c) => isKotsuzai(c.kbn));
  const kei = sum(kotsuzai.flatMap((c) => { const f = marume.get(c.binNo); return f === undefined ? [] : [hyomensui(f, c)]; })) ?? ZERO;
  return mapCells(cols, marume, (f, col) => {
    if (isKotsuzai(col.kbn)) return add(f, hyomensui(f, col));
    return col.kbn === KBN_MIZU ? sub(f, kei) : null;
  });
}

function junsanBatch(cols: readonly ReportBin[], marume: Cells, warimashi: Dec, batch: BatchForCalc): JunsanBatch {
  const ritsu = hyomensuiCells(batch, cols);
  const i = hosei(cols, marume, ritsu);
  const n = batch.neriRyo;
  const yoryoHenko = cellsOf(cols, (col) => {
    const moto = i.get(col.binNo) ?? marume.get(col.binNo);
    return moto === undefined ? null : mul(moto, n);
  });
  const settei = mapCells(cols, yoryoHenko, (j, col) => round(j, col.keta));
  return {
    batchNo: batch.batchNo,
    hyomensuiRitsu: ritsu,
    hoseiChi: mapCells(cols, i, (v, col) => sub(v, marume.get(col.binNo) ?? v)),
    hosei: i,
    yoryoHenko,
    settei,
    setteiTanni: mapCells(cols, settei, (k) => div(div(k, n), warimashi)),
  };
}

export function junsan(
  cols: readonly ReportBin[], keikaku: Cells, shiji: Cells, warimashi: Dec, batches: readonly BatchForCalc[],
): Junsan {
  const yoseki = mapCells(cols, shiji, (d) => mul(d, warimashi));
  const marume = mapCells(cols, yoseki, (e, col) => round(e, col.keta));
  return { keikaku, shiji, yoseki, marume, batches: batches.map((b) => junsanBatch(cols, marume, warimashi, b)) };
}
