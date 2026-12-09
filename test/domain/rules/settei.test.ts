import { describe, expect, it } from 'vitest';
import { cmp, dec } from '../../../src/domain/decimal.ts';
import { parseSettei } from '../../../src/domain/rules/settei.ts';

const base = {
  kaisha_mei: '架空生コン', kojo_mei: '架空工場', hantei_kijun_1: '1', hantei_kijun_2: '2', hantei_kijun_3: '1', hantei_kijun_4: '3', hantei_kijun_5: '3', hantei_kijun_6: '2.5',
  sa_keta: '0',
};
const fields = (v: Record<string, string>): string[] | null => {
  const r = parseSettei(v);
  return r.ok ? null : r.errors.map((e) => e.field);
};

describe('設定の入力規則 (設計書 3.5)', () => {
  it('受ける。6 材料すべての基準を区分の番号で持つ', () => {
    const r = parseSettei(base);
    expect(r.ok && [1, 2, 3, 4, 5, 6].map((k) => cmp(r.value.hanteiKijun[k as 1], dec(['1', '2', '1', '3', '3', '2.5'][k - 1] ?? '0')))).toEqual([0, 0, 0, 0, 0, 0]);
    expect(r.ok && [r.value.kaishaMei, r.value.saKeta]).toEqual(['架空生コン', 0]);
  });
  it('基準は 0 以上 100 以下の数値。空欄・マイナス・指数・全角は誤り。誤りはまとめて返す', () => {
    expect(fields({ ...base, hantei_kijun_1: '', hantei_kijun_3: '-1', hantei_kijun_5: '1e1', hantei_kijun_6: '１' })).toEqual([
      'hantei_kijun_1', 'hantei_kijun_3', 'hantei_kijun_5', 'hantei_kijun_6',
    ]);
    expect(fields({ ...base, hantei_kijun_2: '100.1' })).toEqual(['hantei_kijun_2']);
    expect(fields({ ...base, hantei_kijun_2: '0' })).toBeNull();
  });
  it('差の小数桁は 0〜2', () => {
    for (const x of ['3', '-1', '', '0.5']) expect(fields({ ...base, sa_keta: x }), x).toEqual(['sa_keta']);
    expect(fields({ ...base, sa_keta: '2' })).toBeNull();
  });
  it('会社名・工場名は空欄でもよいが 50 文字まで', () => {
    expect(fields({ ...base, kaisha_mei: '', kojo_mei: '' })).toBeNull();
    expect(fields({ ...base, kojo_mei: 'あ'.repeat(51) })).toEqual(['kojo_mei']);
  });
});
