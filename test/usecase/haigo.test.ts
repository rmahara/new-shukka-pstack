import { beforeEach, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { parseHaigoNo } from '../../src/domain/primitives.ts';
import { createHaigo, deleteHaigo, findHaigo, listHaigo, storedTanni, tanniKensu, updateHaigo } from '../../src/usecase/haigo.ts';
import { createKeiyaku } from '../../src/usecase/keiyaku.ts';
import { haigo, keiyaku, seedSandBins, seedShukka, tanni, testDb } from './helpers.ts';

let db: Database.Database;
beforeEach(() => {
  db = testDb();
  seedSandBins(db);
});
const A04163 = parseHaigoNo('A04163')!;
const rows = (): unknown[] => db.prepare('SELECT bin_no, haigo_ryo, tanni_ryo, kongo_hiritsu FROM m_haigo_tanni WHERE haigo_no = ? ORDER BY bin_no').all(A04163);

// 02 §3.3 の A04163。細骨材 843、比率 40・35・25 で 337、295、211
const hanneigo = {
  hiritsu_4: '40', hiritsu_5: '35', hiritsu_6: '25', haigo_ryo_4: '843', haigo_ryo_5: '', haigo_ryo_6: '', tanni_ryo_4: '337', tanni_ryo_5: '295', tanni_ryo_6: '211',
};
const nyuryokuMae = { ...hanneigo, tanni_ryo_4: '', tanni_ryo_5: '', tanni_ryo_6: '' };
const errorOf = (r: ReturnType<typeof createHaigo>): string =>
  r.ok ? '' : r.error.kind === 'nyuryoku' ? r.error.errors.map((e) => `${e.field}:${e.message}`).join(' / ') : r.error.kind;

describe('配合情報 (02 §3.3)', () => {
  it('H-13 反映した結果で登録すると、配合と単位量が保存される (単位量・比率・配合表単位量)', () => {
    const r = createHaigo(db, haigo(), tanni(db, null, hanneigo));

    expect(r.ok).toBe(true);
    expect(listHaigo(db).map((h) => [h.haigoNo, h.version])).toEqual([['A04163', 1]]);
    expect(rows()).toEqual([
      { bin_no: 4, haigo_ryo: '843', tanni_ryo: '337', kongo_hiritsu: '40' },
      { bin_no: 5, haigo_ryo: null, tanni_ryo: '295', kongo_hiritsu: '35' },
      { bin_no: 6, haigo_ryo: null, tanni_ryo: '211', kongo_hiritsu: '25' },
    ]);
  });

  it('H-9 反映せずに登録すると止まり、何も保存されない', () => {
    const r = createHaigo(db, haigo(), tanni(db, null, nyuryokuMae));

    expect(errorOf(r)).toBe('tanni:配合表単位量に反映してから登録してください。');
    expect(findHaigo(db, A04163)).toBeNull();
    expect(rows()).toEqual([]);
  });

  it('H-7 比率の合計が 100 でなければ、反映のエラーで止まる', () => {
    const r = createHaigo(db, haigo(), tanni(db, null, { ...hanneigo, hiritsu_6: '20' }));
    expect(errorOf(r)).toBe('tanni:細骨材の比率の合計が 100 になっていません（合計 95）。比率を直してください。');
  });

  it('H-11 単位量なしの配合 (全部空欄) として登録できる。行は作らない', () => {
    expect(createHaigo(db, haigo(), tanni(db, null, {})).ok).toBe(true);
    expect(rows()).toEqual([]);
  });

  it('H-2 登録済みの配合番号は上書きせず止める', () => {
    createHaigo(db, haigo({ yobikata: '最初' }), tanni(db, null, {}));
    const r = createHaigo(db, haigo({ yobikata: '後から' }), tanni(db, null, {}));
    expect(errorOf(r)).toContain('haigo_no:配合番号 A04163 はすでに登録されています');
    expect(findHaigo(db, A04163)?.yobikata).toBe('最初');
  });

  it('更新できる。version が 1 上がり、単位量を書き直す。全部空欄にした行は消える', () => {
    createHaigo(db, haigo(), tanni(db, null, hanneigo));

    // 3 番を使わず、4 番 40・5 番 60 で分け直す (843 × 40% = 337.2 → 337、残りの 506)
    const edited = { hiritsu_4: '40', hiritsu_5: '60', haigo_ryo_4: '843', tanni_ryo_4: '337', tanni_ryo_5: '506' };
    const r = updateHaigo(db, haigo({ yobikata: '直した' }), tanni(db, A04163, edited), 1);

    expect(r.ok).toBe(true);
    expect(findHaigo(db, A04163)).toMatchObject({ yobikata: '直した', version: 2 });
    expect(rows()).toEqual([
      { bin_no: 4, haigo_ryo: '843', tanni_ryo: '337', kongo_hiritsu: '40' },
      { bin_no: 5, haigo_ryo: null, tanni_ryo: '506', kongo_hiritsu: '60' },
    ]);
  });

  it('H-10 登録済みの値から変えていなければ、反映の結果と違っても上段だけ直して登録できる (前の版から移した配合)', () => {
    createHaigo(db, haigo(), tanni(db, null, hanneigo));
    // 前の版の DB から移した配合を想定して、反映の結果と違う配合表単位量を直接入れる
    db.prepare("UPDATE m_haigo_tanni SET tanni_ryo = '340' WHERE bin_no = 4").run();
    const unchanged = { ...hanneigo, tanni_ryo_4: '340' };

    expect(updateHaigo(db, haigo({ yobikata: '上段だけ直す' }), tanni(db, A04163, unchanged), 1).ok).toBe(true);
    expect(findHaigo(db, A04163)?.yobikata).toBe('上段だけ直す');

    // 1 か所でも変えたら、反映していない扱いで止まる
    expect(errorOf(updateHaigo(db, haigo(), tanni(db, A04163, { ...unchanged, tanni_ryo_5: '296' }), 2))).toContain('反映してから登録してください');
  });

  it('同じ行を同じ version で 2 回更新すると、後の方が kyogo で、先の更新が残る', () => {
    createHaigo(db, haigo(), tanni(db, null, hanneigo));
    expect(updateHaigo(db, haigo({ yobikata: '先' }), tanni(db, A04163, hanneigo), 1).ok).toBe(true);
    expect(updateHaigo(db, haigo({ yobikata: '後' }), tanni(db, A04163, hanneigo), 1)).toEqual({ ok: false, error: { kind: 'kyogo' } });
    expect(findHaigo(db, A04163)?.yobikata).toBe('先');
    expect(updateHaigo(db, haigo({ haigo_no: 'B00000' }), [], 1)).toEqual({ ok: false, error: { kind: 'nai' } });
  });

  it('H-12 出荷実績がある配合では、登録済みの配合表単位量を空欄にできない。出荷実績がなければできる', () => {
    createHaigo(db, haigo(), tanni(db, null, hanneigo));
    createKeiyaku(db, keiyaku());
    seedShukka(db, true);
    // 比率をやめ、4 番の単位量をそのまま写す。5 番、6 番の登録済みの配合表単位量は空欄になる
    const blank = tanni(db, A04163, { haigo_ryo_4: '843', tanni_ryo_4: '843' });

    const r = updateHaigo(db, haigo(), blank, 1);

    expect(r).toMatchObject({ ok: false, error: { kind: 'kinshi', message: expect.stringContaining('出荷実績（1 件）で使われているため、配合表単位量を削除できません') } });
    expect(rows()).toHaveLength(3);

    db.prepare('DELETE FROM t_jisseki').run();
    expect(updateHaigo(db, haigo(), blank, 1).ok).toBe(true);
    expect(rows()).toEqual([{ bin_no: 4, haigo_ryo: '843', tanni_ryo: '843', kongo_hiritsu: null }]);
  });

  it('H-14 (暫定。設計書 8 章 No.17) 未使用のビンの単位量の行は、配合を登録しても消さない', () => {
    createHaigo(db, haigo(), tanni(db, null, hanneigo));
    db.prepare('UPDATE m_bin SET shiyo = 0 WHERE bin_no = 6').run();

    const used = { hiritsu_4: '50', hiritsu_5: '50', haigo_ryo_4: '843', haigo_ryo_5: '', tanni_ryo_4: '422', tanni_ryo_5: '421' };
    expect(updateHaigo(db, haigo(), tanni(db, A04163, used), 1).ok).toBe(true);

    expect(storedTanni(db, A04163).get(6)?.tanniRyo?.toString()).toBe('211');
    expect(tanniKensu(db, A04163)).toBe(3);
  });

  it('H-15 出荷予定・出荷実績で使われている配合は削除できない', () => {
    createHaigo(db, haigo(), tanni(db, null, hanneigo));
    createKeiyaku(db, keiyaku());
    seedShukka(db, false);
    expect(deleteHaigo(db, A04163, 1)).toEqual({ ok: false, error: { kind: 'kinshi', message: 'この配合は出荷予定（1 件）で使われているため、削除できません。' } });

    db.prepare("INSERT INTO t_jisseki (shukka_bi, shukka_no, edaban, ruikei_daisu, tojitsu_ruikei_daisu, sha_ban, seizo_ryo, hatsu_jikoku) VALUES ('2026-12-01', 1, 1, 1, 1, '1', '3', '08:00')").run();
    expect(deleteHaigo(db, A04163, 1)).toMatchObject({ ok: false, error: { kind: 'kinshi', message: expect.stringContaining('出荷実績（1 件）') } });
    expect(findHaigo(db, A04163)).not.toBeNull();
  });

  it('H-16 削除すると、配合表単位量もいっしょに消える。version が古ければ kyogo', () => {
    createHaigo(db, haigo(), tanni(db, null, hanneigo));
    expect(tanniKensu(db, A04163)).toBe(3);
    expect(deleteHaigo(db, A04163, 9)).toEqual({ ok: false, error: { kind: 'kyogo' } });

    expect(deleteHaigo(db, A04163, 1).ok).toBe(true);

    expect(findHaigo(db, A04163)).toBeNull();
    expect(tanniKensu(db, A04163)).toBe(0);
  });
});
