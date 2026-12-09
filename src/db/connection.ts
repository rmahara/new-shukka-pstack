import Database from 'better-sqlite3';
import { existsSync } from 'node:fs';
import { SCHEMA_VERSION } from './apply-schema.ts';

/** 接続を開くたびに、設計書 2.3 節の PRAGMA を流す。 */
export function openDb(file: string): Database.Database {
  const db = new Database(file);
  db.pragma('foreign_keys = ON');
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = FULL'); // 品質記録なので、電源断で最後のトランザクションを失わない側を選ぶ
  db.pragma('busy_timeout = 5000');
  return db;
}

/** すでにある DB を開く。ファイルがなければ作らずに止める (空の DB を黙って作らない)。スキーマの版が合わなくても止める */
export function openExistingDb(file: string): Database.Database {
  if (!existsSync(file)) throw new Error(`DB のファイルがありません: ${file}。tools/init-db.ts か npm run migrate で作ってください`);
  const db = openDb(file);
  const version = db.pragma('user_version', { simple: true });
  if (version !== SCHEMA_VERSION) {
    db.close();
    throw new Error(`スキーマの版 ${String(version)} は、このプログラムの版 ${SCHEMA_VERSION} と合いません`);
  }
  return db;
}
