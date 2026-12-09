// 設計書 9 章 P5 の完了条件: 2 つのプロセスから同じ出荷日に予定と伝票を 100 件ずつ同時に登録し、出荷No・枝番・当日伝票累計台数が重ならない。
// better-sqlite3 は同期なので、1 つのプロセスの中では競合が起きない。競合は別プロセスでだけ起きるので、本物の子プロセスを 2 つ走らせる。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { makeDbFile, removeDir, runTwoProcesses } from './harness.ts';

let dir: string;
let file: string;
let db: Database.Database;
beforeEach(() => {
  ({ dir, file, db } = makeDbFile());
});
afterEach(() => {
  db.close();
  removeDir(dir);
});

const rows = <T>(sql: string): T[] => db.prepare(sql).all() as T[];
const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i + 1);
const TIMEOUT_MS = 60_000;

describe('採番の並行実行 (別プロセス 2 つ、設計書 4 章)', () => {
  it('同じ日・同じ 20 契約に予定を 100 件ずつ、伝票も 100 件ずつ同時に登録しても、出荷No・枝番・当日伝票累計台数が重ならず、欠けない', async () => {
    const [a, b] = await runTwoProcesses(file, 'mixed');

    const failed = [...a, ...b].filter((o) => !o.ok);
    expect(failed, '1 件も失敗しない (ロック待ちは busy_timeout の中で終わる)').toEqual([]);
    expect([...a, ...b].filter((o) => o.op === 'yotei')).toHaveLength(200);
    expect([...a, ...b].filter((o) => o.op === 'jisseki')).toHaveLength(200);

    // 出荷No は 20 契約に 1〜20 が 1 つずつ
    expect(rows<{ shukka_no: number }>('SELECT shukka_no FROM t_shukka ORDER BY shukka_no').map((r) => r.shukka_no)).toEqual(range(20));
    // 枝番は出荷No ごとに 1〜10 が 1 つずつ (200 件 = 20 契約 × 10 配合)
    const eda = rows<{ shukka_no: number; edabans: string }>('SELECT shukka_no, group_concat(edaban) AS edabans FROM (SELECT * FROM t_yotei ORDER BY edaban) GROUP BY shukka_no ORDER BY shukka_no');
    expect(eda).toHaveLength(20);
    for (const r of eda) expect(r.edabans, `出荷No ${r.shukka_no}`).toBe(range(10).join(','));
    // 当日伝票累計台数は 1〜200 が 1 つずつ
    expect(rows<{ t: number }>('SELECT tojitsu_ruikei_daisu AS t FROM t_jisseki ORDER BY t').map((r) => r.t)).toEqual(range(200));
    // 伝票は 1 つの予定に 1 件ずつ (累計台数はすべて 1)
    expect(rows<{ c: number }>('SELECT COUNT(*) AS c FROM t_jisseki WHERE ruikei_daisu <> 1')[0]?.c).toBe(0);
  }, TIMEOUT_MS);

  it('同じ日・同じ契約・同じ配合の予定を 2 つのプロセスが同時に登録すると、勝つのは 1 つだけで、もう 1 つは重複の誤りになる', async () => {
    const [a, b] = await runTwoProcesses(file, 'same-combo');

    const all = [...a, ...b];
    expect(all).toHaveLength(40);
    expect(all.filter((o) => o.ok)).toHaveLength(20);
    for (const o of all.filter((x) => !x.ok)) expect(o.error).toContain('同じ契約・配合の出荷予定'); // ロック待ちや制約違反の失敗ではなく、検査で止まる
    expect(rows<{ shukka_no: number }>('SELECT shukka_no FROM t_yotei ORDER BY shukka_no').map((r) => r.shukka_no)).toEqual(range(20));
  }, TIMEOUT_MS);

  it('同じ 1 つの予定に 2 つのプロセスが伝票を 100 件ずつ足すと、伝票No (累計台数) と当日伝票累計台数が 1〜200 で重ならず、欠けない', async () => {
    db.prepare("INSERT INTO t_shukka (shukka_bi, shukka_no, keiyaku_cd) VALUES ('2026-12-01', 1, 'K01')").run();
    db.prepare("INSERT INTO t_yotei (shukka_bi, shukka_no, edaban, haigo_no, yotei_suryo, kaishi_jikoku) VALUES ('2026-12-01', 1, 1, 'H01', '10', '08:00')").run();

    const [a, b] = await runTwoProcesses(file, 'same-yotei');

    expect([...a, ...b].filter((o) => !o.ok)).toEqual([]);
    expect(rows<{ r: number }>('SELECT ruikei_daisu AS r FROM t_jisseki ORDER BY r').map((x) => x.r)).toEqual(range(200));
    expect(rows<{ t: number }>('SELECT tojitsu_ruikei_daisu AS t FROM t_jisseki ORDER BY t').map((x) => x.t)).toEqual(range(200));
  }, TIMEOUT_MS);
});
