import type Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applySchema, SCHEMA_VERSION } from '../../src/db/apply-schema.ts';
import { openDb } from '../../src/db/connection.ts';

let db: Database.Database;

beforeEach(() => {
  db = openDb(':memory:');
});
afterEach(() => {
  db.close();
});

const TABLES = [
  'm_keiyaku', 'm_haigo', 'm_bin', 'm_haigo_tanni', 'm_settei',
  't_shukka', 't_yotei', 't_yotei_shiji', 't_jisseki', 't_batch', 't_batch_meisai',
  'm_user', 't_session',
];

function tableNames(): string[] {
  const rows = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[];
  return rows.map((r) => r.name);
}

describe('applySchema', () => {
  it('空の DB に schema.sql を流して全部の表を作り、版を 1 にする', () => {
    expect(tableNames()).toEqual([]);

    applySchema(db);

    expect(tableNames()).toEqual([...TABLES].sort());
    expect(db.pragma('user_version', { simple: true })).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION).toBe(1);
  });

  it('すべての表が STRICT である', () => {
    applySchema(db);

    const rows = db.prepare("SELECT name, strict FROM pragma_table_list WHERE schema = 'main' AND type = 'table' AND name NOT LIKE 'sqlite_%'").all() as {
      name: string;
      strict: number;
    }[];
    expect(rows.filter((r) => r.strict !== 1)).toEqual([]);
    expect(rows).toHaveLength(TABLES.length);
  });

  it('2 回流しても失敗せず、何も変わらない', () => {
    applySchema(db);
    applySchema(db);

    expect(tableNames()).toEqual([...TABLES].sort());
  });

  it('知らない新しい版の DB には何も流さずに止まる', () => {
    db.pragma(`user_version = ${SCHEMA_VERSION + 1}`);

    expect(() => applySchema(db)).toThrow(/スキーマの版/);
    expect(tableNames()).toEqual([]);
  });
});

describe('openDb', () => {
  it('接続ごとに外部キーを有効にし、busy_timeout と synchronous を決める (設計書 2.3)', () => {
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(db.pragma('busy_timeout', { simple: true })).toBe(5000);
    expect(db.pragma('synchronous', { simple: true })).toBe(2); // FULL
  });

  it('ファイルの DB は WAL で開く', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'shukka-'));
    const file = openDb(path.join(dir, 'test.db'));
    try {
      expect(file.pragma('journal_mode', { simple: true })).toBe('wal');
    } finally {
      file.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('外部キー (P0 完了条件 2)', () => {
  beforeEach(() => applySchema(db));

  it('親のない t_shukka (契約がない) を INSERT すると外部キー違反になる', () => {
    expect(() =>
      db.prepare("INSERT INTO t_shukka (shukka_bi, shukka_no, keiyaku_cd) VALUES ('2026-12-01', 1, 'K001')").run(),
    ).toThrow('FOREIGN KEY constraint failed');
  });

  it('親のない t_yotei (出荷No がない) を INSERT すると外部キー違反になる', () => {
    db.prepare("INSERT INTO m_haigo (haigo_no, yobikata, yoseki_warimashi) VALUES ('A04163', '呼び方', '1.015')").run();

    expect(() =>
      db
        .prepare(
          "INSERT INTO t_yotei (shukka_bi, shukka_no, edaban, haigo_no, yotei_suryo, kaishi_jikoku) VALUES ('2026-12-01', 1, 1, 'A04163', '4.5', '08:30')",
        )
        .run(),
    ).toThrow('FOREIGN KEY constraint failed');
  });

  it('子がある親は消せない (RESTRICT)', () => {
    db.prepare("INSERT INTO m_keiyaku (keiyaku_cd, sekosha_mei, genba_mei) VALUES ('K001', '施工者', '現場')").run();
    db.prepare("INSERT INTO t_shukka (shukka_bi, shukka_no, keiyaku_cd) VALUES ('2026-12-01', 1, 'K001')").run();

    expect(() => db.prepare("DELETE FROM m_keiyaku WHERE keiyaku_cd = 'K001'").run()).toThrow(
      'FOREIGN KEY constraint failed',
    );
  });
});

describe('CHECK 制約 (P0 完了条件 3)', () => {
  beforeEach(() => applySchema(db));

  // 列ごとに、受ける値と拒む値を並べる。受ける値が入ることも確かめて、拒むテストが空振りでないことを示す
  type Case = { name: string; insert: (value: string) => void; ok: string[]; ng: string[] };

  const insertParents = () => {
    db.prepare("INSERT INTO m_keiyaku (keiyaku_cd, sekosha_mei, genba_mei) VALUES ('K001', '施工者', '現場')").run();
    db.prepare("INSERT INTO m_haigo (haigo_no, yobikata, yoseki_warimashi) VALUES ('A04163', '呼び方', '1.015')").run();
    db.prepare("INSERT INTO t_shukka (shukka_bi, shukka_no, keiyaku_cd) VALUES ('2026-12-01', 1, 'K001')").run();
  };

  const cases: Case[] = [
    {
      name: 'DEC (m_haigo.yoseki_warimashi)',
      insert: (v) =>
        void db.prepare("INSERT INTO m_haigo (haigo_no, yobikata, yoseki_warimashi) VALUES ('B1', 'x', ?)").run(v),
      ok: ['1.015', '0', '10', '007', '0.5'],
      ng: ['1.', '.5', '1.2.3', '', '-1', '+1', '1e3', '1,000', ' 1', '1 ', '１', '1\n'],
    },
    {
      name: 'YMD (t_shukka.shukka_bi)',
      insert: (v) => {
        db.prepare("INSERT INTO m_keiyaku (keiyaku_cd, sekosha_mei, genba_mei) VALUES ('K001', '施工者', '現場')").run();
        db.prepare("INSERT INTO t_shukka (shukka_bi, shukka_no, keiyaku_cd) VALUES (?, 1, 'K001')").run(v);
      },
      ok: ['2026-12-01', '2000-01-01', '2099-12-31', '2024-02-29'],
      ng: [
        '2026-02-30', '2026-04-31', '2023-02-29', '2026-13-01', '2026-02-32', '2026-00-10', '2026-12-00',
        '1999-12-31', '2100-01-01', '2026-1-01', '2026-12-1', '20261201', '2026/12/01', '',
      ],
    },
    {
      name: 'HM (t_yotei.kaishi_jikoku)',
      insert: (v) => {
        insertParents();
        db.prepare(
          "INSERT INTO t_yotei (shukka_bi, shukka_no, edaban, haigo_no, yotei_suryo, kaishi_jikoku) VALUES ('2026-12-01', 1, 1, 'A04163', '4.5', ?)",
        ).run(v);
      },
      ok: ['00:00', '08:30', '23:59'],
      ng: ['24:00', '23:60', '29:00', '8:30', '12:3', '1230', 'ab:cd', ''],
    },
    {
      name: 'CODE (m_keiyaku.keiyaku_cd)',
      insert: (v) =>
        void db.prepare("INSERT INTO m_keiyaku (keiyaku_cd, sekosha_mei, genba_mei) VALUES (?, '施工者', '現場')").run(v),
      ok: ['K001', 'K-001', '0123456789', 'A'],
      ng: ['k001', 'K 001', 'K_001', 'K.001', '01234567890', 'ＫＯ０１', '', 'K001\n'],
    },
  ];

  describe.each(cases)('$name', ({ insert, ok, ng }) => {
    it.each(ok)('受ける: %j', (value) => {
      expect(() => insert(value)).not.toThrow();
    });
    it.each(ng)('拒む: %j', (value) => {
      expect(() => insert(value)).toThrow('CHECK constraint failed');
    });
  });
});

describe('一意制約 (設計書 8 章 No.10。旧は当日の累計が DB で一意でなかった)', () => {
  beforeEach(() => {
    applySchema(db);
    db.prepare("INSERT INTO m_keiyaku (keiyaku_cd, sekosha_mei, genba_mei) VALUES ('K001', '施工者', '現場')").run();
    db.prepare("INSERT INTO m_haigo (haigo_no, yobikata, yoseki_warimashi) VALUES ('A00001', '普通', '1.015')").run();
    db.prepare("INSERT INTO m_bin (bin_no, zairyo_kbn, zairyo_mei, keiryo_keta, bin_kigo) VALUES (8, 1, 'セメント', 0, 'C1')").run();
    db.prepare("INSERT INTO t_shukka (shukka_bi, shukka_no, keiyaku_cd) VALUES ('2026-12-01', 1, 'K001')").run();
    db.prepare("INSERT INTO t_yotei (shukka_bi, shukka_no, edaban, haigo_no, yotei_suryo, kaishi_jikoku) VALUES ('2026-12-01', 1, 1, 'A00001', '10', '08:00')").run();
    const jisseki = db.prepare("INSERT INTO t_jisseki (shukka_bi, shukka_no, edaban, ruikei_daisu, tojitsu_ruikei_daisu, sha_ban, seizo_ryo, hatsu_jikoku) VALUES ('2026-12-01', 1, 1, ?, ?, '1', '2', '08:10')");
    jisseki.run(1, 1);
    db.prepare("INSERT INTO t_batch (shukka_bi, shukka_no, edaban, ruikei_daisu, batch_no, ruikei_batch_no, keiryo_jikoku, neri_ryo) VALUES ('2026-12-01', 1, 1, 1, 1, 1, '08:30', '2')").run();
  });

  it('同じ出荷日に、同じ当日伝票累計台数の伝票は入らない', () => {
    const insert = (ruikei: number, tojitsu: number) =>
      db.prepare("INSERT INTO t_jisseki (shukka_bi, shukka_no, edaban, ruikei_daisu, tojitsu_ruikei_daisu, sha_ban, seizo_ryo, hatsu_jikoku) VALUES ('2026-12-01', 1, 1, ?, ?, '1', '2', '08:10')").run(ruikei, tojitsu);

    expect(() => insert(2, 1)).toThrow('UNIQUE constraint failed');
    expect(() => insert(2, 2)).not.toThrow();
  });

  it('同じ出荷日に、同じ当日累計バッチ数のバッチは入らない', () => {
    const insert = (batchNo: number, ruikeiBatch: number) =>
      db.prepare("INSERT INTO t_batch (shukka_bi, shukka_no, edaban, ruikei_daisu, batch_no, ruikei_batch_no, keiryo_jikoku, neri_ryo) VALUES ('2026-12-01', 1, 1, 1, ?, ?, '08:40', '2')").run(batchNo, ruikeiBatch);

    expect(() => insert(2, 1)).toThrow('UNIQUE constraint failed');
    expect(() => insert(2, 2)).not.toThrow();
  });
});
