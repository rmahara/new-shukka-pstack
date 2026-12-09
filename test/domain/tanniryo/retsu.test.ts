import { describe, expect, it } from 'vitest';
import {
  hyojiRetsu, keiKeta, keiMei, retsuMei, waritsuke, type Bin, type ReportBin,
} from '../../../src/domain/tanniryo/retsu.ts';
import { ZAIRYO_KBNS } from '../../../src/domain/zairyo-kbn.ts';
import { binNo, makeBin, SAMPLE_BINS } from '../../golden/denpyo-20261201-001-01-01.ts';

const nos = (...n: number[]) => n.map(binNo);
const kigos = (slots: readonly (ReportBin | null)[]) => slots.map((b) => b?.kigo ?? null);

describe('列の割り付け', () => {
  it('R-T01: 区分の中は、配合で使うビンをビン番号の小さい順に①②③へ詰める (S1 と S3 なら S1、S3、空き)', () => {
    // ビン番号を逆順で渡しても、小さい順に詰める。S2 (ビン 5) は配合に単位量がないので入らない
    const { retsu, afure } = waritsuke(SAMPLE_BINS, nos(6, 4, 7, 8), []);
    expect(kigos(retsu[4])).toEqual(['S1', 'S3', null]);
    expect(kigos(retsu[1])).toEqual(['C1']);
    expect(kigos(retsu[3])).toEqual(['W1']);
    expect(kigos(retsu[5])).toEqual([null, null, null]);
    expect(afure).toEqual([]);
  });

  it('R-T01: 列の並びはセメント、混和材、水、細骨材、粗骨材、混和剤 (使う列だけを返す)', () => {
    const { retsu } = waritsuke(SAMPLE_BINS, nos(12, 1, 4, 7, 9, 8), []);
    expect(hyojiRetsu(retsu).map((b) => b.kigo)).toEqual(['C1', 'F1', 'W1', 'S1', 'G1', 'AE2']);
  });

  it('R-T02: 配合にないビンに動荷重の値があれば、配合のビンの後ろにビン番号順に足す', () => {
    // 配合は S2 だけ。動荷重にだけ S3 (6) と S1 (4) がある
    const { retsu } = waritsuke(SAMPLE_BINS, nos(5), nos(6, 4));
    expect(kigos(retsu[4])).toEqual(['S2', 'S1', 'S3']);
  });

  it('R-T02: 配合にあるビンは動荷重にあっても二重に入れない', () => {
    const { retsu } = waritsuke(SAMPLE_BINS, nos(4), nos(4, 5));
    expect(kigos(retsu[4])).toEqual(['S1', 'S2', null]);
  });

  describe('区分の列の数を超えるビン', () => {
    // 細骨材のビンを 4 つにしたマスタ (実運用では 02 B-6 が止める)
    const bins: readonly Bin[] = [...SAMPLE_BINS.filter((b) => b.binNo !== 13), makeBin(13, 4, 'S4', 0)];

    it('R-T03: 列に入れず (エラーにしない)、あふれたビンとして返す', () => {
      const { retsu, afure } = waritsuke(bins, nos(4, 5, 6, 13), []);
      expect(kigos(retsu[4])).toEqual(['S1', 'S2', 'S3']);
      expect(afure.map((b) => b.kigo)).toEqual(['S4']);
    });
  });

  it('R-T04: 未使用のビンは列に入れない (配合にあっても、動荷重にあっても)', () => {
    const bins = SAMPLE_BINS.map((b) => (b.kigo === 'S2' ? { ...b, shiyo: false } : b));
    const { retsu, afure } = waritsuke(bins, nos(4, 5, 6), nos(5));
    expect(kigos(retsu[4])).toEqual(['S1', 'S3', null]);
    expect(afure).toEqual([]);
  });

  it('R-T04: M_BIN にないビンは列に入れない', () => {
    const { retsu } = waritsuke(SAMPLE_BINS.filter((b) => b.kigo !== 'S1'), nos(4, 5), []);
    expect(kigos(retsu[4])).toEqual(['S2', null, null]);
  });
});

describe('列の見出しと計の桁', () => {
  it('R-T05: 見出しは「区分の名前 + ①②③」。列が 1 つの区分 (セメント、水) は丸数字なし', () => {
    const names = ZAIRYO_KBNS.flatMap((kbn) =>
      Array.from({ length: { 1: 1, 2: 2, 3: 1, 4: 3, 5: 3, 6: 3 }[kbn] }, (_, i) => retsuMei(kbn, i)));
    expect(names).toEqual([
      'セメント', '混和材①', '混和材②', '水', '細骨材①', '細骨材②', '細骨材③',
      '粗骨材①', '粗骨材②', '粗骨材③', '混和剤①', '混和剤②', '混和剤③',
    ]);
  });

  it('R-T05: 計の列は「細骨材計」「粗骨材計」', () => {
    expect([keiMei(4), keiMei(5)]).toEqual(['細骨材計', '粗骨材計']);
  });

  it('R-T06: 計の桁は、その区分の最初の列の桁 (S1 が 0 桁、S2 が 1 桁なら 0)', () => {
    const bins = SAMPLE_BINS.map((b) => (b.kigo === 'S2' ? { ...b, keta: 1 as const } : b));
    const { retsu } = waritsuke(bins, nos(4, 5), []);
    expect(keiKeta(retsu, 4)).toBe(0);
    const swapped = waritsuke(bins.map((b) => (b.kigo === 'S1' ? { ...b, keta: 2 as const } : b)), nos(4, 5), []);
    expect(keiKeta(swapped.retsu, 4)).toBe(2);
  });

  it('R-T06: 区分に列がなければ 0', () => {
    const { retsu } = waritsuke(SAMPLE_BINS, nos(8), []);
    expect(keiKeta(retsu, 5)).toBe(0);
  });
});
