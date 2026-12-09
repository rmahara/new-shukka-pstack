import type { Dec } from '../decimal.ts';
import type { MeisaiRow } from '../meisai.ts';
import type { BatchNo, BinNo, Jikoku, SaKeta } from '../primitives.ts';
import type { ZairyoKbn } from '../zairyo-kbn.ts';
import type { Bin } from './retsu.ts';

/** 合否判定基準 (±%)。6 材料すべてが必ずあるので、「基準がないから 0」という状態 (03 R-T17) は作れない */
export type HanteiKijun = { readonly [K in ZairyoKbn]: Dec };

/** 計算に使うバッチ 1 つ分 (設計書 5.1)。練量は 0 より大きい (境界で検証する。01 R-D05) */
export type BatchForCalc = {
  readonly batchNo: BatchNo;
  readonly neriRyo: Dec;
  /** 旧データには空の計量時刻がある (01 §4.2.10) */
  readonly keiryoJikoku: Jikoku | null;
  readonly meisai: readonly MeisaiRow[];
};

/**
 * 計算の入力 (1 伝票分)。製造量と容積割増は 0 より大きい (境界で検証する。03 R-T11、R-T27、R-T33 の null・0 以下の分岐は持たない)。
 */
export type TanniryoNyuryoku = {
  readonly seizoRyo: Dec;
  readonly yosekiWarimashi: Dec;
  /** 配合計画値。tanni_ryo があるビンだけ */
  readonly haigoTanni: ReadonlyMap<BinNo, Dec>;
  /** 出荷指示配合値。行があるビンだけ (設計書 2.5) */
  readonly shiji: ReadonlyMap<BinNo, Dec>;
  /** 今の m_bin */
  readonly bins: readonly Bin[];
  /** バッチ数の小さい順 (順でなくても、結果はバッチ数の順になる) */
  readonly batches: readonly BatchForCalc[];
  /** 出力条件画面の値 (保存しない) */
  readonly hanteiKijun: HanteiKijun;
  readonly saKeta: SaKeta;
};

/** 帳票に出さないビンの警告 (03 R-T03、R-T04)。文にするのは format.ts */
export type Keikoku =
  | { readonly kind: 'afure'; readonly binNo: BinNo; readonly kbn: ZairyoKbn }
  | { readonly kind: 'mishiyo'; readonly binNo: BinNo; readonly kbn: ZairyoKbn }
  | { readonly kind: 'masuta-nashi'; readonly binNo: BinNo };

/** 単位量〔A〕〔B〕・設定値単位量を、計量値の小数桁より何桁多く出すか。計量値の桁で丸めると誤差が大きくなるため */
export const TANNI_KETA_TSUIKA = 1;
