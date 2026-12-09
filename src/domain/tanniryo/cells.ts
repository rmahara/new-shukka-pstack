// 帳票の「列ごとの値」。列はビン番号で引く。空欄 (値がない・計算できない) は入れない。
import type { Dec } from '../decimal.ts';
import type { BinNo } from '../primitives.ts';
import { isKotsuzai } from '../zairyo-kbn.ts';
import type { ReportBin } from './retsu.ts';
import type { BatchForCalc } from './types.ts';
import type { MeisaiRow } from '../meisai.ts';

export type Cells = ReadonlyMap<BinNo, Dec>;

/** 列ごとに値を作る。null か undefined の列は空欄のまま */
export function cellsOf(cols: readonly ReportBin[], value: (col: ReportBin) => Dec | null | undefined): Cells {
  const cells = new Map<BinNo, Dec>();
  for (const col of cols) {
    const v = value(col);
    if (v !== null && v !== undefined) cells.set(col.binNo, v);
  }
  return cells;
}

/** 元の値がある列だけに f を当てる。f が null を返した列は空欄 */
export const mapCells = (cols: readonly ReportBin[], src: Cells, f: (v: Dec, col: ReportBin) => Dec | null): Cells =>
  cellsOf(cols, (col) => {
    const v = src.get(col.binNo);
    return v === undefined ? null : f(v, col);
  });

// バッチの明細から、列にあるビンの値を取り出す。列にないビンの行は無視する (03 R-T07)
function pick(batch: BatchForCalc, cols: readonly ReportBin[], value: (row: MeisaiRow, col: ReportBin) => Dec | null): Cells {
  const rows = new Map(batch.meisai.map((m) => [m.binNo, m] as const));
  return cellsOf(cols, (col) => {
    const row = rows.get(col.binNo);
    return row === undefined ? null : value(row, col);
  });
}

export const setteiCells = (batch: BatchForCalc, cols: readonly ReportBin[]): Cells => pick(batch, cols, (m) => m.settei);
export const keiryoCells = (batch: BatchForCalc, cols: readonly ReportBin[]): Cells => pick(batch, cols, (m) => m.keiryo);

/** 表面水率は骨材 (区分 4・5) の列だけ。水やセメントの行に値があっても使わない (03 R-T09) */
export const hyomensuiCells = (batch: BatchForCalc, cols: readonly ReportBin[]): Cells =>
  pick(batch, cols, (m, col) => (isKotsuzai(col.kbn) && m.kind === 'kotsuzai' ? m.hyomensui : null));
