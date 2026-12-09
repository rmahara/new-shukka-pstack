// 旧 DB の移行 (設計書 2.6、9 章 P3)。入力は legacy-fixture.ts の小さな旧 DB。
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applySchema } from '../../src/db/apply-schema.ts';
import { openDb } from '../../src/db/connection.ts';
import {
  LegacyFormatError, migrateLegacy, MigrationBlockedError, TargetNotEmptyError,
  type CheckKind, type MigrationReport,
} from '../../tools/migrate-legacy.ts';
import { buildLegacyFixture } from './legacy-fixture.ts';
import { STOP_CASES } from './stop-cases.ts';

let legacy: Database.Database;
let target: Database.Database;

beforeEach(() => {
  legacy = buildLegacyFixture();
  target = openDb(':memory:');
  applySchema(target);
});
afterEach(() => {
  legacy.close();
  target.close();
});

const NEW_TABLES = [
  'm_keiyaku', 'm_haigo', 'm_bin', 'm_haigo_tanni', 'm_settei',
  't_shukka', 't_yotei', 't_yotei_shiji', 't_jisseki', 't_batch', 't_batch_meisai',
] as const;

const rows = (db: Database.Database, sql: string): unknown[] => db.prepare(sql).all();
const count = (db: Database.Database, table: string): number => (db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c;
const allCounts = (db: Database.Database): Record<string, number> => Object.fromEntries(NEW_TABLES.map((t) => [t, count(db, t)]));
const EMPTY_COUNTS = Object.fromEntries(NEW_TABLES.map((t) => [t, 0]));

/** すべての表の中身。行の並びは問わない */
function dump(db: Database.Database): Record<string, string[]> {
  return Object.fromEntries(NEW_TABLES.map((t) => [t, rows(db, `SELECT * FROM ${t}`).map((r) => JSON.stringify(r)).toSorted()]));
}

function blocked(): MigrationBlockedError {
  try {
    migrateLegacy(legacy, target);
  } catch (error) {
    if (error instanceof MigrationBlockedError) return error;
    throw error;
  }
  throw new Error('移行が止まるはずなのに、止まらなかった');
}

describe('移行の結果 (小さな旧 DB)', () => {
  let report: MigrationReport;
  beforeEach(() => {
    report = migrateLegacy(legacy, target);
  });

  it('表ごとの件数が旧と合う。動荷重はバッチ数と明細の行数で合わせる', () => {
    expect(allCounts(target)).toEqual({
      m_keiyaku: 2, m_haigo: 2, m_bin: 5, m_haigo_tanni: 5, m_settei: 1,
      t_shukka: 2, t_yotei: 3, t_yotei_shiji: 1, t_jisseki: 4, t_batch: 5, t_batch_meisai: 20,
    });
    expect(report.counts.map((c) => [c.legacy, c.legacyCount, c.migrated, c.migratedCount])).toEqual([
      ['M_KEIYAKU', 2, 'm_keiyaku', 2],
      ['M_HAIGO', 2, 'm_haigo', 2],
      ['M_BIN', 5, 'm_bin', 5],
      ['M_HAIGO_TANNI', 5, 'm_haigo_tanni', 5],
      ['M_SETTEI (キー)', 9, 'm_settei', 1],
      ['T_YOTEI (出荷日 + 出荷No)', 2, 't_shukka', 2],
      ['T_YOTEI', 3, 't_yotei', 3],
      ['T_YOTEI_SHIJI (SHIJI_RYO が空でない行)', 1, 't_yotei_shiji', 1],
      ['T_JISSEKI', 4, 't_jisseki', 4],
      ['T_DOKAJU (バッチ)', 5, 't_batch', 5],
      ['T_DOKAJU (行)', 20, 't_batch_meisai', 20],
    ]);
  });

  it('外部キーの違反がなく、integrity_check が ok', () => {
    expect(target.pragma('foreign_key_check')).toEqual([]);
    expect(target.pragma('integrity_check', { simple: true })).toBe('ok');
  });

  it('マスタの値を写す。空の文字は空のまま、NULL の整数は NULL のまま、有効と版は初期値', () => {
    expect(rows(target, 'SELECT * FROM m_keiyaku ORDER BY keiyaku_cd')).toEqual([
      { keiyaku_cd: 'K001', sekosha_mei: '架空建設株式会社', genba_mei: '架空市民ホール新築工事', genba_jusho: '架空県架空市1-2-3', tel: '000-111-2222', biko: '', yuko: 1, version: 1 },
      { keiyaku_cd: 'K002', sekosha_mei: '見本組', genba_mei: '見本橋補修工事', genba_jusho: '', tel: '', biko: '午前のみ受入', yuko: 1, version: 1 },
    ]);
    expect(rows(target, 'SELECT * FROM m_haigo ORDER BY haigo_no')).toEqual([
      { haigo_no: 'A00001', yobikata: '普通 24-18-20 N', yobi_kyodo: 24, slump: 18, saidai_sunpo: 20, cement_shurui: '普通ポルトランドセメント', yoseki_warimashi: '1.015', biko: '', saikotsuzai_ritsu: '45.0', yuko: 1, version: 1 },
      { haigo_no: 'B00002', yobikata: '早強 30-15-20 H', yobi_kyodo: null, slump: null, saidai_sunpo: null, cement_shurui: '', yoseki_warimashi: '1.020', biko: '試験用', saikotsuzai_ritsu: null, yuko: 1, version: 1 },
    ]);
    expect(rows(target, 'SELECT * FROM m_bin ORDER BY bin_no')).toEqual([
      { bin_no: 1, zairyo_kbn: 5, zairyo_mei: '砕石2005', keiryo_keta: 0, shiyo: 1, bin_kigo: 'G1', version: 1 },
      { bin_no: 4, zairyo_kbn: 4, zairyo_mei: '陸砂', keiryo_keta: 0, shiyo: 1, bin_kigo: 'S1', version: 1 },
      { bin_no: 7, zairyo_kbn: 3, zairyo_mei: '上水道水', keiryo_keta: 1, shiyo: 1, bin_kigo: 'W1', version: 1 },
      { bin_no: 8, zairyo_kbn: 1, zairyo_mei: '普通ポルトランド', keiryo_keta: 0, shiyo: 1, bin_kigo: 'C1', version: 1 },
      { bin_no: 11, zairyo_kbn: 6, zairyo_mei: 'AE減水剤', keiryo_keta: 2, shiyo: 0, bin_kigo: 'AE1', version: 1 },
    ]);
    expect(rows(target, "SELECT * FROM m_haigo_tanni WHERE haigo_no = 'A00001' ORDER BY bin_no")).toEqual([
      { haigo_no: 'A00001', bin_no: 1, haigo_ryo: '900', tanni_ryo: '900', kongo_hiritsu: null },
      { haigo_no: 'A00001', bin_no: 4, haigo_ryo: '800', tanni_ryo: '800', kongo_hiritsu: '100' },
      { haigo_no: 'A00001', bin_no: 7, haigo_ryo: '170.0', tanni_ryo: '170.0', kongo_hiritsu: null },
      { haigo_no: 'A00001', bin_no: 8, haigo_ryo: '300', tanni_ryo: '300', kongo_hiritsu: null },
    ]);
  });

  it('設定のキーと値の 9 行を、型の付いた 1 行にする', () => {
    expect(rows(target, 'SELECT * FROM m_settei')).toEqual([{
      id: 1, kaisha_mei: '架空生コン株式会社', kojo_mei: '架空第一工場',
      hantei_kijun_1: '1', hantei_kijun_2: '2', hantei_kijun_3: '1', hantei_kijun_4: '3', hantei_kijun_5: '3', hantei_kijun_6: '3',
      sa_keta: 1, version: 1,
    }]);
    expect(report.setteiDefaulted).toEqual([]);
  });

  it('出荷No は「出荷日 × 契約」の表に移し、予定はその子にする。小数は入力した文字のまま', () => {
    expect(rows(target, 'SELECT * FROM t_shukka ORDER BY shukka_bi, shukka_no')).toEqual([
      { shukka_bi: '2026-12-01', shukka_no: 1, keiyaku_cd: 'K001' },
      { shukka_bi: '2026-12-02', shukka_no: 1, keiyaku_cd: 'K002' },
    ]);
    expect(rows(target, 'SELECT * FROM t_yotei ORDER BY shukka_bi, shukka_no, edaban')).toEqual([
      { shukka_bi: '2026-12-01', shukka_no: 1, edaban: 1, haigo_no: 'A00001', yotei_suryo: '5.50', kaishi_jikoku: '08:00', biko: '基礎', version: 1 },
      { shukka_bi: '2026-12-01', shukka_no: 1, edaban: 2, haigo_no: 'B00002', yotei_suryo: '3.00', kaishi_jikoku: '09:00', biko: '', version: 1 },
      { shukka_bi: '2026-12-02', shukka_no: 1, edaban: 1, haigo_no: 'A00001', yotei_suryo: '4.00', kaishi_jikoku: '08:30', biko: '', version: 1 },
    ]);
  });

  it('SHIJI_RYO が NULL の出荷指示配合値は移さず、件数を報告する', () => {
    expect(rows(target, 'SELECT * FROM t_yotei_shiji')).toEqual([
      { shukka_bi: '2026-12-01', shukka_no: 1, edaban: 1, bin_no: 7, shiji_ryo: '171.0' },
    ]);
    expect(report.shijiNullSkipped).toBe(1);
  });

  it('伝票は契約と配合の写しを持たず、当日伝票累計台数を写す', () => {
    expect(rows(target, 'SELECT * FROM t_jisseki ORDER BY shukka_bi, shukka_no, edaban, ruikei_daisu')).toEqual([
      { shukka_bi: '2026-12-01', shukka_no: 1, edaban: 1, ruikei_daisu: 1, tojitsu_ruikei_daisu: 1, sha_ban: '318', seizo_ryo: '2.75', hatsu_jikoku: '08:00', version: 1 },
      { shukka_bi: '2026-12-01', shukka_no: 1, edaban: 1, ruikei_daisu: 2, tojitsu_ruikei_daisu: 2, sha_ban: '526', seizo_ryo: '2.75', hatsu_jikoku: '08:20', version: 1 },
      { shukka_bi: '2026-12-01', shukka_no: 1, edaban: 2, ruikei_daisu: 1, tojitsu_ruikei_daisu: 3, sha_ban: '431', seizo_ryo: '3.00', hatsu_jikoku: '09:00', version: 1 },
      { shukka_bi: '2026-12-02', shukka_no: 1, edaban: 1, ruikei_daisu: 1, tojitsu_ruikei_daisu: 1, sha_ban: '527', seizo_ryo: '4.00', hatsu_jikoku: '08:30', version: 1 },
    ]);
  });

  it('動荷重は、バッチの見出しと、ビンごとの明細に分ける', () => {
    expect(rows(target, 'SELECT * FROM t_batch ORDER BY shukka_bi, shukka_no, edaban, ruikei_daisu, batch_no')).toEqual([
      { shukka_bi: '2026-12-01', shukka_no: 1, edaban: 1, ruikei_daisu: 1, batch_no: 1, ruikei_batch_no: 1, keiryo_jikoku: '08:05', neri_ryo: '2.75', version: 1 },
      { shukka_bi: '2026-12-01', shukka_no: 1, edaban: 1, ruikei_daisu: 2, batch_no: 1, ruikei_batch_no: 2, keiryo_jikoku: '08:25', neri_ryo: '2.75', version: 1 },
      { shukka_bi: '2026-12-01', shukka_no: 1, edaban: 2, ruikei_daisu: 1, batch_no: 1, ruikei_batch_no: 3, keiryo_jikoku: '09:05', neri_ryo: '1.50', version: 1 },
      { shukka_bi: '2026-12-01', shukka_no: 1, edaban: 2, ruikei_daisu: 1, batch_no: 2, ruikei_batch_no: 4, keiryo_jikoku: '09:12', neri_ryo: '1.50', version: 1 },
      { shukka_bi: '2026-12-02', shukka_no: 1, edaban: 1, ruikei_daisu: 1, batch_no: 1, ruikei_batch_no: 1, keiryo_jikoku: '08:35', neri_ryo: '4.00', version: 1 },
    ]);
    expect(rows(target, "SELECT bin_no, settei_chi, keiryo_chi, hyomensui_ritsu FROM t_batch_meisai WHERE shukka_bi = '2026-12-01' AND shukka_no = 1 AND edaban = 1 AND ruikei_daisu = 1 ORDER BY bin_no")).toEqual([
      { bin_no: 1, settei_chi: '900', keiryo_chi: '905', hyomensui_ritsu: '0.5' },
      { bin_no: 4, settei_chi: '800', keiryo_chi: '796', hyomensui_ritsu: '2.5' },
      { bin_no: 7, settei_chi: '170.0', keiryo_chi: '168.5', hyomensui_ritsu: null },
      { bin_no: 8, settei_chi: '300', keiryo_chi: '301', hyomensui_ritsu: null },
    ]);
  });
});

describe('止めずに直すもの (設計書 2.6)', () => {
  it('バッチの値が行ごとに違うとき、計量時刻は最大、練量は数値として最大、当日累計バッチ数は最大を取る (01 R-D15)', () => {
    // 練量は文字なら '9.50' が大きいが、数値なら 10.25 が大きい
    legacy.exec(`
      UPDATE T_DOKAJU SET NERI_RYO = '9.50', KEIRYO_JIKOKU = '08:01' WHERE SHUKKA_BI = '2026-12-01' AND EDABAN = 1 AND RUIKEI_DAISU = 1 AND BIN_NO = 1;
      UPDATE T_DOKAJU SET NERI_RYO = '10.25', KEIRYO_JIKOKU = '08:30', RUIKEI_BATCH_NO = 7 WHERE SHUKKA_BI = '2026-12-01' AND EDABAN = 1 AND RUIKEI_DAISU = 1 AND BIN_NO = 4;
    `);

    const report = migrateLegacy(legacy, target);

    expect(rows(target, "SELECT ruikei_batch_no, keiryo_jikoku, neri_ryo FROM t_batch WHERE shukka_bi = '2026-12-01' AND edaban = 1 AND ruikei_daisu = 1")).toEqual([
      { ruikei_batch_no: 7, keiryo_jikoku: '08:30', neri_ryo: '10.25' },
    ]);
    expect(report.batchValuesMerged).toBe(1);
  });

  it('計量時刻が空のバッチは、計量時刻を NULL にする。空の行があっても、ほかの行の値を使う', () => {
    legacy.exec(`
      UPDATE T_DOKAJU SET KEIRYO_JIKOKU = '' WHERE SHUKKA_BI = '2026-12-02';
      UPDATE T_DOKAJU SET KEIRYO_JIKOKU = NULL, NERI_RYO = NULL WHERE SHUKKA_BI = '2026-12-01' AND EDABAN = 1 AND RUIKEI_DAISU = 1 AND BIN_NO = 8;
    `);

    const report = migrateLegacy(legacy, target);

    expect(rows(target, 'SELECT shukka_bi, keiryo_jikoku, neri_ryo FROM t_batch WHERE ruikei_daisu = 1 AND edaban = 1 ORDER BY shukka_bi')).toEqual([
      { shukka_bi: '2026-12-01', keiryo_jikoku: '08:05', neri_ryo: '2.75' },
      { shukka_bi: '2026-12-02', keiryo_jikoku: null, neri_ryo: '4.00' },
    ]);
    expect(report.batchKeiryoJikokuNull).toBe(1);
    expect(report.batchValuesMerged).toBe(1);
  });

  it('設定のキーがないとき、旧の既定値 (基準 1, 2, 1, 3, 3, 3、差の桁 0) で埋めて報告する', () => {
    legacy.exec("DELETE FROM M_SETTEI WHERE SETTEI_KEY IN ('HANTEI_KIJUN_2', 'HANTEI_KIJUN_6', 'GOSA_INJI_KETA', 'KAISHA_MEI')");

    const report = migrateLegacy(legacy, target);

    expect(rows(target, 'SELECT kaisha_mei, hantei_kijun_2, hantei_kijun_6, sa_keta FROM m_settei')).toEqual([
      { kaisha_mei: '', hantei_kijun_2: '2', hantei_kijun_6: '3', sa_keta: 0 },
    ]);
    expect(report.setteiDefaulted).toEqual(['KAISHA_MEI', 'HANTEI_KIJUN_2', 'HANTEI_KIJUN_6', 'GOSA_INJI_KETA']);
  });

  it('設定の知らないキーは移さず、報告に出す', () => {
    legacy.exec("INSERT INTO M_SETTEI VALUES ('SOMETHING_NEW', 'x', '')");

    expect(migrateLegacy(legacy, target).setteiUnknownKeys).toEqual(['SOMETHING_NEW']);
  });

  it('指数と桁区切りの小数は、値を変えずに 10 進の文字へ直す', () => {
    legacy.exec(`
      UPDATE T_YOTEI SET YOTEI_SURYO = '5.5E+0' WHERE SHUKKA_BI = '2026-12-01' AND EDABAN = 1;
      UPDATE M_HAIGO_TANNI SET TANNI_RYO = '1,200' WHERE HAIGO_NO = 'A00001' AND BIN_NO = 1;
    `);

    migrateLegacy(legacy, target);

    expect(rows(target, "SELECT yotei_suryo FROM t_yotei WHERE shukka_bi = '2026-12-01' AND edaban = 1")).toEqual([{ yotei_suryo: '5.5' }]);
    expect(rows(target, "SELECT tanni_ryo FROM m_haigo_tanni WHERE haigo_no = 'A00001' AND bin_no = 1")).toEqual([{ tanni_ryo: '1200' }]);
  });

  it('小文字のコードは大文字にそろえる。参照も同じ文字で結べるときだけ通る', () => {
    legacy.exec(`
      INSERT INTO M_KEIYAKU VALUES ('k003', '小文字組', '小文字工事', '', '', '');
      UPDATE T_YOTEI SET KEIYAKU_CD = 'k003' WHERE SHUKKA_BI = '2026-12-02';
      UPDATE T_JISSEKI SET KEIYAKU_CD = 'k003' WHERE SHUKKA_BI = '2026-12-02';
    `);

    migrateLegacy(legacy, target);

    expect(rows(target, "SELECT keiyaku_cd FROM t_shukka WHERE shukka_bi = '2026-12-02'")).toEqual([{ keiyaku_cd: 'K003' }]);
    expect(rows(target, "SELECT keiyaku_cd FROM m_keiyaku WHERE keiyaku_cd LIKE 'K00_' ORDER BY 1")).toEqual([
      { keiyaku_cd: 'K001' }, { keiyaku_cd: 'K002' }, { keiyaku_cd: 'K003' },
    ]);
  });

  it('移さない _KYU・_IKO の表に行があれば、件数だけ報告する (02 §6.11)', () => {
    legacy.exec(`
      CREATE TABLE T_DOKAJU_KYU (SHUKKA_NO TEXT);
      INSERT INTO T_DOKAJU_KYU VALUES ('901-01'), ('901-02');
      CREATE TABLE T_YOTEI_KYU (YOTEI_NO INTEGER);
    `);

    expect(migrateLegacy(legacy, target).leftovers).toEqual([
      { table: 'T_DOKAJU_KYU', rows: 2 },
      { table: 'T_YOTEI_KYU', rows: 0 },
    ]);
  });
});

describe('事前検査 (設計書 2.6): 問題を 1 件入れた旧 DB では移行が止まり、新 DB は空のまま', () => {
  it.each(STOP_CASES)('%s', (_name, sql, kind: CheckKind, table) => {
    legacy.exec(sql);

    const error = blocked();

    expect(error.problems.filter((p) => p.kind === kind && p.table === table)).not.toEqual([]);
    expect(allCounts(target)).toEqual(EMPTY_COUNTS);
  });

  it('問題を一覧にする。1 件目で止めず、全部の問題を数える', () => {
    legacy.exec(`
      UPDATE T_YOTEI SET YOTEI_SURYO = 'abc' WHERE EDABAN = 2;
      UPDATE T_JISSEKI SET SEIZO_RYO = NULL WHERE RUIKEI_DAISU = 2;
      INSERT INTO M_KEIYAKU VALUES ('k001', 'a', 'b', '', '', '');
    `);

    const error = blocked();

    expect(new Set(error.problems.map((p) => p.kind))).toEqual(new Set(['suchi', 'hissu-ake', 'code-juufuku']));
    expect(error.message).toContain('3 件');
  });

  it('止めた問題には、どの表のどの行かが分かるキーが付く', () => {
    legacy.exec("UPDATE T_JISSEKI SET SEIZO_RYO = NULL WHERE SHUKKA_BI = '2026-12-01' AND EDABAN = 2");

    const [problem] = blocked().problems;

    expect(problem).toMatchObject({ kind: 'hissu-ake', table: 'T_JISSEKI', key: '2026-12-01 / 1 / 2 / 1' });
    expect(problem?.message).toContain('SEIZO_RYO');
  });
});

describe('旧 DB の形と新 DB の状態', () => {
  it('9 表のどれかがない、または列が足りない DB は、旧 DB として受けない', () => {
    legacy.exec('DROP TABLE M_BIN');
    expect(() => migrateLegacy(legacy, target)).toThrow(LegacyFormatError);
    expect(() => migrateLegacy(legacy, target)).toThrow(/M_BIN/);
  });

  it('前の版の列 (BIN_KIGO など) がない DB は、旧システムで開いてから移行するよう案内して止める', () => {
    legacy.exec('ALTER TABLE M_BIN DROP COLUMN BIN_KIGO');
    expect(() => migrateLegacy(legacy, target)).toThrow(/BIN_KIGO/);
    expect(allCounts(target)).toEqual(EMPTY_COUNTS);
  });

  it('すでに行がある新 DB には書かず、拒む (再実行で壊さない)', () => {
    migrateLegacy(legacy, target);
    const before = dump(target);

    expect(() => migrateLegacy(legacy, target)).toThrow(TargetNotEmptyError);

    expect(dump(target)).toEqual(before);
  });

  it('スキーマのない新 DB には書かず、拒む', () => {
    const bare = openDb(':memory:');
    try {
      expect(() => migrateLegacy(legacy, bare)).toThrow(/スキーマ/);
    } finally {
      bare.close();
    }
  });

  it('書き込みの途中で失敗したら、全部巻き戻して新 DB は空のまま (1 トランザクション)', () => {
    target.exec("CREATE TRIGGER boom BEFORE INSERT ON t_batch_meisai BEGIN SELECT RAISE(ABORT, 'boom'); END");

    expect(() => migrateLegacy(legacy, target)).toThrow(/boom/);

    expect(allCounts(target)).toEqual(EMPTY_COUNTS);
  });

  it('同じ入力で 2 回流すと、できた DB の中身が同じになる', () => {
    migrateLegacy(legacy, target);
    const second = openDb(':memory:');
    try {
      applySchema(second);
      migrateLegacy(legacy, second);
      expect(dump(second)).toEqual(dump(target));
    } finally {
      second.close();
    }
  });

  it('読み取り専用で開いた旧 DB でも移行できる (旧 DB に書かない)', () => {
    const readonlyLegacy = new Database(legacy.serialize(), { readonly: true });
    try {
      expect(() => migrateLegacy(readonlyLegacy, target)).not.toThrow();
    } finally {
      readonlyLegacy.close();
    }
  });
});
