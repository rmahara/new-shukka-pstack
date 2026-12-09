import { describe, expect, it } from 'vitest';
import { parseBinNo } from '../../src/domain/primitives.ts';
import { isKotsuzai, KBN_MIZU, ZAIRYO_KBN, ZAIRYO_KBNS, type KotsuzaiKbn, type ZairyoKbn } from '../../src/domain/zairyo-kbn.ts';

const kbns = [1, 2, 3, 4, 5, 6] as const satisfies readonly ZairyoKbn[];

describe('材料区分の表 (02 §2.5)', () => {
  it('区分ごとのビンの本数の上限の合計は 13 で、ビン番号の範囲 1〜13 と同じ', () => {
    const total = kbns.reduce((sum, k) => sum + ZAIRYO_KBN[k].maxBins, 0);
    expect(total).toBe(13);
    const binNos = Array.from({ length: 20 }, (_, i) => i + 1).filter((n) => parseBinNo(n) !== null);
    expect(binNos).toHaveLength(total);
  });

  it('名前、記号の頭、上限、表面水率の有無', () => {
    expect(kbns.map((k) => [k, ZAIRYO_KBN[k].mei, ZAIRYO_KBN[k].kigo, ZAIRYO_KBN[k].maxBins, ZAIRYO_KBN[k].hyomensui])).toEqual([
      [1, 'セメント', 'C', 1, false],
      [2, '混和材', 'F', 2, false],
      [3, '水', 'W', 1, false],
      [4, '細骨材', 'S', 3, true],
      [5, '粗骨材', 'G', 3, true],
      [6, '混和剤', 'AE', 3, false],
    ]);
  });

  it('表面水率を持つ区分は骨材 (4, 5) だけで、KotsuzaiKbn と一致する', () => {
    const kotsuzai: KotsuzaiKbn[] = [4, 5];
    expect(kbns.filter((k) => ZAIRYO_KBN[k].hyomensui)).toEqual(kotsuzai);
  });

  it('区分の外は型エラー', () => {
    // @ts-expect-error 7 は材料区分ではない
    void ZAIRYO_KBN[7];
  });

  it('区分の並びは表のキーと同じ (1〜6)。水の区分は表で「水」', () => {
    expect(ZAIRYO_KBNS).toEqual(kbns);
    expect(ZAIRYO_KBN[KBN_MIZU].mei).toBe('水');
  });

  it('isKotsuzai は表面水率を持つ区分 (4、5) だけ true', () => {
    expect(kbns.filter(isKotsuzai)).toEqual([4, 5]);
  });
});
