// 突き合わせの道具 (compare.ts) が、合っているときは何も言わず、1 つでも違えば見つけることの確認。
// 実サンプルで「差なし」と言う道具が、差を見逃さないことを、小さな旧 DB で確かめる。
import type Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applySchema } from '../../src/db/apply-schema.ts';
import { openDb } from '../../src/db/connection.ts';
import { migrateLegacy } from '../../tools/migrate-legacy.ts';
import { checkNewDbConsistency, compareLegacyWithNew } from './compare.ts';
import { buildLegacyFixture } from './legacy-fixture.ts';

let legacy: Database.Database;
let target: Database.Database;
beforeEach(() => {
  legacy = buildLegacyFixture();
  target = openDb(':memory:');
  applySchema(target);
  migrateLegacy(legacy, target);
});
afterEach(() => {
  legacy.close();
  target.close();
});

describe('compareLegacyWithNew', () => {
  it('移行したばかりなら、差がなく、件数が合う', () => {
    const { counts, differences } = compareLegacyWithNew(legacy, target);

    expect(differences).toEqual([]);
    expect(counts.every((c) => c.legacy === c.migrated)).toBe(true);
    expect(counts.find((c) => c.name.startsWith('T_DOKAJU'))).toMatchObject({ legacy: 20, migrated: 20 });
  });

  it.each([
    ['小数の桁 (2.75 → 2.750)', "UPDATE t_batch SET neri_ryo = '2.750' WHERE batch_no = 1 AND ruikei_batch_no = 1", 'T_DOKAJU'],
    ['明細の計量値', "UPDATE t_batch_meisai SET keiryo_chi = '999' WHERE bin_no = 4 AND batch_no = 2", 'T_DOKAJU'],
    ['予定数量', "UPDATE t_yotei SET yotei_suryo = '5.51' WHERE edaban = 1 AND shukka_bi = '2026-12-01'", 'T_YOTEI'],
    ['伝票の車番', "UPDATE t_jisseki SET sha_ban = '319' WHERE ruikei_daisu = 1 AND shukka_bi = '2026-12-02'", 'T_JISSEKI'],
    ['出荷No に結んだ契約', "UPDATE t_shukka SET keiyaku_cd = 'K002' WHERE shukka_bi = '2026-12-01'", 'T_YOTEI'],
    ['配合の容積割増', "UPDATE m_haigo SET yoseki_warimashi = '1.016' WHERE haigo_no = 'A00001'", 'M_HAIGO'],
    ['設定の判定基準', "UPDATE m_settei SET hantei_kijun_4 = '4'", 'M_SETTEI'],
    ['出荷指示配合値の行の欠け', 'DELETE FROM t_yotei_shiji', 'T_YOTEI_SHIJI'],
    ['明細の行の欠け', 'DELETE FROM t_batch_meisai WHERE bin_no = 1 AND batch_no = 2', 'T_DOKAJU'],
  ])('%s が 1 か所違えば見つける', (_name, sql, table) => {
    target.pragma('foreign_keys = OFF');
    target.exec(sql);

    const { differences } = compareLegacyWithNew(legacy, target);

    expect(differences.filter((d) => d.includes(table))).not.toEqual([]);
  });
});

describe('checkNewDbConsistency', () => {
  it('移行したばかりなら、問題がない', () => {
    expect(checkNewDbConsistency(target)).toEqual([]);
  });

  it('累計台数に欠番があれば見つける', () => {
    target.pragma('foreign_keys = OFF');
    target.exec("UPDATE t_jisseki SET ruikei_daisu = 3 WHERE ruikei_daisu = 2 AND shukka_bi = '2026-12-01'");

    expect(checkNewDbConsistency(target).join('\n')).toContain('予定ごとの累計台数');
  });

  it('外部キーの違反を見つける', () => {
    target.pragma('foreign_keys = OFF');
    target.exec("DELETE FROM t_yotei WHERE shukka_bi = '2026-12-02'");

    expect(checkNewDbConsistency(target).join('\n')).toContain('外部キーの違反');
  });
});
