import Database from 'better-sqlite3';

/** 接続を開くたびに、設計書 2.3 節の PRAGMA を流す。 */
export function openDb(file: string): Database.Database {
  const db = new Database(file);
  db.pragma('foreign_keys = ON');
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = FULL'); // 品質記録なので、電源断で最後のトランザクションを失わない側を選ぶ
  db.pragma('busy_timeout = 5000');
  return db;
}
