import { beforeEach, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { createBin, deleteBin, findBin, ketaGenshoKeikoku, listBins, updateBin } from '../../src/usecase/bin.ts';
import { bin, seedShukka, testDb } from './helpers.ts';

let db: Database.Database;
beforeEach(() => {
  db = testDb();
});
const errorFields = (r: ReturnType<typeof createBin>): string[] =>
  !r.ok && r.error.kind === 'nyuryoku' ? r.error.errors.map((e) => e.field) : [];

describe('計量ビンマスタ (02 §3.2)', () => {
  it('登録できる。使用ありで始まる。一覧はビン番号順', () => {
    createBin(db, bin({ bin_no: '5', bin_kigo: 's2' }));
    createBin(db, bin());
    expect(listBins(db).map((b) => [b.binNo, b.kigo, b.shiyo, b.version])).toEqual([[4, 'S1', true, 1], [5, 'S2', true, 1]]);
  });

  it('B-2 登録済みのビン番号は上書きせずに止める', () => {
    createBin(db, bin());
    const r = createBin(db, bin({ zairyo_mei: '別の砂', bin_kigo: 'S9' }));
    expect(errorFields(r)).toEqual(['bin_no']);
    expect(findBin(db, 4)?.zairyoMei).toBe('陸砂');
  });

  it('B-4 ビン記号が同じ (大文字小文字の違いだけでも) と、新規も更新も止める。自分自身との重なりは誤りにしない', () => {
    createBin(db, bin());
    expect(errorFields(createBin(db, bin({ bin_no: '5', bin_kigo: 's1' })))).toEqual(['bin_kigo']);

    createBin(db, bin({ bin_no: '5', bin_kigo: 'S2' }));
    expect(errorFields(updateBin(db, bin({ bin_no: '5', bin_kigo: 'S1' }), 1))).toEqual(['bin_kigo']);
    expect(updateBin(db, bin({ bin_no: '5', bin_kigo: 'S2', zairyo_mei: '砕砂' }), 1).ok).toBe(true);
  });

  it('B-6 材料区分ごとの上限を超えると止める。未使用のビンも数える', () => {
    createBin(db, bin({ bin_no: '1', zairyo_kbn: '3', zairyo_mei: '水', bin_kigo: 'W1', shiyo: '' }));
    const r = createBin(db, bin({ bin_no: '2', zairyo_kbn: '3', zairyo_mei: '水2', bin_kigo: 'W2' }));
    expect(errorFields(r)).toEqual(['zairyo_kbn']);
    expect(!r.ok && r.error.kind === 'nyuryoku' && r.error.errors[0]?.message).toContain('水のビンは 1 つまで');
  });

  it('B-6 細骨材は 3 つまで入り、4 つ目は止まる。更新で自分の区分を変えない限り数えに入れない', () => {
    for (const [n, k] of [['4', 'S1'], ['5', 'S2'], ['6', 'S3']] as const) expect(createBin(db, bin({ bin_no: n, bin_kigo: k })).ok).toBe(true);
    expect(errorFields(createBin(db, bin({ bin_no: '7', bin_kigo: 'S4' })))).toEqual(['zairyo_kbn']);
    expect(updateBin(db, bin({ bin_no: '4', bin_kigo: 'S1', zairyo_mei: '陸砂2' }), 1).ok).toBe(true);
    // 4 番を水にする。水は空きがある
    expect(updateBin(db, bin({ bin_no: '4', bin_kigo: 'W1', zairyo_kbn: '3' }), 2).ok).toBe(true);
  });

  it('同じ行を同じ version で 2 回更新すると、後の方が kyogo。なければ nai', () => {
    createBin(db, bin());
    expect(updateBin(db, bin({ zairyo_mei: '先' }), 1).ok).toBe(true);
    expect(updateBin(db, bin({ zairyo_mei: '後' }), 1)).toEqual({ ok: false, error: { kind: 'kyogo' } });
    expect(updateBin(db, bin({ bin_no: '9', bin_kigo: 'X9' }), 1)).toEqual({ ok: false, error: { kind: 'nai' } });
    expect(findBin(db, 4)?.zairyoMei).toBe('先');
  });

  it('B-7 使われているビンの小数桁を減らすときだけ警告する。減らさない、使われていないなら null', () => {
    createBin(db, bin({ keiryo_keta: '2' }));
    expect(ketaGenshoKeikoku(db, bin({ keiryo_keta: '1' }))).toBeNull(); // 使われていない

    db.prepare("INSERT INTO m_haigo (haigo_no, yobikata, yoseki_warimashi) VALUES ('A04163', '普通', '1.015')").run();
    db.prepare("INSERT INTO m_haigo_tanni (haigo_no, bin_no, tanni_ryo) VALUES ('A04163', 4, '337')").run();
    expect(ketaGenshoKeikoku(db, bin({ keiryo_keta: '1' }))).toContain('小数桁を減らしても既存のデータは変更されません');
    expect(ketaGenshoKeikoku(db, bin({ keiryo_keta: '2' }))).toBeNull(); // 減らさない
    expect(ketaGenshoKeikoku(db, bin({ keiryo_keta: '3' }))).toBeNull(); // 増やす
  });

  it('B-7 警告のあとに登録しても、既存の値は丸め直さない', () => {
    createBin(db, bin({ keiryo_keta: '2' }));
    db.prepare("INSERT INTO m_haigo (haigo_no, yobikata, yoseki_warimashi) VALUES ('A04163', '普通', '1.015')").run();
    db.prepare("INSERT INTO m_haigo_tanni (haigo_no, bin_no, tanni_ryo) VALUES ('A04163', 4, '337.25')").run();

    expect(updateBin(db, bin({ keiryo_keta: '0' }), 1).ok).toBe(true);

    expect((db.prepare("SELECT tanni_ryo FROM m_haigo_tanni WHERE bin_no = 4").get() as { tanni_ryo: string }).tanni_ryo).toBe('337.25');
  });

  it('B-8 配合表単位量・動荷重・出荷指示配合値で使われているビンは削除できない。使われていなければ削除できる', () => {
    createBin(db, bin());
    db.prepare("INSERT INTO m_haigo (haigo_no, yobikata, yoseki_warimashi) VALUES ('A04163', '普通', '1.015')").run();
    db.prepare("INSERT INTO m_haigo_tanni (haigo_no, bin_no, tanni_ryo) VALUES ('A04163', 4, '337')").run();
    expect(deleteBin(db, 4, 1)).toMatchObject({ ok: false, error: { kind: 'kinshi', message: expect.stringContaining('配合表単位量（1 件）') } });

    db.prepare('DELETE FROM m_haigo_tanni').run();
    db.prepare("INSERT INTO m_keiyaku (keiyaku_cd, sekosha_mei, genba_mei) VALUES ('K001', 'a', 'b')").run();
    seedShukka(db, false);
    db.prepare("INSERT INTO t_yotei_shiji (shukka_bi, shukka_no, edaban, bin_no, shiji_ryo) VALUES ('2026-12-01', 1, 1, 4, '335')").run();
    expect(deleteBin(db, 4, 1)).toMatchObject({ ok: false, error: { kind: 'kinshi', message: expect.stringContaining('出荷指示配合値（1 件）') } });

    db.prepare('DELETE FROM t_yotei_shiji').run();
    expect(deleteBin(db, 4, 1).ok).toBe(true);
    expect(findBin(db, 4)).toBeNull();
  });
});
