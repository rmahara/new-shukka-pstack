import { describe, expect, it } from 'vitest';
import { kbnJogenMessage, parseBin } from '../../../src/domain/rules/bin.ts';

const base = { bin_no: '4', zairyo_kbn: '4', zairyo_mei: '陸砂', keiryo_keta: '0', shiyo: 'on', bin_kigo: 's1' };
const fields = (v: Record<string, string>): string[] | null => {
  const r = parseBin(v);
  return r.ok ? null : r.errors.map((e) => e.field);
};

describe('計量ビンマスタの入力規則 (02 §3.2)', () => {
  it('受ける。ビン記号は大文字にそろえる', () => {
    expect(parseBin(base)).toEqual({ ok: true, value: { binNo: 4, zairyoKbn: 4, zairyoMei: '陸砂', keiryoKeta: 0, shiyo: true, binKigo: 'S1' } });
  });
  it('B-1 ビン番号が 1〜13 の外、整数でないときは誤り', () => {
    for (const n of ['0', '14', '-1', '1.5', '', 'a', '１']) expect(fields({ ...base, bin_no: n }), n).toEqual(['bin_no']);
    for (const n of ['1', '13']) expect(fields({ ...base, bin_no: n }), n).toBeNull();
  });
  it('B-3 ビン記号が空欄・6 文字以上・半角英数字以外は誤り', () => {
    for (const k of ['', 'ABCDEF', 'S-1', 'Ｓ1', 'S 1']) expect(fields({ ...base, bin_kigo: k }), k).toEqual(['bin_kigo']);
    expect(fields({ ...base, bin_kigo: 'AE3' })).toBeNull();
  });
  it('B-5 計量値の小数桁が 0〜4 の外は誤り', () => {
    for (const k of ['5', '-1', '0.5', '']) expect(fields({ ...base, keiryo_keta: k }), k).toEqual(['keiryo_keta']);
    expect(fields({ ...base, keiryo_keta: '4' })).toBeNull();
  });
  it('材料区分は 1〜6 だけ。材料名は必須で 20 文字以内', () => {
    expect(fields({ ...base, zairyo_kbn: '7' })).toEqual(['zairyo_kbn']);
    expect(fields({ ...base, zairyo_mei: '' })).toEqual(['zairyo_mei']);
    expect(fields({ ...base, zairyo_mei: 'あ'.repeat(21) })).toEqual(['zairyo_mei']);
  });
  it('B-9 使用のチェックが送られなければ未使用', () => {
    const r = parseBin({ ...base, shiyo: '' });
    expect(r.ok && r.value.shiyo).toBe(false);
  });
  it('B-6 の文言は材料区分の名前と上限を入れる', () => {
    expect(kbnJogenMessage(4)).toContain('細骨材のビンは 3 つまで');
  });
});
