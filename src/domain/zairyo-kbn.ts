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
