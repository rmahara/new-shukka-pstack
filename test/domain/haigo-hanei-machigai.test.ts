import { describe, expect, it } from 'vitest';
import { dec, type Dec } from '../../src/domain/decimal.ts';
import { hanei, haneiHenko, haneiMachigai, type TanniGyo } from '../../src/domain/haigo-hanei.ts';

const d = (s: string | null): Dec | null => (s === null ? null : dec(s));
const gyo = (binNo: 4 | 5 | 6, hiritsu: string | null, haigoRyo: string | null, tanniRyo: string | null): TanniGyo => ({
  binNo, kbn: 4, keta: 0, hiritsu: d(hiritsu), haigoRyo: d(haigoRyo), tanniRyo: d(tanniRyo),
});

// 02 §3.3 の A04163。細骨材の合計 843、比率 40・35・25 で 337、295、211
const nyuryoku = [gyo(4, '40', '843', null), gyo(5, '35', null, null), gyo(6, '25', null, null)];
const hanneigo = [gyo(4, '40', '843', '337'), gyo(5, '35', null, '295'), gyo(6, '25', null, '211')];

describe('登録のときの反映の確認 (02 H-9〜H-11)', () => {
  it('H-9 反映していない (配合表単位量が反映の結果と違う) と止める', () => {
    expect(haneiMachigai(nyuryoku, null)).toEqual({ kind: 'mishanei' });
    expect(haneiMachigai([gyo(4, '40', '843', '337'), gyo(5, '35', null, '300'), gyo(6, '25', null, '211')], null)).toEqual({ kind: 'mishanei' });
  });
  it('反映した結果と同じなら通す', () => {
    expect(haneiMachigai(hanneigo, null)).toBeNull();
  });
  it('H-7 比率の合計が 100 でないときは、反映のエラーを返す', () => {
    const r = haneiMachigai([gyo(4, '40', '843', '337'), gyo(5, '35', null, '295'), gyo(6, '20', null, '211')], null);
    expect(r?.kind).toBe('hanei-error');
  });
  it('H-10 登録済みの値から何も変えていなければ、反映の結果と違っても通す (前の版から移した配合)', () => {
    const migrated = [gyo(4, '40', '843', '340'), gyo(5, '35', null, '290'), gyo(6, '25', null, '213')];
    expect(haneiMachigai(migrated, migrated)).toBeNull();
    expect(haneiMachigai(migrated, null)).toEqual({ kind: 'mishanei' });
  });
  it('H-10 1 か所でも変えたら通さない', () => {
    const migrated = [gyo(4, '40', '843', '340'), gyo(5, '35', null, '290'), gyo(6, '25', null, '213')];
    const changed = [gyo(4, '40', '843', '340'), gyo(5, '35', null, '290'), gyo(6, '25', null, '214')];
    expect(haneiMachigai(changed, migrated)).toEqual({ kind: 'mishanei' });
  });
  it('H-11 単位量も配合表単位量も全部空欄なら通す (単位量なしの配合)', () => {
    expect(haneiMachigai([gyo(4, null, null, null), gyo(5, null, null, null)], null)).toBeNull();
  });
  it('単位量がなく配合表単位量だけある行は通さない', () => {
    expect(haneiMachigai([gyo(4, null, null, '337')], null)).toEqual({ kind: 'mishanei' });
  });
});

describe('反映で値が変わる行 (02 H-8)', () => {
  const kekka = (rows: readonly TanniGyo[]) => {
    const r = hanei(rows);
    if (!r.ok) throw new Error('反映できない');
    return r.kekka;
  };
  it('表示中の配合表単位量があり、反映の結果とも入力した単位量とも違う行だけを返す', () => {
    const shown = [gyo(4, '40', '843', '340'), gyo(5, '35', null, '295'), gyo(6, '25', null, '213')];
    const henko = haneiHenko(shown, kekka(shown));
    expect(henko.map((h) => [h.binNo, h.mae, h.ato].map(String))).toHaveLength(2);
    expect(henko.map((h) => h.binNo)).toEqual([4, 6]);
  });
  it('表示中の値が空欄の行 (新規の配合) は対象にしない', () => {
    expect(haneiHenko(nyuryoku, kekka(nyuryoku))).toEqual([]);
  });
});
