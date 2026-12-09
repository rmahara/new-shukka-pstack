// 楽観ロック (設計書 7.3)。更新と削除は WHERE <キー> AND version = ? で書き、0 件だったときにこの関数で理由を決める。
import type Database from 'better-sqlite3';
import { kyogo, nai, type Kekka } from '../domain/kekka.ts';

/** キーだけでもう一度読み、行がなければ nai (ほかの人が削除した)、あれば kyogo (ほかの人が先に更新した)。table と where は定数だけを渡す */
export function whyUnchanged(db: Database.Database, table: string, where: string, ...keyParams: readonly (string | number)[]): Kekka<never> {
  const found = db.prepare(`SELECT 1 FROM ${table} WHERE ${where}`).get(...keyParams);
  return found === undefined ? nai : kyogo;
}

export const count = (db: Database.Database, sql: string, ...params: readonly (string | number)[]): number =>
  (db.prepare(sql).get(...params) as { c: number }).c;
