// 単位量計量印字記録の計算 (設計書 5.1)。DB も時計も触らない純粋な関数。
// 数値はすべて Dec。結果は Dec | null で持ち、文字にするのは format.ts。
import { mul, type Dec } from '../decimal.ts';
import type { BatchNo, BinNo, Jikoku } from '../primitives.ts';
import { cellsOf, type Cells } from './cells.ts';
import { gyakusan, type Gyakusan } from './gyakusan.ts';
import { hantei, type HanteiRetsu } from './hantei.ts';
import { junsan, type Junsan } from './junsan.ts';
import { hyojiRetsu, waritsuke, type Bin, type ReportBin, type RetsuWaritsuke } from './retsu.ts';
import type { BatchForCalc, Keikoku, TanniryoNyuryoku } from './types.ts';

export type BatchInfo = { readonly batchNo: BatchNo; readonly neriRyo: Dec; readonly keiryoJikoku: Jikoku | null };

export type TanniryoKekka = {
  readonly retsu: RetsuWaritsuke;
  /** 帳票に出さないビン (R-T03、R-T04) */
  readonly keikoku: readonly Keikoku[];
  /** バッチ数の小さい順 (R-T07、R-T08) */
  readonly batches: readonly BatchInfo[];
  readonly junsan: Junsan;
  readonly hantei: readonly HanteiRetsu[];
  readonly gyakusan: Gyakusan;
};

const byNo = (a: BinNo, b: BinNo): number => a - b;

function makeKeikoku(bins: readonly Bin[], afure: readonly ReportBin[], batches: readonly BatchForCalc[]): readonly Keikoku[] {
  const binByNo = new Map(bins.map((b) => [b.binNo, b] as const));
  const meisaiBinNos = [...new Set(batches.flatMap((b) => b.meisai.map((m) => m.binNo)))].toSorted(byNo);
  return [
    ...afure.map((b): Keikoku => ({ kind: 'afure', binNo: b.binNo, kbn: b.kbn })),
    ...meisaiBinNos.flatMap((n): Keikoku[] => {
      const bin = binByNo.get(n);
      return bin !== undefined && !bin.shiyo ? [{ kind: 'mishiyo', binNo: n, kbn: bin.kbn }] : [];
    }),
    ...meisaiBinNos.filter((n) => !binByNo.has(n)).map((n): Keikoku => ({ kind: 'masuta-nashi', binNo: n })),
  ];
}

export function keisanTanniryo(input: TanniryoNyuryoku): TanniryoKekka {
  const batches = input.batches.toSorted((a, b) => a.batchNo - b.batchNo);
  const meisaiBinNos = batches.flatMap((b) => b.meisai.map((m) => m.binNo));
  const { retsu, afure } = waritsuke(input.bins, [...input.haigoTanni.keys()], meisaiBinNos);
  const cols = hyojiRetsu(retsu);

  const keikaku: Cells = cellsOf(cols, (c) => input.haigoTanni.get(c.binNo));
  // 出荷指示配合値のないビンは配合計画値 (R-T19)。配合にないビンは順算しない
  const shiji: Cells = cellsOf(cols, (c) => {
    const k = keikaku.get(c.binNo);
    return k === undefined ? null : (input.shiji.get(c.binNo) ?? k);
  });
  const warukazu = mul(input.seizoRyo, input.yosekiWarimashi);

  return {
    retsu,
    keikoku: makeKeikoku(input.bins, afure, batches),
    batches: batches.map((b) => ({ batchNo: b.batchNo, neriRyo: b.neriRyo, keiryoJikoku: b.keiryoJikoku })),
    junsan: junsan(cols, keikaku, shiji, input.yosekiWarimashi, batches),
    hantei: hantei(cols, batches, warukazu, input.hanteiKijun, input.saKeta),
    gyakusan: gyakusan(cols, input.yosekiWarimashi, batches),
  };
}
