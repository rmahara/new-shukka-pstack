// 表示の書式 (03 R-T34〜R-T38)。空欄 (null) は空の文字にする。
import { toFixed, toText, round, cmp, dec, type Dec } from '../decimal.ts';
import { ZAIRYO_KBN } from '../zairyo-kbn.ts';
import type { Keikoku } from './types.ts';

const ZERO = dec('0');
const HYOMENSUI_KETA = 1;

/** 四捨五入 (0 から遠い方へ) してから固定小数にする。桁区切りなし。-0 は 0 (R-T34) */
export const formatSuchi = (value: Dec | null, keta: number): string => (value === null ? '' : toFixed(value, keta));

/** 差 (%)。正は「+0.6%」、0 は「0%」、負は「-1%」 (R-T35) */
export function formatSa(sa: Dec | null, keta: number): string {
  if (sa === null) return '';
  const rounded = round(sa, keta);
  return `${cmp(rounded, ZERO) > 0 ? '+' : ''}${toFixed(rounded, keta)}%`;
}

/** 合否判定基準。末尾の 0 を付けず「±2.5%」 (R-T36) */
export const formatKijun = (kijun: Dec | null): string => (kijun === null ? '' : `±${toText(kijun)}%`);

/** 合否 (R-T37) */
export const formatGohi = (gokaku: boolean | null): string => (gokaku === null ? '' : gokaku ? '合格' : '不合格');

/** 表面水率は小数 1 桁で表示する。計算には入力の値をそのまま使う (R-T38) */
export const formatHyomensui = (ritsu: Dec | null): string => formatSuchi(ritsu, HYOMENSUI_KETA);

/** 帳票に出さないビンの警告の文 (R-T03、R-T04)。画面の上に一覧で出す */
export function formatKeikoku(k: Keikoku): string {
  switch (k.kind) {
    case 'afure': {
      const { mei, maxBins } = ZAIRYO_KBN[k.kbn];
      return `ビン ${k.binNo}（${mei}）は${mei}の列（${maxBins}列）に入りきらないため、帳票に出していません。`;
    }
    case 'mishiyo':
      return `ビン ${k.binNo}（${ZAIRYO_KBN[k.kbn].mei}）は計量ビンマスタで未使用のため、帳票に出していません。`;
    case 'masuta-nashi':
      return `ビン ${k.binNo} は計量ビンマスタにないため、帳票に出していません。`;
  }
}
