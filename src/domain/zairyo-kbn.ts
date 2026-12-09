// 材料区分の性質は、この表だけに置く (02 §2.5)。ほかの場所は表から引く。
// 本数の上限の合計 13 は、ビン番号の範囲 1〜13 と同じで、帳票の列数から来ている。
export const ZAIRYO_KBN = {
  1: { mei: 'セメント', kigo: 'C', maxBins: 1, hyomensui: false },
  2: { mei: '混和材', kigo: 'F', maxBins: 2, hyomensui: false },
  3: { mei: '水', kigo: 'W', maxBins: 1, hyomensui: false },
  4: { mei: '細骨材', kigo: 'S', maxBins: 3, hyomensui: true },
  5: { mei: '粗骨材', kigo: 'G', maxBins: 3, hyomensui: true },
  6: { mei: '混和剤', kigo: 'AE', maxBins: 3, hyomensui: false },
} as const;

export type ZairyoKbn = keyof typeof ZAIRYO_KBN;
/** 表面水率を持つ区分 */
export type KotsuzaiKbn = 4 | 5;

/** 区分の並び (1〜6)。表のキーから作るので、表と食い違わない。帳票の列の並びもこの順 */
export const ZAIRYO_KBNS = Object.keys(ZAIRYO_KBN).map(Number) as readonly ZairyoKbn[];

/** 水の区分。骨材の表面水の補正が入る (03 R-T22、R-T29) */
export const KBN_MIZU = 3;

/** 表面水率を持つ区分 (骨材) か。表の hyomensui から引く */
export const isKotsuzai = (kbn: ZairyoKbn): kbn is KotsuzaiKbn => ZAIRYO_KBN[kbn].hyomensui;
