// 設計書 5.3 の表 A・表 B・表 C。入力は旧サンプル伝票 2026-12-01 001-01-01。
// 表 A と表 B は旧の値なので、通らなければ実装を直す。表 C はこの設計書の再計算値 (旧の紙とは未照合)。
import { describe, expect, it } from 'vitest';
import { toFixed, toText, type Dec } from '../../src/domain/decimal.ts';
import { formatGohi, formatKijun, formatSa, formatSuchi } from '../../src/domain/tanniryo/format.ts';
import { keisanTanniryo } from '../../src/domain/tanniryo/keisan.ts';
import { hyojiRetsu, keiKeta } from '../../src/domain/tanniryo/retsu.ts';
import type { Cells } from '../../src/domain/tanniryo/cells.ts';
import type { HanteiRetsu } from '../../src/domain/tanniryo/hantei.ts';
import { SAMPLE_INPUT } from './denpyo-20261201-001-01-01.ts';

const kekka = keisanTanniryo(SAMPLE_INPUT);
const columns = hyojiRetsu(kekka.retsu);
const bin = (kigo: string) => {
  const found = columns.find((b) => b.kigo === kigo);
  if (found === undefined) throw new Error(`列がありません: ${kigo}`);
  return found;
};
const KIGOS = ['C1', 'W1', 'S1', 'S2', 'S3', 'G1', 'G2', 'AE1', 'AE2'] as const;

/** 列のビン記号で値を引き、その列の桁 (+ extra) で固定小数の文字にする */
const at = (cells: Cells, kigo: string, extra = 0): string => {
  const b = bin(kigo);
  const v = cells.get(b.binNo);
  if (v === undefined) throw new Error(`空欄です: ${kigo}`);
  return toFixed(v, b.keta + extra);
};
const atText = (cells: Cells, kigo: string): string => {
  const v = cells.get(bin(kigo).binNo);
  if (v === undefined) throw new Error(`空欄です: ${kigo}`);
  return toText(v);
};
const hantei = (target: string): HanteiRetsu => {
  const isKei = target.endsWith('計');
  const found = kekka.hantei.find((h) =>
    h.taisho.kind === 'kei' ? isKei && `${h.taisho.kbn === 4 ? 'S' : 'G'}計` === target : !isKei && bin(target).binNo === h.taisho.binNo);
  if (found === undefined) throw new Error(`判定の列がありません: ${target}`);
  return found;
};
const keta = (target: string): number => (target.endsWith('計') ? keiKeta(kekka.retsu, target === 'S計' ? 4 : 5) : bin(target).keta);
const dText = (v: Dec | null, k: number): string => formatSuchi(v, k);
const [batch1, batch2] = kekka.junsan.batches;
const [gyaku1] = kekka.gyakusan.batches;
if (batch1 === undefined || batch2 === undefined || gyaku1 === undefined) throw new Error('バッチは 2 つのはず');

describe('表 A (03 のルールにある値。旧 DB の値で手計算を確かめたもの)', () => {
  it('R-T01: 細骨材①②③ = S1、S2、S3。粗骨材①② = G1、G2', () => {
    expect(kekka.retsu[4].map((b) => b?.kigo)).toEqual(['S1', 'S2', 'S3']);
    expect(kekka.retsu[5].map((b) => b?.kigo ?? null)).toEqual(['G1', 'G2', null]);
  });

  it('R-T12: セメントの〔A〕 = round(1151 ÷ 3.80625, 1) = 302.4', () => {
    expect(dText(hantei('C1').a, keta('C1') + 1)).toBe('302.4');
  });

  it('R-T13: 細骨材①②③の〔A〕は 343.1、304.0、221.2。細骨材計の〔A〕は 868.3', () => {
    expect(['S1', 'S2', 'S3'].map((k) => dText(hantei(k).a, keta(k) + 1))).toEqual(['343.1', '304.0', '221.2']);
    expect(dText(hantei('S計').a, keta('S計') + 1)).toBe('868.3');
  });

  it('R-T15: 水の〔A〕136.72、〔B〕135.44、差 -1', () => {
    const w = hantei('W1');
    expect([dText(w.a, 2), dText(w.b, 2), w.sa === null ? null : toText(w.sa)]).toEqual(['136.72', '135.44', '-1']);
  });

  it('R-T16: 水の差 -1、基準 1 で合格', () => {
    expect(hantei('W1').gokaku).toBe(true);
  });

  it('R-T18: 細骨材計の〔B〕862.7、差 -1、「-1%」「±3%」「合格」', () => {
    const s = hantei('S計');
    expect(dText(s.b, 1)).toBe('862.7');
    expect([formatSa(s.sa, 0), formatKijun(s.kijun), formatGohi(s.gokaku)]).toEqual(['-1%', '±3%', '合格']);
  });

  it('R-T20: セメントの e = 306.53、f = 307', () => {
    expect([atText(kekka.junsan.yoseki, 'C1'), atText(kekka.junsan.marume, 'C1')]).toEqual(['306.53', '307']);
  });

  it('R-T21: S1 の f 340、表面水率 2.6 で i = 348.84、h = 8.84', () => {
    expect(atText(kekka.junsan.marume, 'S1')).toBe('340');
    expect(atText(batch1.hyomensuiRitsu, 'S1')).toBe('2.6');
    expect([atText(batch1.hosei, 'S1'), atText(batch1.hoseiChi, 'S1')]).toEqual(['348.84', '8.84']);
  });

  it('R-T22: 水の f 175.6、表面水の合計 39.064、i = 136.536、h = -39.064', () => {
    expect(atText(kekka.junsan.marume, 'W1')).toBe('175.6');
    expect([atText(batch1.hosei, 'W1'), atText(batch1.hoseiChi, 'W1')]).toEqual(['136.536', '-39.064']);
  });

  it('R-T24: S1 の j = 697.68、k = 698。水の j = 273.072、k = 273.1', () => {
    expect([atText(batch1.yoryoHenko, 'S1'), atText(batch1.settei, 'S1')]).toEqual(['697.68', '698']);
    expect([atText(batch1.yoryoHenko, 'W1'), atText(batch1.settei, 'W1')]).toEqual(['273.072', '273.1']);
  });

  it('R-T25: セメントの m = 614 ÷ 2.00 ÷ 1.015。表示は「302.5」', () => {
    expect(at(batch1.setteiTanni, 'C1', 1)).toBe('302.5');
    expect(toFixed(batch1.setteiTanni.get(bin('C1').binNo) as Dec, 6)).toBe('302.463054');
  });

  it('R-T28: S1 のバッチ 1 で q = 346.5、s = 337.7193…、r = -8.7807…', () => {
    expect(atText(gyaku1.yoryoHenko, 'S1')).toBe('346.5');
    expect(toFixed(gyaku1.hosei.get(bin('S1').binNo) as Dec, 4)).toBe('337.7193');
    expect(toFixed(gyaku1.hoseiChi.get(bin('S1').binNo) as Dec, 4)).toBe('-8.7807');
  });

  it('R-T30: S1 のバッチ 1 で t = 338、u = 333.0049…、v = 333', () => {
    expect(atText(gyaku1.marume, 'S1')).toBe('338');
    expect(toFixed(gyaku1.yoseki.get(bin('S1').binNo) as Dec, 4)).toBe('333.0049');
    expect(atText(gyaku1.marume2, 'S1')).toBe('333');
  });

  it('R-T31: S1 の w = round((333 × 2.00 + 334 × 1.75) ÷ 3.75, 0) = 333', () => {
    expect(atText(kekka.gyakusan.haigoChi, 'S1')).toBe('333');
  });
});

describe('表 B (順算の設定値 k と旧 DB の SETTEI_CHI の照合。全 18 セル)', () => {
  const batch1K: Record<string, string> = { C1: '614', W1: '273.1', S1: '698', S2: '618', S3: '450', G1: '1105', G2: '912', AE1: '6.14', AE2: '3.06' };
  const batch2K: Record<string, string> = { C1: '537', W1: '247.3', S1: '608', S2: '539', S3: '392', G1: '967', G2: '795', AE1: '5.37', AE2: '2.68' };

  it.each([
    ['バッチ 1', batch1K, 0],
    ['バッチ 2', batch2K, 1],
  ])('R-T24: %s の k が旧 DB の設定値と全 9 ビンで一致する', (_name, expected, index) => {
    const batch = kekka.junsan.batches[index];
    if (batch === undefined) throw new Error('バッチがありません');
    expect(Object.fromEntries(KIGOS.map((k) => [k, atText(batch.settei, k)]))).toEqual(expected);
  });
});

describe('表 C (この設計書の再計算値。旧の帳票の出力とは照合していない)', () => {
  it.each([
    ['C1', '302.4', '301.9', '0', true],
    ['W1', '136.72', '135.44', '-1', true],
    ['S計', '868.3', '862.7', '-1', true],
    ['G計', '992.9', '994.9', '0', true],
    ['AE1', '3.024', '3.011', '0', true],
    ['AE2', '1.508', '1.495', '-1', true],
  ])('R-T15: %s の〔A〕%s、〔B〕%s、差 %s', (target, a, b, sa, gokaku) => {
    const h = hantei(target);
    expect([dText(h.a, keta(target) + 1), dText(h.b, keta(target) + 1), h.sa === null ? null : toText(h.sa), h.gokaku]).toEqual([a, b, sa, gokaku]);
  });

  it('R-T31: 逆算した配合値 w は セメント 302、水 171.5、S1 333、S2 295、S3 207、G1 540、G2 447、AE1 3.01、AE2 1.50', () => {
    expect(Object.fromEntries(KIGOS.map((k) => [k, at(kekka.gyakusan.haigoChi, k)]))).toEqual({
      C1: '302', W1: '171.5', S1: '333', S2: '295', S3: '207', G1: '540', G2: '447', AE1: '3.01', AE2: '1.50',
    });
  });
});
