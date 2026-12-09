// 帳票の列の割り付け (03 R-T01〜R-T06)。単位量計量印字記録と納入書の配合表が同じ詰め方を使う。
import type { BinKigo, BinNo, KeiryoKeta } from '../primitives.ts';
import { ZAIRYO_KBN, ZAIRYO_KBNS, type KotsuzaiKbn, type ZairyoKbn } from '../zairyo-kbn.ts';

/** 帳票の列になるビン */
export type ReportBin = { readonly binNo: BinNo; readonly kbn: ZairyoKbn; readonly kigo: BinKigo; readonly keta: KeiryoKeta };

/** 今の m_bin の 1 行 */
export type Bin = ReportBin & { readonly shiyo: boolean };

type Slots<N extends 1 | 2 | 3, T> =
  N extends 1 ? readonly [T | null] : N extends 2 ? readonly [T | null, T | null] : readonly [T | null, T | null, T | null];

/** 列の割り付けの結果。区分ごとに長さの決まったタプルなので、区分の上限を超える列は型の上で作れない。空き列は null */
export type RetsuWaritsuke = { readonly [K in ZairyoKbn]: Slots<(typeof ZAIRYO_KBN)[K]['maxBins'], ReportBin> };

export type Waritsuke = {
  readonly retsu: RetsuWaritsuke;
  /** 区分の列の数を超えて列に入らなかったビン。詰める順 (配合のビン、動荷重だけのビン) に並ぶ (R-T03) */
  readonly afure: readonly ReportBin[];
};

const byBinNo = (a: ReportBin, b: ReportBin): number => a.binNo - b.binNo;

// 長さは区分の上限と同じなので、タプルの型へ直す。この 1 か所だけが型を信じる
function pad<K extends ZairyoKbn>(kbn: K, bins: readonly ReportBin[]): RetsuWaritsuke[K] {
  const slots = Array.from({ length: ZAIRYO_KBN[kbn].maxBins }, (_, i) => bins[i] ?? null);
  return slots as unknown as RetsuWaritsuke[K];
}

/**
 * 配合ごとに、ビンを帳票の列へ詰める。区分の中は、配合で使うビン (haigoBinNos) をビン番号の小さい順に①②③へ詰め、
 * その後ろに、配合にないのに動荷重に値があるビン (tsuikaBinNos) をビン番号の小さい順に足す (R-T01、R-T02)。
 * 未使用のビンと M_BIN にないビンは列に入れない (R-T04)。区分の列の数を超えたビンはエラーにせず afure に返す (R-T03)。
 */
export function waritsuke(bins: readonly Bin[], haigoBinNos: readonly BinNo[], tsuikaBinNos: readonly BinNo[]): Waritsuke {
  const used = bins.filter((b) => b.shiyo);
  const haigo = used.filter((b) => haigoBinNos.includes(b.binNo)).toSorted(byBinNo);
  const tsuika = used.filter((b) => tsuikaBinNos.includes(b.binNo) && !haigoBinNos.includes(b.binNo)).toSorted(byBinNo);

  const filled: Record<ZairyoKbn, ReportBin[]> = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
  const afure: ReportBin[] = [];
  for (const bin of [...haigo, ...tsuika]) {
    const slots = filled[bin.kbn];
    (slots.length < ZAIRYO_KBN[bin.kbn].maxBins ? slots : afure).push(bin);
  }
  const retsu: RetsuWaritsuke = {
    1: pad(1, filled[1]), 2: pad(2, filled[2]), 3: pad(3, filled[3]),
    4: pad(4, filled[4]), 5: pad(5, filled[5]), 6: pad(6, filled[6]),
  };
  return { retsu, afure };
}

/** 帳票に出す列 (使っている材料の列だけ。計の列は含めない)。並びはセメント、混和材、水、細骨材、粗骨材、混和剤 */
export const hyojiRetsu = (retsu: RetsuWaritsuke): readonly ReportBin[] =>
  ZAIRYO_KBNS.flatMap((kbn) => (retsu[kbn] as readonly (ReportBin | null)[]).filter((b): b is ReportBin => b !== null));

const MARU_SUJI = ['①', '②', '③'] as const;

/** 配合表の列の名前 (R-T05)。区分の名前 + 区分の中の順番の丸数字。列が 1 つの区分 (セメント、水) は丸数字なし */
export function retsuMei(kbn: ZairyoKbn, slot: number): string {
  const { mei, maxBins } = ZAIRYO_KBN[kbn];
  return maxBins === 1 ? mei : `${mei}${MARU_SUJI[slot] ?? ''}`;
}

/** 計の列の名前 (R-T05): 「細骨材計」「粗骨材計」 */
export const keiMei = (kbn: KotsuzaiKbn): string => `${ZAIRYO_KBN[kbn].mei}計`;

/** 計の列の桁 (R-T06)。その区分の最初の列の桁。列がなければ 0 */
export const keiKeta = (retsu: RetsuWaritsuke, kbn: KotsuzaiKbn): KeiryoKeta => retsu[kbn][0]?.keta ?? 0;
