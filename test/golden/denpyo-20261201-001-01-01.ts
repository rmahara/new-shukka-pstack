// 旧サンプル伝票 2026-12-01 001-01-01 の入力 (設計書 5.3)。値は旧の DbInitSample.cs から写した固定データ。
//   伝票: 製造量 3.75、配合 A04163、容積割増 1.015 (:248)
//   出荷指示配合値: 水 173.0、ビン 4 は 335 (:229-230)
//   バッチ 1 は練量 2.00、バッチ 2 は練量 1.75 (:306-313)
//   設定: 基準 1, 2, 1, 3, 3, 3、差の桁 0 (02 §2.2)
import { dec, type Dec } from '../../src/domain/decimal.ts';
import type { MeisaiRow } from '../../src/domain/meisai.ts';
import {
  parseBatchNo, parseBinKigo, parseBinNo, parseJikoku,
  type BatchNo, type BinNo, type Jikoku, type KeiryoKeta,
} from '../../src/domain/primitives.ts';
import type { Bin } from '../../src/domain/tanniryo/retsu.ts';
import type { BatchForCalc, HanteiKijun, TanniryoNyuryoku } from '../../src/domain/tanniryo/types.ts';
import { isKotsuzai, type ZairyoKbn } from '../../src/domain/zairyo-kbn.ts';

/** parse の結果を取り出す。テストの固定データが規則を外れていたら、その場で落とす */
export function must<T>(value: T | null, what: string): T {
  if (value === null) throw new Error(`テストの固定データが不正です: ${what}`);
  return value;
}

export const d = (text: string): Dec => dec(text);
export const binNo = (n: number): BinNo => must(parseBinNo(n), `ビン ${n}`);
export const batchNo = (n: number): BatchNo => must(parseBatchNo(n), `バッチ ${n}`);
export const jikoku = (text: string): Jikoku => must(parseJikoku(text), `時刻 ${text}`);

export function makeBin(no: number, kbn: ZairyoKbn, kigo: string, keta: KeiryoKeta, shiyo = true): Bin {
  return { binNo: binNo(no), kbn, kigo: must(parseBinKigo(kigo), `ビン記号 ${kigo}`), keta, shiyo };
}

/** 旧サンプルの計量ビン (M_BIN)。水 1 桁、混和剤 2 桁、ほかは 0 桁 (DbInitSample.cs:60-80) */
export const SAMPLE_BINS: readonly Bin[] = [
  makeBin(1, 5, 'G1', 0), makeBin(2, 5, 'G2', 0), makeBin(3, 5, 'G3', 0),
  makeBin(4, 4, 'S1', 0), makeBin(5, 4, 'S2', 0), makeBin(6, 4, 'S3', 0),
  makeBin(7, 3, 'W1', 1), makeBin(8, 1, 'C1', 0),
  makeBin(9, 2, 'F1', 0), makeBin(10, 2, 'F2', 0),
  makeBin(11, 6, 'AE1', 2), makeBin(12, 6, 'AE2', 2), makeBin(13, 6, 'AE3', 2),
];

const kbnOf = (no: number): ZairyoKbn => SAMPLE_BINS.find((b) => b.binNo === no)?.kbn ?? 1;

/** 配合 A04163 の配合表単位量 (M_HAIGO_TANNI.TANNI_RYO)。C1、W1、S1、S2、S3、G1、G2、AE1、AE2 */
export const A04163_TANNI: ReadonlyMap<BinNo, Dec> = new Map([
  [8, '302'], [7, '172.0'], [4, '337'], [5, '295'], [6, '211'], [1, '541'], [2, '443'], [11, '3.02'], [12, '1.51'],
].map(([n, v]) => [binNo(Number(n)), d(String(v))] as const));

/** 予定 001-01 の出荷指示配合値 (T_YOTEI_SHIJI)。水と細骨材①だけ */
export const SHIJI_001_01: ReadonlyMap<BinNo, Dec> = new Map([
  [binNo(7), d('173.0')],
  [binNo(4), d('335')],
]);

export const HANTEI_KIJUN: HanteiKijun = { 1: d('1'), 2: d('2'), 3: d('1'), 4: d('3'), 5: d('3'), 6: d('3') };

/** バッチの明細を作る。ビン番号、設定値、計量値、表面水率は同じ並びで渡す */
export function makeMeisai(
  bins: readonly number[], settei: readonly string[], keiryo: readonly string[], hyomensui: readonly (string | null)[],
): MeisaiRow[] {
  return bins.map((n, i): MeisaiRow => {
    const base = { binNo: binNo(n), settei: d(settei[i] ?? ''), keiryo: d(keiryo[i] ?? '') };
    const ritsu = hyomensui[i];
    return isKotsuzai(kbnOf(n)) ? { kind: 'kotsuzai', ...base, hyomensui: ritsu === null || ritsu === undefined ? null : d(ritsu) } : { kind: 'sonota', ...base };
  });
}

const BINS_IN_BATCH = [8, 7, 4, 5, 6, 1, 2, 11, 12];

export const BATCH_1: BatchForCalc = {
  batchNo: batchNo(1), neriRyo: d('2.00'), keiryoJikoku: jikoku('08:12'),
  meisai: makeMeisai(
    BINS_IN_BATCH,
    ['614', '273.1', '698', '618', '450', '1105', '912', '6.14', '3.06'],
    ['614', '269.7', '693', '616', '442', '1102', '918', '6.08', '3.04'],
    [null, null, '2.6', '3.4', '5.1', '0.6', '1.3', null, null],
  ),
};

export const BATCH_2: BatchForCalc = {
  batchNo: batchNo(2), neriRyo: d('1.75'), keiryoJikoku: jikoku('08:16'),
  meisai: makeMeisai(
    BINS_IN_BATCH,
    ['537', '247.3', '608', '539', '392', '967', '795', '5.37', '2.68'],
    ['535', '245.8', '607', '542', '384', '963', '804', '5.38', '2.65'],
    [null, null, '2.2', '3.0', '4.7', '0.6', '1.0', null, null],
  ),
};

export const SAMPLE_INPUT: TanniryoNyuryoku = {
  seizoRyo: d('3.75'),
  yosekiWarimashi: d('1.015'),
  haigoTanni: A04163_TANNI,
  shiji: SHIJI_001_01,
  bins: SAMPLE_BINS,
  batches: [BATCH_1, BATCH_2],
  hanteiKijun: HANTEI_KIJUN,
  saKeta: 0,
};
