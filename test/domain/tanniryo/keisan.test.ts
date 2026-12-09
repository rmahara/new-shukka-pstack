import { describe, expect, it } from 'vitest';
import { toFixed, toText, type Dec } from '../../../src/domain/decimal.ts';
import type { MeisaiRow } from '../../../src/domain/meisai.ts';
import { formatGohi, formatKeikoku, formatKijun, formatSa } from '../../../src/domain/tanniryo/format.ts';
import type { HanteiRetsu } from '../../../src/domain/tanniryo/hantei.ts';
import { keisanTanniryo } from '../../../src/domain/tanniryo/keisan.ts';
import type { Bin } from '../../../src/domain/tanniryo/retsu.ts';
import type { BatchForCalc, HanteiKijun, TanniryoNyuryoku } from '../../../src/domain/tanniryo/types.ts';
import {
  A04163_TANNI, BATCH_1, BATCH_2, batchNo, binNo, d, HANTEI_KIJUN, jikoku, makeBin, makeMeisai, must, SAMPLE_BINS, SAMPLE_INPUT, SHIJI_001_01,
} from '../../golden/denpyo-20261201-001-01-01.ts';

const entries = (pairs: readonly (readonly [number, string])[]) => new Map(pairs.map(([n, v]) => [binNo(n), d(v)] as const));

/** 小さな入力を作る。指定しない所は、製造量 1、容積割増 1、基準 HANTEI_KIJUN、差の桁 0 */
function mk(over: Partial<TanniryoNyuryoku> & { batches: readonly BatchForCalc[] }): TanniryoNyuryoku {
  return {
    seizoRyo: d('1'), yosekiWarimashi: d('1'), haigoTanni: new Map(), shiji: new Map(),
    bins: SAMPLE_BINS, hanteiKijun: HANTEI_KIJUN, saKeta: 0, ...over,
  };
}

const batch = (no: number, neri: string, meisai: readonly MeisaiRow[], time: string | null = '08:00'): BatchForCalc => ({
  batchNo: batchNo(no), neriRyo: d(neri), keiryoJikoku: time === null ? null : jikoku(time), meisai,
});

/** ビン 1 つだけ (セメント) の判定。設定値 1000、計量値 b を 1 バッチで入れる */
function cementHantei(keiryo: string, saKeta: 0 | 1 | 2 = 0): HanteiRetsu {
  const input = mk({
    haigoTanni: entries([[8, '1000']]), saKeta,
    batches: [batch(1, '1', makeMeisai([8], ['1000'], [keiryo], [null]))],
  });
  const row = keisanTanniryo(input).hantei[0];
  if (row === undefined) throw new Error('判定の行がありません');
  return row;
}

const byKigo = (kigo: string, bins: readonly Bin[] = SAMPLE_BINS) => binNo(must(bins.find((b) => b.kigo === kigo)?.binNo ?? null, kigo));
const text = (v: Dec | null | undefined): string | null => (v === null || v === undefined ? null : toText(v));

describe('バッチの値の取り出し', () => {
  it('R-T07: バッチはバッチ数の小さい順に重なりなく並ぶ。列に入らないビンだけのバッチも含む', () => {
    const bins = SAMPLE_BINS.map((b) => (b.kigo === 'G3' ? { ...b, shiyo: false } : b));
    const onlyUnused = batch(3, '1', makeMeisai([3], ['10'], ['10'], [null]));
    const kekka = keisanTanniryo({ ...SAMPLE_INPUT, bins, batches: [onlyUnused, BATCH_2, BATCH_1] });
    expect(kekka.batches.map((b) => b.batchNo)).toEqual([1, 2, 3]);
    expect(kekka.junsan.batches.map((b) => b.batchNo)).toEqual([1, 2, 3]);
    expect(kekka.gyakusan.batches.map((b) => b.batchNo)).toEqual([1, 2, 3]);
  });

  it('R-T08: 練量と計量時刻はバッチごとの値。計量時刻のないバッチ (旧データ) は null', () => {
    const noTime = { ...BATCH_2, keiryoJikoku: null };
    const kekka = keisanTanniryo({ ...SAMPLE_INPUT, batches: [BATCH_1, noTime] });
    expect(kekka.batches.map((b) => [toText(b.neriRyo), b.keiryoJikoku])).toEqual([['2', '08:12'], ['1.75', null]]);
  });

  it('R-T09: 表面水率は骨材 (区分 4・5) の列だけに使う。水の行に値があっても使わない', () => {
    const water: MeisaiRow = { kind: 'kotsuzai', binNo: binNo(7), settei: d('100'), keiryo: d('100'), hyomensui: d('9') };
    const s1: MeisaiRow = { kind: 'kotsuzai', binNo: binNo(4), settei: d('100'), keiryo: d('100'), hyomensui: d('2.6') };
    const kekka = keisanTanniryo(mk({
      yosekiWarimashi: d('1.015'), seizoRyo: d('2'),
      haigoTanni: entries([[7, '172.0'], [4, '337']]),
      batches: [batch(1, '2', [water, s1])],
    }));
    const b = kekka.junsan.batches[0];
    expect(b?.hyomensuiRitsu.has(binNo(7))).toBe(false);
    expect(text(b?.hyomensuiRitsu.get(binNo(4)))).toBe('2.6');
    // 水の i = f − S1 の表面水 = 174.6 − 342 × 0.026
    expect(text(b?.hosei.get(binNo(7)))).toBe('165.708');
  });
});

describe('判定 (〔A〕〔B〕・差・合否)', () => {
  it('R-T10: 設定計と計量値計は列のバッチの合計。どのバッチにも値がない列は null', () => {
    const kekka = keisanTanniryo({ ...SAMPLE_INPUT, haigoTanni: new Map([...A04163_TANNI, [binNo(3), d('100')]]) });
    const row = (k: string) => kekka.hantei.find((h) => h.taisho.kind === 'bin' && h.taisho.binNo === byKigo(k));
    expect([text(row('C1')?.setteiKei), text(row('C1')?.keiryoKei)]).toEqual(['1151', '1149']);
    const g3 = row('G3');
    expect([g3?.setteiKei, g3?.keiryoKei, g3?.a, g3?.b, g3?.sa, g3?.gokaku]).toEqual([null, null, null, null, null, null]);
  });

  it('R-T11: 割る数は製造量 × 容積割増 (設定計 300、製造量 2、容積割増 1.5 → 〔A〕100.0)', () => {
    const kekka = keisanTanniryo(mk({
      seizoRyo: d('2'), yosekiWarimashi: d('1.5'), haigoTanni: entries([[8, '300']]),
      batches: [batch(1, '2', makeMeisai([8], ['300'], ['300'], [null]))],
    }));
    expect(toFixed(must(kekka.hantei[0]?.a ?? null, 'A'), 1)).toBe('100.0');
  });

  it('R-T13: 値が 1 つもない区分の計は null (列はあるが動荷重の値がない)', () => {
    const kekka = keisanTanniryo({ ...SAMPLE_INPUT, batches: [{ ...BATCH_1, meisai: BATCH_1.meisai.filter((m) => m.binNo !== binNo(1) && m.binNo !== binNo(2)) }] });
    const kei = kekka.hantei.find((h) => h.taisho.kind === 'kei' && h.taisho.kbn === 5);
    expect([kei?.a, kei?.b, kei?.sa, kei?.gokaku]).toEqual([null, null, null, null]);
  });

  it('R-T13: 区分に列がなければ計の行を作らない', () => {
    const kekka = keisanTanniryo(mk({
      haigoTanni: entries([[8, '300']]), batches: [batch(1, '1', makeMeisai([8], ['300'], ['300'], [null]))],
    }));
    expect(kekka.hantei.map((h) => h.taisho)).toEqual([{ kind: 'bin', binNo: 8 }]);
  });

  it('R-T14: 差を出す列は、セメント・混和材・水・混和剤の個別列と、細骨材計・粗骨材計。骨材の個別の列は出さない', () => {
    // 配合 B02418: C1、F1、W1、S1、S2、G2、AE1
    const kekka = keisanTanniryo(mk({
      haigoTanni: entries([[8, '380'], [9, '30'], [7, '175.0'], [4, '429'], [5, '351'], [2, '960'], [11, '3.80']]),
      batches: [batch(1, '1', makeMeisai([8, 9, 7, 4, 5, 2, 11], ['380', '30', '175', '429', '351', '960', '3.8'], ['380', '30', '175', '429', '351', '960', '3.8'], [null, null, null, '2', '2', '1', null]))],
    }));
    const label = (h: HanteiRetsu) => (h.taisho.kind === 'kei' ? `計${h.taisho.kbn}` : `ビン${h.taisho.binNo}`);
    expect(kekka.hantei.map((h) => [label(h), h.sa !== null])).toEqual([
      ['ビン8', true], ['ビン9', true], ['ビン7', true], ['ビン4', false], ['ビン5', false], ['計4', true],
      ['ビン2', false], ['計5', true], ['ビン11', true],
    ]);
  });

  describe('差と合否', () => {
    it('R-T15: 差は丸めた後の A と B から出す (A 333.3、B 333.7 → 0.12。丸める前の値からなら 0.10)', () => {
      // 製造量 3、設定計 1000、計量計 1001。A は 333.333… → 333.3、B は 333.666… → 333.7
      const input = mk({
        seizoRyo: d('3'), haigoTanni: entries([[8, '1000']]), saKeta: 2,
        batches: [batch(1, '1', makeMeisai([8], ['1000'], ['1001'], [null]))],
      });
      const row = keisanTanniryo(input).hantei[0];
      expect([toFixed(must(row?.a ?? null, 'A'), 1), toFixed(must(row?.b ?? null, 'B'), 1), text(row?.sa)]).toEqual(['333.3', '333.7', '0.12']);
    });

    it('R-T15: A が 0 なら差を出さない', () => {
      const input = mk({ haigoTanni: entries([[8, '1000']]), batches: [batch(1, '1', makeMeisai([8], ['0'], ['5'], [null]))] });
      const row = keisanTanniryo(input).hantei[0];
      expect([text(row?.a), text(row?.b), row?.sa, row?.gokaku]).toEqual(['0', '5', null, null]);
    });

    it('R-T15: 差を丸めて -0 になったら 0 にする (表示も「0%」)', () => {
      const row = cementHantei('999.8');
      expect(text(row.sa)).toBe('0');
      expect(formatSa(row.sa, 0)).toBe('0%');
    });

    it.each([
      ['985', '-2', false, '差 -1.5 は丸めで -2 になり不合格'],
      ['990', '-1', true, '差 -1 は境界で合格'],
      ['995', '-1', true, '差 -0.5 は丸めで -1 になり合格'],
      ['1000', '0', true, '差 0 は合格'],
      ['1010', '1', true, '差 +1 は境界で合格'],
      ['1015', '2', false, '差 +1.5 は丸めで +2 になり不合格'],
    ])('R-T16: 計量値 %s、基準 1 → 差 %s、合格 %s (%s)', (keiryo, sa, gokaku) => {
      const row = cementHantei(keiryo);
      expect([text(row.sa), row.gokaku]).toEqual([sa, gokaku]);
    });

    it('R-T17: 基準は材料区分ごとの値。6 区分すべてが必須で、基準のない状態は型で作れない', () => {
      const kijun: HanteiKijun = { 1: d('0.5'), 2: d('2'), 3: d('1'), 4: d('3'), 5: d('3'), 6: d('3') };
      const kekka = keisanTanniryo(mk({
        hanteiKijun: kijun, haigoTanni: entries([[8, '1000'], [7, '100']]),
        batches: [batch(1, '1', makeMeisai([8, 7], ['1000', '100'], ['1000', '100'], [null, null]))],
      }));
      expect(kekka.hantei.map((h) => text(h.kijun))).toEqual(['0.5', '1']);
      // @ts-expect-error 区分 2〜6 の基準がない入力は型エラー (旧は「基準がなければ 0」にしていた)
      const missing: HanteiKijun = { 1: d('1') };
      expect(Object.keys(missing)).toEqual(['1']);
    });
  });
});

describe('帳票に出さないビンの警告', () => {
  const s4 = makeBin(13, 4, 'S4', 0);
  const withS4: readonly Bin[] = [...SAMPLE_BINS.filter((b) => b.binNo !== 13), s4];

  it('R-T03: 区分の列に入りきらないビンは警告にし、計・〔A〕〔B〕にも入れない', () => {
    const kekka = keisanTanniryo(mk({
      bins: withS4, haigoTanni: entries([[4, '100'], [5, '100'], [6, '100'], [13, '100']]),
      batches: [batch(1, '1', makeMeisai([4, 5, 6, 13], ['100', '100', '100', '999'], ['100', '100', '100', '999'], [null, null, null, null]).map((m) => (m.binNo === 13 ? { ...m, kind: 'kotsuzai' as const, hyomensui: null } : m)))],
    }));
    expect(kekka.keikoku).toEqual([{ kind: 'afure', binNo: 13, kbn: 4 }]);
    const kei = kekka.hantei.find((h) => h.taisho.kind === 'kei');
    expect(toFixed(must(kei?.a ?? null, 'A'), 1)).toBe('300.0');
    expect(kekka.keikoku.map(formatKeikoku)).toEqual(['ビン 13（細骨材）は細骨材の列（3列）に入りきらないため、帳票に出していません。']);
  });

  it('R-T04: 動荷重に値があるのに未使用のビンは警告にし、列にも計にも入れない', () => {
    const bins = SAMPLE_BINS.map((b) => (b.kigo === 'S2' ? { ...b, shiyo: false } : b));
    const kekka = keisanTanniryo(mk({
      bins, haigoTanni: entries([[4, '100'], [5, '100']]),
      batches: [batch(1, '1', makeMeisai([4, 5], ['100', '500'], ['100', '500'], [null, null]))],
    }));
    expect(kekka.keikoku).toEqual([{ kind: 'mishiyo', binNo: 5, kbn: 4 }]);
    expect(kekka.keikoku.map(formatKeikoku)).toEqual(['ビン 5（細骨材）は計量ビンマスタで未使用のため、帳票に出していません。']);
    const kei = kekka.hantei.find((h) => h.taisho.kind === 'kei');
    expect(toFixed(must(kei?.a ?? null, 'A'), 1)).toBe('100.0');
  });

  it('R-T04: M_BIN にないビンは警告にする', () => {
    const kekka = keisanTanniryo(mk({
      bins: SAMPLE_BINS.filter((b) => b.binNo !== 13),
      batches: [batch(1, '1', makeMeisai([13], ['5'], ['5'], [null]))],
    }));
    expect(kekka.keikoku).toEqual([{ kind: 'masuta-nashi', binNo: 13 }]);
    expect(kekka.keikoku.map(formatKeikoku)).toEqual(['ビン 13 は計量ビンマスタにないため、帳票に出していません。']);
  });

  it('R-T04: 動荷重に値がない未使用ビン (配合にだけある) は警告しない', () => {
    const bins = SAMPLE_BINS.map((b) => (b.kigo === 'S2' ? { ...b, shiyo: false } : b));
    const withoutS2 = [BATCH_1, BATCH_2].map((b) => ({ ...b, meisai: b.meisai.filter((m) => m.binNo !== binNo(5)) }));
    const kekka = keisanTanniryo({ ...SAMPLE_INPUT, bins, batches: withoutS2 });
    expect(kekka.keikoku).toEqual([]);
    expect(kekka.retsu[4].map((b) => b?.kigo ?? null)).toEqual(['S1', 'S3', null]);
  });

  it('R-T04: 警告は あふれ、未使用、マスタなしの順で、ビンごとに 1 つ (小さい順)', () => {
    const bins = [...withS4.filter((b) => b.binNo !== 12), ...withS4.filter((b) => b.binNo === 12).map((b) => ({ ...b, shiyo: false }))];
    const kekka = keisanTanniryo(mk({
      bins: bins.filter((b) => b.binNo !== 10),
      haigoTanni: entries([[4, '1'], [5, '1'], [6, '1'], [13, '1']]),
      batches: [
        batch(1, '1', makeMeisai([12, 13, 10], ['1', '1', '1'], ['1', '1', '1'], [null, null, null])),
        batch(2, '1', makeMeisai([12, 10], ['1', '1'], ['1', '1'], [null, null])),
      ],
    }));
    expect(kekka.keikoku.map((k) => [k.kind, k.binNo])).toEqual([['afure', 13], ['mishiyo', 12], ['masuta-nashi', 10]]);
  });
});

describe('順算', () => {
  it('R-T19: 出荷指示配合値のないビンは配合計画値を使う (行のあるビンは指示値)', () => {
    const { shiji, haigoTanni } = { shiji: SHIJI_001_01, haigoTanni: A04163_TANNI };
    const kekka = keisanTanniryo({ ...SAMPLE_INPUT, shiji, haigoTanni });
    const get = (k: string) => text(kekka.junsan.shiji.get(byKigo(k)));
    expect([get('C1'), get('W1'), get('S1'), get('S2')]).toEqual(['302', '173', '335', '295']);
    expect([text(kekka.junsan.keikaku.get(byKigo('W1'))), text(kekka.junsan.keikaku.get(byKigo('S1')))]).toEqual(['172', '337']);
  });

  it('R-T19: 配合にないビン (動荷重にだけある) は順算が空欄になる', () => {
    const kekka = keisanTanniryo({ ...SAMPLE_INPUT, haigoTanni: new Map([...A04163_TANNI].filter(([n]) => n !== binNo(6))) });
    const s3 = byKigo('S3');
    expect([kekka.junsan.shiji.has(s3), kekka.junsan.batches[0]?.settei.has(s3)]).toEqual([false, false]);
    // 逆算と判定は動荷重から出るので、列はある
    expect(kekka.gyakusan.haigoChi.has(s3)).toBe(true);
  });

  it('R-T21: 表面水率が空欄の骨材は 0% とする (i = f、h = 0)。水の補正からも外れる', () => {
    const noRitsu: BatchForCalc = {
      ...BATCH_1,
      meisai: BATCH_1.meisai.map((m) => (m.binNo === binNo(4) && m.kind === 'kotsuzai' ? { ...m, hyomensui: null } : m)),
    };
    const kekka = keisanTanniryo({ ...SAMPLE_INPUT, batches: [noRitsu, BATCH_2] });
    const b = kekka.junsan.batches[0];
    expect([text(b?.hosei.get(byKigo('S1'))), text(b?.hoseiChi.get(byKigo('S1')))]).toEqual(['340', '0']);
    // 水の i = 175.6 − (39.064 − 8.84)
    expect(text(b?.hosei.get(byKigo('W1')))).toBe('145.376');
  });

  it('R-T38: 表面水率は 1 桁で表示するが、計算には入力の値をそのまま使う (2.55 → i = 340 × 1.0255)', () => {
    const exact: BatchForCalc = {
      ...BATCH_1,
      meisai: BATCH_1.meisai.map((m) => (m.binNo === binNo(4) && m.kind === 'kotsuzai' ? { ...m, hyomensui: d('2.55') } : m)),
    };
    const b = keisanTanniryo({ ...SAMPLE_INPUT, batches: [exact] }).junsan.batches[0];
    expect(text(b?.hosei.get(byKigo('S1')))).toBe('348.67');
  });

  it('R-T22: 水の列がなければ、骨材の表面水の合計はどこにも引かれない', () => {
    const kekka = keisanTanniryo({
      ...SAMPLE_INPUT,
      haigoTanni: new Map([...A04163_TANNI].filter(([n]) => n !== binNo(7))),
      batches: [{ ...BATCH_1, meisai: BATCH_1.meisai.filter((m) => m.binNo !== binNo(7)) }],
    });
    expect(kekka.junsan.batches[0]?.hosei.size).toBe(5);
  });

  it('R-T23: セメント・混和材・混和剤は h と i が空欄。j は f から出す', () => {
    const kekka = keisanTanniryo(SAMPLE_INPUT);
    const b = kekka.junsan.batches[0];
    for (const k of ['C1', 'AE1', 'AE2']) {
      expect([b?.hoseiChi.has(byKigo(k)), b?.hosei.has(byKigo(k))]).toEqual([false, false]);
    }
    // AE1: 3.02 × 1.015 = 3.06530 → f 3.07、j = 3.07 × 2.00
    expect([text(kekka.junsan.marume.get(byKigo('AE1'))), text(b?.yoryoHenko.get(byKigo('AE1')))]).toEqual(['3.07', '6.14']);
  });

  it('R-T24: 設定値 k は j を列の桁に丸めた値 (バッチ 2 の水 j 247.2715、k 247.3)', () => {
    const kekka = keisanTanniryo(SAMPLE_INPUT);
    const b = kekka.junsan.batches[1];
    expect([text(b?.yoryoHenko.get(byKigo('W1'))), text(b?.settei.get(byKigo('W1')))]).toEqual(['247.2715', '247.3']);
  });

  it('R-T25: 設定値単位量 m は丸めずに持つ (614 ÷ 2.00 ÷ 1.015)', () => {
    const m = must(keisanTanniryo(SAMPLE_INPUT).junsan.batches[0]?.setteiTanni.get(byKigo('C1')) ?? null, 'm');
    expect(toFixed(m, 10)).toBe('302.4630541872');
    expect(toFixed(m, 1)).toBe('302.5');
  });
});

describe('逆算', () => {
  it('R-T28: 表面水率が空欄の骨材は 0% とする (s = q、r = 0)。水へ戻す量にも入らない', () => {
    const noRitsu: BatchForCalc = {
      ...BATCH_1,
      meisai: BATCH_1.meisai.map((m) => (m.binNo === binNo(4) && m.kind === 'kotsuzai' ? { ...m, hyomensui: null } : m)),
    };
    const g = keisanTanniryo({ ...SAMPLE_INPUT, batches: [noRitsu] }).gyakusan.batches[0];
    expect([text(g?.hosei.get(byKigo('S1'))), text(g?.hoseiChi.get(byKigo('S1')))]).toEqual(['346.5', '0']);
    // 水へ戻す量は 38.8091 から S1 の分 (346.5 − 337.7193 = 8.7807) を除く
    expect(toFixed(must(g?.hoseiChi.get(byKigo('W1')) ?? null, 'r'), 4)).toBe('30.0284');
  });

  it('R-T29: 水の s は q + 骨材から除いた表面水の合計 (r はプラス)', () => {
    const g = keisanTanniryo(SAMPLE_INPUT).gyakusan.batches[0];
    const q = must(g?.yoryoHenko.get(byKigo('W1')) ?? null, 'q');
    const r = must(g?.hoseiChi.get(byKigo('W1')) ?? null, 'r');
    expect(toFixed(q, 2)).toBe('134.85');
    // 5 列の骨材から除いた表面水の合計 (バッチ 1)
    expect(toFixed(r, 4)).toBe('38.8091');
    expect(toFixed(must(g?.hosei.get(byKigo('W1')) ?? null, 's'), 4)).toBe('173.6591');
  });

  it('R-T30: s がない列 (セメントなど) は q を丸める', () => {
    const g = keisanTanniryo(SAMPLE_INPUT).gyakusan.batches[0];
    // C1: q = 614 ÷ 2.00 = 307 → t 307、u = 307 ÷ 1.015 = 302.46…、v 302
    expect([text(g?.marume.get(byKigo('C1'))), toFixed(must(g?.yoseki.get(byKigo('C1')) ?? null, 'u'), 4), text(g?.marume2.get(byKigo('C1')))])
      .toEqual(['307', '302.4631', '302']);
  });

  it('R-T31: w は v と練量の両方があるバッチだけで重み付けして出す', () => {
    // S1 はバッチ 2 に値がない。バッチ 2 を 0 として混ぜると 333 にならない
    const kekka = keisanTanniryo({
      ...SAMPLE_INPUT,
      batches: [BATCH_1, { ...BATCH_2, meisai: BATCH_2.meisai.filter((m) => m.binNo !== binNo(4)) }],
    });
    expect(text(kekka.gyakusan.haigoChi.get(byKigo('S1')))).toBe('333');
    expect(text(kekka.gyakusan.haigoChi.get(byKigo('S2')))).toBe('295');
  });
});

describe('表示の書式 (判定の文字)', () => {
  it('R-T18 の文字: 差・基準・合否', () => {
    expect([formatSa(d('-1'), 0), formatKijun(d('3')), formatGohi(true)]).toEqual(['-1%', '±3%', '合格']);
  });
});
