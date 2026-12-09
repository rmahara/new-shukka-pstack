import { describe, expect, it } from 'vitest';
import { parseKeiyaku } from '../../../src/domain/rules/keiyaku.ts';

const base = { keiyaku_cd: 'k001', sekosha_mei: '架空建設', genba_mei: '市民ホール', genba_jusho: '', tel: '', biko: '', yuko: 'on' };

describe('契約マスタの入力規則 (02 §3.1)', () => {
  it('受ける。コードは大文字にそろえ、前後の空白を除く', () => {
    const r = parseKeiyaku({ ...base, keiyaku_cd: ' k001 ', tel: '000-111-2222' });
    expect(r).toEqual({ ok: true, value: { keiyakuCd: 'K001', sekoshaMei: '架空建設', genbaMei: '市民ホール', genbaJusho: '', tel: '000-111-2222', biko: '', yuko: true } });
  });
  it('チェックボックスが送られなければ無効', () => {
    const r = parseKeiyaku({ ...base, yuko: undefined });
    expect(r.ok && r.value.yuko).toBe(false);
  });
  it('K-3 コードに半角英数字とハイフン以外・11 文字・空欄は誤り', () => {
    for (const cd of ['K 01', 'Ｋ001', 'K001_', 'K0000000001', '']) {
      const r = parseKeiyaku({ ...base, keiyaku_cd: cd });
      expect(r.ok, cd).toBe(false);
      expect(!r.ok && r.errors.map((e) => e.field), cd).toEqual(['keiyaku_cd']);
    }
  });
  it('K-4 施工者名と現場名が空欄 (空白だけを含む) は誤り。誤りはまとめて返す', () => {
    const r = parseKeiyaku({ ...base, sekosha_mei: '  ', genba_mei: '' });
    expect(!r.ok && r.errors.map((e) => e.field)).toEqual(['sekosha_mei', 'genba_mei']);
  });
  it('K-5 電話は半角数字とハイフンだけ。空欄はよい', () => {
    expect(parseKeiyaku({ ...base, tel: '03-1234-5678' }).ok).toBe(true);
    for (const tel of ['03(1234)5678', '０３-１２３４', '03 1234']) expect(parseKeiyaku({ ...base, tel }).ok, tel).toBe(false);
  });
  it('桁数の上限を超えたら誤り (施工者名 50、現場住所 100、備考 200)', () => {
    expect(parseKeiyaku({ ...base, sekosha_mei: 'あ'.repeat(51) }).ok).toBe(false);
    expect(parseKeiyaku({ ...base, genba_jusho: 'あ'.repeat(101) }).ok).toBe(false);
    expect(parseKeiyaku({ ...base, biko: 'あ'.repeat(201) }).ok).toBe(false);
    expect(parseKeiyaku({ ...base, sekosha_mei: 'あ'.repeat(50), biko: 'あ'.repeat(200) }).ok).toBe(true);
  });
  it('改行などの制御文字は誤り', () => {
    expect(parseKeiyaku({ ...base, genba_mei: '市民\nホール' }).ok).toBe(false);
    expect(parseKeiyaku({ ...base, biko: 'a\u0000b' }).ok).toBe(false);
    expect(parseKeiyaku({ ...base, biko: 'a\ufffdb' }).ok).toBe(false);
  });
  it('項目が送られなかったときも例外にならず誤りにする', () => {
    expect(parseKeiyaku({}).ok).toBe(false);
  });
});
