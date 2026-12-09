import { describe, expect, it } from 'vitest';
import { toText } from '../../../src/domain/decimal.ts';
import { parseYoteiShinki, parseYoteiKoshin } from '../../../src/domain/rules/yotei.ts';

const base = { shukka_bi: '2026-12-01', keiyaku_cd: 'k001', haigo_no: 'a04163', yotei_suryo: '10.5', kaishi_jikoku: '08:30', biko: '' };

describe('出荷予定の入力規則 (01 R-Y09)', () => {
  it('受ける。コードは大文字にそろえる。数量は Dec になる', () => {
    const r = parseYoteiShinki(base);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toMatchObject({ shukkaBi: '2026-12-01', keiyakuCd: 'K001', haigoNo: 'A04163', kaishiJikoku: '08:30', biko: '' });
    expect(toText(r.value.yoteiSuryo)).toBe('10.5');
  });

  it('出荷日は yyyy-MM-dd、年 2000〜2099、実在する日付だけ (R-C03)', () => {
    for (const bi of ['', '2026-02-30', '1999-12-31', '2100-01-01', '2026/12/01', '２０２６-12-01']) {
      const r = parseYoteiShinki({ ...base, shukka_bi: bi });
      expect(!r.ok && r.errors.map((e) => e.field), bi).toEqual(['shukka_bi']);
    }
  });

  it('予定数量は整数 3 桁・小数 2 桁、0 より大 (R-Y09)', () => {
    for (const q of ['', '0', '0.00', '1000', '1.234', '-1', '1e2', '１０']) {
      const r = parseYoteiShinki({ ...base, yotei_suryo: q });
      expect(!r.ok && r.errors.map((e) => e.field), q).toEqual(['yotei_suryo']);
    }
    for (const q of ['999.99', '0.01', '007']) expect(parseYoteiShinki({ ...base, yotei_suryo: q }).ok, q).toBe(true);
  });

  it('開始時刻は HH:mm の 00:00〜23:59。時は 2 桁 (R-C03)', () => {
    for (const t of ['', '8:30', '24:00', '08:60', '0830']) {
      const r = parseYoteiShinki({ ...base, kaishi_jikoku: t });
      expect(!r.ok && r.errors.map((e) => e.field), t).toEqual(['kaishi_jikoku']);
    }
  });

  it('備考は任意で 200 文字まで。契約・配合コードは必須 (形も見る)', () => {
    expect(parseYoteiShinki({ ...base, biko: 'あ'.repeat(200) }).ok).toBe(true);
    expect(parseYoteiShinki({ ...base, biko: 'あ'.repeat(201) }).ok).toBe(false);
    const r = parseYoteiShinki({ ...base, keiyaku_cd: '', haigo_no: 'A 1' });
    expect(!r.ok && r.errors.map((e) => e.field)).toEqual(['keiyaku_cd', 'haigo_no']);
  });

  it('形の誤りはまとめて返す (設計書 6.3)', () => {
    const r = parseYoteiShinki({ ...base, shukka_bi: 'x', yotei_suryo: '0', kaishi_jikoku: '' });
    expect(!r.ok && r.errors.map((e) => e.field)).toEqual(['shukka_bi', 'yotei_suryo', 'kaishi_jikoku']);
  });

  it('R-Y06 更新で受けるのは予定数量・開始時刻・備考だけ。送られた出荷日・契約・配合は読まない', () => {
    const r = parseYoteiKoshin({ ...base, shukka_bi: 'ぜんぜん違う', keiyaku_cd: '???', yotei_suryo: '3' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(Object.keys(r.value).sort()).toEqual(['biko', 'kaishiJikoku', 'yoteiSuryo']);
  });
});
