// 設計書 9 章 P6 の並行実行テスト。2 つの別プロセスが同じ出荷日にバッチを登録し、当日累計バッチ数とバッチ数が重ならず、欠けない。
// 番号は利用者が入れる値 (設計書 4.2) なので、子プロセスは画面と同じに、目安 (最大 + 1) を読んで登録し、重なりで止められたら読み直して入れ直す。
// 止められるのは「番号が重なった」誤りだけで、ロック待ちの超過や制約違反の失敗 (usecase の RETRY_MESSAGE) は 1 件もない。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { makeDbFile, removeDir, runTwoProcesses } from './harness.ts';

let dir: string;
let file: string;
let db: Database.Database;
beforeEach(() => {
  ({ dir, file, db } = makeDbFile());
  db.prepare("INSERT INTO m_bin (bin_no, zairyo_kbn, zairyo_mei, keiryo_keta, shiyo, bin_kigo) VALUES (1, 1, 'セメント', 0, 1, 'C1')").run();
  // 予定 001-01 と 002-01 に、伝票を 2 つずつ (001-01-01、001-01-02、002-01-01、002-01-02)
  for (const [no, keiyaku] of [[1, 'K01'], [2, 'K02']] as const) {
    db.prepare("INSERT INTO t_shukka (shukka_bi, shukka_no, keiyaku_cd) VALUES ('2026-12-01', ?, ?)").run(no, keiyaku);
    db.prepare("INSERT INTO t_yotei (shukka_bi, shukka_no, edaban, haigo_no, yotei_suryo, kaishi_jikoku) VALUES ('2026-12-01', ?, 1, 'H01', '10', '08:00')").run(no);
    for (const daisu of [1, 2]) {
      db.prepare(
        "INSERT INTO t_jisseki (shukka_bi, shukka_no, edaban, ruikei_daisu, tojitsu_ruikei_daisu, sha_ban, seizo_ryo, hatsu_jikoku) VALUES ('2026-12-01', ?, 1, ?, ?, '1234', '1.5', '08:10')",
      ).run(no, daisu, (no - 1) * 2 + daisu);
    }
  }
});
afterEach(() => {
  db.close();
  removeDir(dir);
});

const rows = <T>(sql: string): T[] => db.prepare(sql).all() as T[];
const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i + 1);
const TIMEOUT_MS = 60_000;
const retriesOf = (outcomes: readonly { readonly retries?: number }[]): number => outcomes.reduce((sum, o) => sum + (o.retries ?? 0), 0);

describe('動荷重の採番の並行実行 (別プロセス 2 つ、設計書 4.2、9 章 P6)', () => {
  it('別々の伝票に 100 件ずつ同時に登録しても、当日累計バッチ数は 1〜200 で重ならず、欠けない。伝票ごとのバッチ数も 1〜50 で欠けない', async () => {
    const [a, b] = await runTwoProcesses(file, 'batch-day');

    const all = [...a, ...b];
    expect(all.filter((o) => !o.ok), '重なりの誤り以外の失敗は 1 件もない').toEqual([]);
    expect(all).toHaveLength(200);
    expect(rows<{ r: number }>('SELECT ruikei_batch_no AS r FROM t_batch ORDER BY r').map((x) => x.r)).toEqual(range(200));
    for (const [no, daisu] of [[1, 1], [1, 2], [2, 1], [2, 2]]) {
      const sql = `SELECT batch_no AS n FROM t_batch WHERE shukka_no = ${no} AND ruikei_daisu = ${daisu} ORDER BY n`;
      expect(rows<{ n: number }>(sql).map((x) => x.n), `伝票 00${no}-01-0${daisu}`).toEqual(range(50));
    }
    // 見出しと明細が 1 対 1 に揃っている (登録の途中で別のプロセスに割り込まれて、見出しだけ、明細だけが残ることがない)
    expect(rows<{ c: number }>('SELECT COUNT(*) AS c FROM t_batch_meisai')[0]?.c).toBe(200);
    expect(rows<{ c: number }>('SELECT COUNT(*) AS c FROM t_batch b WHERE NOT EXISTS (SELECT 1 FROM t_batch_meisai d WHERE d.shukka_bi = b.shukka_bi AND d.shukka_no = b.shukka_no AND d.edaban = b.edaban AND d.ruikei_daisu = b.ruikei_daisu AND d.batch_no = b.batch_no)')[0]?.c).toBe(0);
    // 本当に取り合いになった (取り合いがなければ、このテストは何も確かめていない)
    expect(retriesOf(all), '重なりで止められて入れ直した回数').toBeGreaterThan(0);
  }, TIMEOUT_MS);

  it('同じ 1 つの伝票に 49 件ずつ同時に登録しても、バッチ数と当日累計バッチ数が 1〜98 で重ならず、欠けない', async () => {
    const [a, b] = await runTwoProcesses(file, 'batch-same');

    const all = [...a, ...b];
    expect(all.filter((o) => !o.ok)).toEqual([]);
    expect(all).toHaveLength(98);
    expect(rows<{ n: number }>('SELECT batch_no AS n FROM t_batch ORDER BY n').map((x) => x.n)).toEqual(range(98));
    expect(rows<{ r: number }>('SELECT ruikei_batch_no AS r FROM t_batch ORDER BY r').map((x) => x.r)).toEqual(range(98));
    expect(retriesOf(all)).toBeGreaterThan(0);
  }, TIMEOUT_MS);
});
