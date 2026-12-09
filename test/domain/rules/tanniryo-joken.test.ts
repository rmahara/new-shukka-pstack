import { describe, expect, it } from 'vitest';
import { cmp, dec } from '../../../src/domain/decimal.ts';
import { matchesNoRange, parseTanniryoJoken } from '../../../src/domain/rules/tanniryo-joken.ts';
import { parseDenpyoKey, type DenpyoKey } from '../../../src/domain/shukka-key.ts';
import { parseShukkaBi } from '../../../src/domain/primitives.ts';
import { must } from '../../golden/denpyo-20261201-001-01-01.ts';

// 出力条件画面の入力 (03 §1.2)。値はこの出力にだけ使い、保存しない
const base = {
  bi_from: '2026-12-01', bi_to: '2026-12-01', no_from: '', no_to: '', kijun_inji: 'on',
  hantei_kijun_1: '1', hantei_kijun_2: '2', hantei_kijun_3: '1', hantei_kijun_4: '3', hantei_kijun_5: '3', hantei_kijun_6: '3', sa_keta: '0',
};
const errors = (v: Record<string, string>): { field: string; message: string }[] | null => {
  const r = parseTanniryoJoken(v);
  return r.ok ? null : r.errors.map((e) => ({ field: e.field, message: e.message }));
};
const key = (bi: string, text: string): DenpyoKey => {
  const day = must(parseShukkaBi(bi), bi);
  return must(parseDenpyoKey(day, text), text);
};

describe('単位量計量印字記録 出力条件の入力規則 (03 §1.2)', () => {
  it('受ける。出荷No が空欄なら条件にしない', () => {
    const r = parseTanniryoJoken(base);
    expect(r.ok && [r.value.shukkaBiFrom, r.value.shukkaBiTo, r.value.shukkaNoFrom, r.value.shukkaNoTo, r.value.kijunInji, r.value.saKeta]).toEqual(['2026-12-01', '2026-12-01', null, null, true, 0]);
    expect(r.ok && cmp(r.value.hanteiKijun[2], dec('2'))).toBe(0);
  });

  it('出荷日の開始が終了より後ならエラー。同じ日はよい', () => {
    expect(errors({ ...base, bi_from: '2026-12-02' })).toEqual([{ field: 'bi_from', message: '出荷日の開始が終了より後になっています。' }]);
    expect(errors({ ...base, bi_from: '2026-12-01', bi_to: '2026-12-01' })).toBeNull();
  });

  it('出荷日は実在する日付 (2000〜2099 年) だけ。形の誤りはまとめて返す', () => {
    expect(errors({ ...base, bi_from: '2026-02-30', bi_to: '' })?.map((e) => e.field)).toEqual(['bi_from', 'bi_to']);
  });

  it.each(['001', '001-01', '001-01-02', '001-01-100'])('出荷No %s は受ける', (no) => {
    expect(errors({ ...base, no_from: no })).toBeNull();
  });

  it.each(['1', '0001', '001-1', '001-01-02-03', '001_01', '０１１', 'abc', '001-01-1000'])('出荷No %s は形の誤り', (no) => {
    expect(errors({ ...base, no_from: no, no_to: '' })?.map((e) => e.field)).toEqual(['no_from']);
    expect(errors({ ...base, no_from: '', no_to: no })?.map((e) => e.field)).toEqual(['no_to']);
  });

  it('出荷No の開始が終了より後ならエラー。短い方の長さまでを数字で比べる (設計書 8 章 No.14)', () => {
    expect(errors({ ...base, no_from: '003', no_to: '002' })).toEqual([{ field: 'no_from', message: '出荷No の開始が終了より後になっています。' }]);
    expect(errors({ ...base, no_from: '002-01', no_to: '002' })).toBeNull();
    expect(errors({ ...base, no_from: '001-01-100', no_to: '001-01-99' })?.[0]?.field).toBe('no_from');
  });

  it('合否判定基準は 6 材料すべてが必要。空欄・マイナス・指数は誤り。差の小数桁は 0〜2', () => {
    expect(errors({ ...base, hantei_kijun_1: '', hantei_kijun_3: '-1', hantei_kijun_5: '1e1', sa_keta: '3' })?.map((e) => e.field)).toEqual([
      'hantei_kijun_1', 'hantei_kijun_3', 'hantei_kijun_5', 'sa_keta',
    ]);
  });

  it('基準を印字するチェックは、オンのときだけ真 (送られなければ偽)', () => {
    const off = Object.fromEntries(Object.entries(base).filter(([k]) => k !== 'kijun_inji'));
    const r = parseTanniryoJoken(off);
    expect(r.ok && r.value.kijunInji).toBe(false);
  });
});

describe('出荷No の範囲に伝票が入るか (03 §1.3、設計書 8 章 No.14)', () => {
  const join = (from: string, to: string) => {
    const r = parseTanniryoJoken({ ...base, no_from: from, no_to: to });
    if (!r.ok) throw new Error('条件が不正');
    return r.value;
  };

  it('「002」なら 002-xx-xx が当たる。「002-01」なら 002-01-xx が当たる', () => {
    const only002 = join('002', '002');
    expect(matchesNoRange(key('2026-12-01', '002-03-04'), only002)).toBe(true);
    expect(matchesNoRange(key('2026-12-01', '001-03-04'), only002)).toBe(false);
    expect(matchesNoRange(key('2026-12-01', '003-01-01'), only002)).toBe(false);
    const only00201 = join('002-01', '002-01');
    expect(matchesNoRange(key('2026-12-01', '002-01-09'), only00201)).toBe(true);
    expect(matchesNoRange(key('2026-12-01', '002-02-01'), only00201)).toBe(false);
  });

  it('空欄は条件にしない。片方だけでもよい', () => {
    expect(matchesNoRange(key('2026-12-01', '999-99-99'), join('', ''))).toBe(true);
    expect(matchesNoRange(key('2026-12-01', '001-01-01'), join('002', ''))).toBe(false);
    expect(matchesNoRange(key('2026-12-01', '003-01-01'), join('002', ''))).toBe(true);
    expect(matchesNoRange(key('2026-12-01', '003-01-01'), join('', '002'))).toBe(false);
  });

  it('累計台数が 100 以上でも数字の順で比べる (文字の順なら 001-01-100 が 001-01-99 より前になる)', () => {
    const from99 = join('001-01-99', '');
    expect(matchesNoRange(key('2026-12-01', '001-01-100'), from99)).toBe(true);
    expect(matchesNoRange(key('2026-12-01', '001-01-98'), from99)).toBe(false);
  });
});
