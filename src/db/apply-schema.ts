import type Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';

/** schema.sql の版。表を足すときは、この値を上げて差分を流す処理を足す。 */
export const SCHEMA_VERSION = 1;

const schemaSql = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');

/**
 * 空の DB に schema.sql を流す。同じ版の DB には何もしない。
 * 知らない版の DB は壊さないために止める。
 */
export function applySchema(db: Database.Database): void {
  const current = db.pragma('user_version', { simple: true });
  if (current === SCHEMA_VERSION) return;
  if (current !== 0) {
    throw new Error(`スキーマの版 ${String(current)} は、このプログラムの版 ${SCHEMA_VERSION} と合いません`);
  }
  db.transaction(() => {
    db.exec(schemaSql);
    db.pragma(`user_version = ${SCHEMA_VERSION}`);
  })();
}
