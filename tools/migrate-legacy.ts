// 旧 DB (legacy-shukka の shukka.db) から新 DB を作る (設計書 2.6、9 章 P3)。
//   node tools/migrate-legacy.ts <旧 DB> <新 DB のファイル>
// 旧 DB は読み取り専用で開く。新 DB は 1 つのトランザクションで書き、途中で失敗すれば何も残らない。
// 新 DB のファイルがすでにあれば書かずに止まる (移行の後に入った実データを消さないため)。
import Database from 'better-sqlite3';
import { existsSync, renameSync, rmSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { applySchema, SCHEMA_VERSION } from '../src/db/apply-schema.ts';
import { openDb } from '../src/db/connection.ts';
import { convertBatch } from './migrate-legacy/convert-batch.ts';
import { convertMaster } from './migrate-legacy/convert-master.ts';
import { convertTorihiki } from './migrate-legacy/convert-torihiki.ts';
import { Problems } from './migrate-legacy/fields.ts';
import { readLegacy, type LegacyData } from './migrate-legacy/read.ts';
import {
  LegacyFormatError, MigrationBlockedError, TargetExistsError, TargetNotEmptyError,
  type MigrationReport, type NewData, type TableCount,
} from './migrate-legacy/types.ts';
import { NEW_TABLES, writeAll } from './migrate-legacy/write.ts';

export { LegacyFormatError, MigrationBlockedError, TargetExistsError, TargetNotEmptyError };
export type { CheckKind, MigrationReport, Problem, TableCount } from './migrate-legacy/types.ts';

type Converted = { readonly data: NewData; readonly report: Omit<MigrationReport, 'counts'> };

/** 旧の行を新の行にする。1 件でも問題があれば MigrationBlockedError (新 DB には触れない) */
function convertAll(legacy: LegacyData): Converted {
  const problems = new Problems();
  const master = convertMaster(legacy, problems);
  const torihiki = convertTorihiki(legacy, master, problems);
  const batch = convertBatch(legacy, master, torihiki.jissekiKeyRaws, problems);
  if (problems.count > 0 || master.settei === null) throw new MigrationBlockedError(problems.list);
  return {
    data: {
      keiyaku: master.keiyaku, haigo: master.haigo, bin: master.bin, haigoTanni: master.haigoTanni, settei: master.settei,
      shukka: torihiki.shukka, yotei: torihiki.yotei, yoteiShiji: torihiki.yoteiShiji, jisseki: torihiki.jisseki,
      batch: batch.batch, batchMeisai: batch.batchMeisai,
    },
    report: {
      shijiNullSkipped: torihiki.shijiNullSkipped,
      batchValuesMerged: batch.valuesMerged,
      batchKeiryoJikokuNull: batch.keiryoJikokuNull,
      setteiDefaulted: master.setteiDefaulted,
      setteiUnknownKeys: master.setteiUnknownKeys,
      leftovers: legacy.leftovers,
    },
  };
}

const countOf = (db: Database.Database, sql: string): number => (db.prepare(sql).get() as { c: number }).c;

/** 新 DB は、スキーマを流した空の DB だけを受ける */
function assertTargetReady(target: Database.Database): void {
  const version = target.pragma('user_version', { simple: true });
  if (version !== SCHEMA_VERSION) {
    throw new Error(`新 DB にスキーマ (版 ${SCHEMA_VERSION}) がありません (版 ${String(version)})。applySchema を流した空の DB を渡してください`);
  }
  const filled = NEW_TABLES.filter((t) => countOf(target, `SELECT COUNT(*) AS c FROM ${t}`) > 0);
  if (filled.length > 0) throw new TargetNotEmptyError(filled);
}

type CountPair = TableCount & { readonly mustMatch: boolean };

/** 旧の件数 (旧 DB を数えた SQL) と、新の件数 (新 DB を数えた SQL)。設計書 9 章 P3 の「表ごとの件数が旧と合う」 */
function countTables(legacy: Database.Database, target: Database.Database): CountPair[] {
  const pair = (legacyName: string, legacySql: string, migrated: string, mustMatch = true): CountPair => ({
    legacy: legacyName, legacyCount: countOf(legacy, legacySql), migrated, migratedCount: countOf(target, `SELECT COUNT(*) AS c FROM ${migrated}`), mustMatch,
  });
  const batchKey = 'SHUKKA_BI, SHUKKA_NO, EDABAN, RUIKEI_DAISU, BATCH_NO';
  return [
    pair('M_KEIYAKU', 'SELECT COUNT(*) AS c FROM M_KEIYAKU', 'm_keiyaku'),
    pair('M_HAIGO', 'SELECT COUNT(*) AS c FROM M_HAIGO', 'm_haigo'),
    pair('M_BIN', 'SELECT COUNT(*) AS c FROM M_BIN', 'm_bin'),
    pair('M_HAIGO_TANNI', 'SELECT COUNT(*) AS c FROM M_HAIGO_TANNI', 'm_haigo_tanni'),
    pair('M_SETTEI (キー)', 'SELECT COUNT(*) AS c FROM M_SETTEI', 'm_settei', false),
    pair('T_YOTEI (出荷日 + 出荷No)', 'SELECT COUNT(*) AS c FROM (SELECT DISTINCT SHUKKA_BI, SHUKKA_NO FROM T_YOTEI)', 't_shukka'),
    pair('T_YOTEI', 'SELECT COUNT(*) AS c FROM T_YOTEI', 't_yotei'),
    pair("T_YOTEI_SHIJI (SHIJI_RYO が空でない行)", "SELECT COUNT(*) AS c FROM T_YOTEI_SHIJI WHERE SHIJI_RYO IS NOT NULL AND SHIJI_RYO <> ''", 't_yotei_shiji'),
    pair('T_JISSEKI', 'SELECT COUNT(*) AS c FROM T_JISSEKI', 't_jisseki'),
    pair('T_DOKAJU (バッチ)', `SELECT COUNT(*) AS c FROM (SELECT DISTINCT ${batchKey} FROM T_DOKAJU)`, 't_batch'),
    pair('T_DOKAJU (行)', 'SELECT COUNT(*) AS c FROM T_DOKAJU', 't_batch_meisai'),
  ];
}

/**
 * 旧 DB の中身を、スキーマを流した空の新 DB に写す。旧 DB は SELECT だけ。
 * 事前検査 (設計書 2.6) で問題が見つかれば MigrationBlockedError で止まり、新 DB には何も書かない。
 * 書き込みは 1 つのトランザクション。書いた後に、外部キー、integrity_check、表ごとの件数を確かめ、
 * 1 つでも合わなければ巻き戻す。
 */
export function migrateLegacy(legacy: Database.Database, target: Database.Database): MigrationReport {
  assertTargetReady(target);
  const { data, report } = convertAll(readLegacy(legacy));
  const counts = target.transaction((): readonly CountPair[] => {
    writeAll(target, data);
    const violations = target.pragma('foreign_key_check') as unknown[];
    if (violations.length > 0) throw new Error(`外部キーの違反が ${violations.length} 件あります。移行の誤りです`);
    const integrity = target.pragma('integrity_check', { simple: true });
    if (integrity !== 'ok') throw new Error(`integrity_check が ok ではありません: ${String(integrity)}`);
    const written = countTables(legacy, target);
    const mismatched = written.filter((c) => c.mustMatch && c.legacyCount !== c.migratedCount);
    if (mismatched.length > 0) {
      throw new Error(`件数が旧と合いません: ${mismatched.map((c) => `${c.legacy} ${c.legacyCount} → ${c.migrated} ${c.migratedCount}`).join(', ')}`);
    }
    return written;
  }).immediate();
  return { counts: counts.map(({ legacy: l, legacyCount, migrated, migratedCount }) => ({ legacy: l, legacyCount, migrated, migratedCount })), ...report };
}

const removeFileAndSidecars = (path: string): void => {
  for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(path + suffix, { force: true });
};

/**
 * ファイルから ファイルへ移行する。新 DB は横の作業ファイルに作り、全部通ってから名前を付け替える。
 * 途中で失敗しても、新 DB のファイルは現れない。新 DB のファイルがすでにあれば何もせず止まる。
 */
export function migrateLegacyFile(legacyPath: string, newPath: string): MigrationReport {
  if (existsSync(newPath)) throw new TargetExistsError(newPath);
  const workPath = `${newPath}.migrating`;
  removeFileAndSidecars(workPath); // 前の実行が途中で落ちた残り
  const legacy = new Database(legacyPath, { readonly: true, fileMustExist: true });
  let target: Database.Database | null = null;
  try {
    target = openDb(workPath);
    applySchema(target);
    const report = migrateLegacy(legacy, target);
    target.close(); // WAL を畳んで、1 つのファイルにする
    target = null;
    renameSync(workPath, newPath);
    return report;
  } catch (error) {
    target?.close();
    removeFileAndSidecars(workPath);
    throw error;
  } finally {
    legacy.close();
  }
}

export function formatReport(report: MigrationReport): string {
  const lines = [
    '移行しました。件数 (旧 → 新):',
    ...report.counts.map((c) => `  ${c.legacy} ${c.legacyCount} → ${c.migrated} ${c.migratedCount}`),
    `移さなかった出荷指示配合値 (SHIJI_RYO が空): ${report.shijiNullSkipped} 行`,
    `値が行ごとに違い、読み方 (01 R-D15) で 1 つにしたバッチ: ${report.batchValuesMerged} 個`,
    `計量時刻が空で、NULL にしたバッチ: ${report.batchKeiryoJikokuNull} 個`,
    `旧の既定値で埋めた設定のキー: ${report.setteiDefaulted.length === 0 ? 'なし' : report.setteiDefaulted.join(', ')}`,
    `移さなかった設定のキー: ${report.setteiUnknownKeys.length === 0 ? 'なし' : report.setteiUnknownKeys.join(', ')}`,
    `移さない旧の表: ${report.leftovers.length === 0 ? 'なし' : report.leftovers.map((l) => `${l.table} (${l.rows} 行)`).join(', ')}`,
  ];
  return lines.join('\n');
}

const USAGE = '使い方: node tools/migrate-legacy.ts <旧 DB のファイル> <作る新 DB のファイル>\n';

/** 終了コード。0 は成功、1 は事前検査で止めた、2 はそれ以外 */
function main(args: readonly string[]): number {
  const [legacyPath, newPath] = args;
  if (args.length !== 2 || legacyPath === undefined || newPath === undefined) {
    process.stderr.write(USAGE);
    return 2;
  }
  try {
    process.stdout.write(`${formatReport(migrateLegacyFile(legacyPath, newPath))}\n`);
    return 0;
  } catch (error) {
    if (error instanceof MigrationBlockedError) {
      process.stderr.write(`${error.message}\n`);
      return 1;
    }
    // 手順の誤り (新 DB がすでにある、空でない、旧 DB の形が違う) は、利用者向けの文だけを出す。想定外の失敗はスタックも出す
    const expected = error instanceof TargetExistsError || error instanceof TargetNotEmptyError || error instanceof LegacyFormatError;
    process.stderr.write(`${error instanceof Error ? (expected ? error.message : (error.stack ?? error.message)) : String(error)}\n`);
    return 2;
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
