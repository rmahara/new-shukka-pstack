import { describe, expect, it } from 'vitest';
import { toText } from '../../../src/domain/decimal.ts';
import { parseJisseki } from '../../../src/domain/rules/jisseki.ts';

const base = { sha_ban: '1234', seizo_ryo: '4.5', hatsu_jikoku: '08:30' };

describe('出荷実績の入力規則 (01 R-J06)', () => {
  it('受ける。車番は前後の空白を除くだけで、文字の種類は問わない', () => {
    const r = parseJisseki({ ...base, sha_ban: ' 品川 あ12-34 ' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.shaBan).toBe('品川 あ12-34');
    expect(toText(r.value.seizoRyo)).toBe('4.5');
    expect(r.value.hatsuJikoku).toBe('08:30');
  });

  it('車番は必須で 10 文字まで', () => {
    expect(parseJisseki({ ...base, sha_ban: ' ' }).ok).toBe(false);
    expect(parseJisseki({ ...base, sha_ban: 'あ'.repeat(10) }).ok).toBe(true);
    expect(parseJisseki({ ...base, sha_ban: 'あ'.repeat(11) }).ok).toBe(false);
  });

  it('製造量は整数 2 桁・小数 2 桁、0 より大', () => {
    for (const q of ['', '0', '0.0', '100', '1.234', '-1', '４']) {
      const r = parseJisseki({ ...base, seizo_ryo: q });
      expect(!r.ok && r.errors.map((e) => e.field), q).toEqual(['seizo_ryo']);
    }
    for (const q of ['99.99', '0.01', '04']) expect(parseJisseki({ ...base, seizo_ryo: q }).ok, q).toBe(true);
  });

  it('発時刻は HH:mm。誤りはまとめて返す', () => {
    const r = parseJisseki({ sha_ban: '', seizo_ryo: '0', hatsu_jikoku: '8:30' });
    expect(!r.ok && r.errors.map((e) => e.field)).toEqual(['sha_ban', 'seizo_ryo', 'hatsu_jikoku']);
  });
});
