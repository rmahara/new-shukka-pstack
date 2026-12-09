import type { Dec } from './decimal.ts';
import type { BinNo } from './primitives.ts';

/**
 * 動荷重の明細 1 行 (バッチ × ビン) (設計書 3.4)。設定値と計量値は必ず両方ある (01 R-D06、R-D10)。
 * 表面水率は骨材のビンだけが持つ (01 R-D08)。kind は、parse するときのビンの材料区分で決める。
 */
export type MeisaiRow =
  | { readonly kind: 'kotsuzai'; readonly binNo: BinNo; readonly settei: Dec; readonly keiryo: Dec; readonly hyomensui: Dec | null }
  | { readonly kind: 'sonota'; readonly binNo: BinNo; readonly settei: Dec; readonly keiryo: Dec };

export type NonEmpty<T> = readonly [T, ...T[]];
