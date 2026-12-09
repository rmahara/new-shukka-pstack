import { describe, expect, it } from 'vitest';
import { dec } from '../../../src/domain/decimal.ts';
import { haneiMessage, hyojiSuchi, parseHaigo, parseTanni, TANNI_FIELD, type StoredTanniRow, type TanniBin } from '../../../src/domain/rules/haigo.ts';
import type { BinKigo, BinNo } from '../../../src/domain/primitives.ts';

const base = {
  haigo_no: 'a04163', yobikata: '普通 24-18-20 N', yobi_kyodo: '24', slump: '18', saidai_sunpo: '20', cement_shurui: '', yoseki_warimashi: '1.015',
  biko: '', saikotsuzai_ritsu: '45.0', yuko: 'on',
};
const fields = (v: Record<string, string>): string[] | null => {
  const r = parseHaigo(v);
  return r.ok ? null : r.errors.map((e) => e.field);
};

describe('配合情報の入力規則 (02 §3.3)', () => {
  it('受ける。配合番号は大文字、空欄の整数は null', () => {
    const r = parseHaigo({ ...base, yobi_kyodo: '', slump: '' });
    expect(r.ok && [r.value.haigoNo, r.value.yobiKyodo, r.value.slump, r.value.saidaiSunpo]).toEqual(['A04163', null, null, 20]);
  });
  it('H-3 容積割増は必須・0 より大きい・整数 1 桁小数 3 桁以内', () => {
    for (const x of ['', '0', '0.000', '10.0', '1.0155', '-1', '1,015', '1e0', '１.０']) expect(fields({ ...base, yoseki_warimashi: x }), x).toEqual(['yoseki_warimashi']);
    for (const x of ['1.015', '9.999', '0.001', '1']) expect(fields({ ...base, yoseki_warimashi: x }), x).toBeNull();
  });
  it('H-4 細骨材率は 0〜100・小数 1 桁。空欄はよい', () => {
    for (const x of ['100.1', '45.55', '1000', '-1']) expect(fields({ ...base, saikotsuzai_ritsu: x }), x).toEqual(['saikotsuzai_ritsu']);
    for (const x of ['', '0', '100', '100.0', '45.5']) expect(fields({ ...base, saikotsuzai_ritsu: x }), x).toBeNull();
  });
  it('呼び強度・スランプ・最大寸法は整数 3 桁まで', () => {
    expect(fields({ ...base, slump: '1000' })).toEqual(['slump']);
    expect(fields({ ...base, yobi_kyodo: '2.5' })).toEqual(['yobi_kyodo']);
  });
});

const bin = (binNo: BinNo, kbn: TanniBin['kbn'], keta: TanniBin['keta'], mei: string): TanniBin => ({ binNo, kbn, kigo: `B${binNo}` as BinKigo, keta, shiyo: true, zairyoMei: mei });
const bins = [bin(1, 4, 0, '陸砂'), bin(2, 3, 1, '水')];
const rowValues = (o: Record<string, string>): Record<string, string> => o;

describe('配合情報の単位量の一覧の入力規則', () => {
  it('受ける。空欄は null', () => {
    const r = parseTanni(rowValues({ [TANNI_FIELD.haigoRyo(1)]: '843', [TANNI_FIELD.hiritsu(1)]: '40.0', [TANNI_FIELD.haigoRyo(2)]: '', [TANNI_FIELD.tanniRyo(1)]: '337' }), bins, new Map());
    expect(r.ok && r.value.map((g) => [g.binNo, g.hiritsu === null, g.haigoRyo === null, g.tanniRyo === null])).toEqual([[1, false, false, false], [2, true, true, true]]);
  });
  it('H-5 比率は 0 より大きく 100 以下、小数 1 桁まで', () => {
    for (const x of ['0', '100.1', '40.55', '-1', 'a']) {
      const r = parseTanni(rowValues({ [TANNI_FIELD.hiritsu(1)]: x }), bins, new Map());
      expect(!r.ok && r.errors.map((e) => e.field), x).toEqual(['hiritsu_1']);
    }
    expect(parseTanni(rowValues({ [TANNI_FIELD.hiritsu(1)]: '100' }), bins, new Map()).ok).toBe(true);
  });
  it('H-6 単位量は整数 5 桁・小数はビンの桁まで。誤りは行ごとにまとめて返す', () => {
    const r = parseTanni(rowValues({ [TANNI_FIELD.haigoRyo(1)]: '843.5', [TANNI_FIELD.haigoRyo(2)]: '173.25' }), bins, new Map());
    expect(!r.ok && r.errors.map((e) => e.field)).toEqual(['haigo_ryo_1', 'haigo_ryo_2']);
    expect(parseTanni(rowValues({ [TANNI_FIELD.haigoRyo(1)]: '123456' }), bins, new Map()).ok).toBe(false);
    expect(parseTanni(rowValues({ [TANNI_FIELD.haigoRyo(1)]: '12345', [TANNI_FIELD.haigoRyo(2)]: '173.2' }), bins, new Map()).ok).toBe(true);
  });
  it('H-6 変えていない登録済みの値は、表示した桁まで許す。変えたら許さない', () => {
    const stored = new Map<BinNo, StoredTanniRow>([[2, { hiritsu: null, haigoRyo: dec('173.25'), tanniRyo: null }]]);
    expect(parseTanni(rowValues({ [TANNI_FIELD.haigoRyo(2)]: '173.25' }), bins, stored).ok).toBe(true);
    expect(parseTanni(rowValues({ [TANNI_FIELD.haigoRyo(2)]: '173.26' }), bins, stored).ok).toBe(false);
  });
});

describe('表示の桁と反映の文言', () => {
  it('表示はビンの桁と、値の小数桁 (末尾の 0 を除く) の大きい方。空欄は空', () => {
    expect(hyojiSuchi(dec('173'), 1)).toBe('173.0');
    expect(hyojiSuchi(dec('173.25'), 1)).toBe('173.25');
    expect(hyojiSuchi(dec('3.30'), 0)).toBe('3.3');
    expect(hyojiSuchi(null, 1)).toBe('');
  });
  it('H-7 の文言は材料区分の名前と合計を入れる', () => {
    expect(haneiMessage({ kind: 'hiritsu-gokei', kbn: 4, gokei: dec('99.5') })).toBe('細骨材の比率の合計が 100 になっていません（合計 99.5）。比率を直してください。');
  });
});
