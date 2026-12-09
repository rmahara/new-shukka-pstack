// 帳票 1 枚 (伝票 1 つ) 分の入力と計算結果。ヘッダーの値と、計算に使ったバッチ、計算の結果をまとめる。
import type { Dec } from '../decimal.ts';
import type { HaigoNo, Jikoku } from '../primitives.ts';
import type { DenpyoKey } from '../shukka-key.ts';
import { formatYotei } from '../shukka-key.ts';
import { formatKeikoku } from './format.ts';
import { keisanTanniryo, type TanniryoKekka } from './keisan.ts';
import type { BatchForCalc, TanniryoNyuryoku } from './types.ts';

/** 帳票のヘッダー (03 §1.5)。製造量と容積割増は計算の入力と同じ値 */
export type TanniryoHeader = {
  readonly key: DenpyoKey;
  readonly sekoshaMei: string;
  readonly genbaMei: string;
  readonly haigoNo: HaigoNo;
  readonly yobikata: string;
  readonly shaBan: string;
  readonly seizoRyo: Dec;
  readonly hatsuJikoku: Jikoku;
  readonly yosekiWarimashi: Dec;
};

export type TanniryoDenpyo = {
  readonly header: TanniryoHeader;
  /** バッチ数の小さい順。計量値 (n の行) は計算の結果に含まれないので、ここから取る */
  readonly batches: readonly BatchForCalc[];
  readonly kekka: TanniryoKekka;
};

export function tanniryoDenpyo(header: TanniryoHeader, input: TanniryoNyuryoku): TanniryoDenpyo {
  return { header, batches: input.batches.toSorted((a, b) => a.batchNo - b.batchNo), kekka: keisanTanniryo(input) };
}

/** 帳票に出さないビンの警告の文 (03 §1.4)。「2026-12-01 出荷No 001-01 の伝票No 2: ビン 6（細骨材）は…」 */
export const keikokuBun = (d: TanniryoDenpyo): readonly string[] =>
  d.kekka.keikoku.map((k) => `${d.header.key.shukkaBi} 出荷No ${formatYotei(d.header.key)} の伝票No ${d.header.key.ruikeiDaisu}: ${formatKeikoku(k)}`);
