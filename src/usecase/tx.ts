// 書き込みの usecase の外枠 (設計書 4.1)。BEGIN IMMEDIATE で先に書き込みのロックを取り、最大 + 1 の読み取りから書き込みまでを 1 つのロックの中に入れる。
import type Database from 'better-sqlite3';
import { kinshi, type Kekka } from '../domain/kekka.ts';

export const RETRY_MESSAGE = 'ほかの処理と重なりました。もう一度登録してください。';

// ロック待ちが busy_timeout を超えた (BUSY)、または最後の守りの一意制約・主キー・外部キーが働いた。どちらも書き込みはロールバックされている
const CONTENTION = /^SQLITE_(BUSY|CONSTRAINT_(UNIQUE|PRIMARYKEY|FOREIGNKEY))/;

export function writeTx<T>(db: Database.Database, fn: () => Kekka<T>): Kekka<T> {
  try {
    return db.transaction(fn).immediate();
  } catch (error) {
    const code = error instanceof Error ? (error as { code?: unknown }).code : undefined;
    if (typeof code === 'string' && CONTENTION.test(code)) return kinshi(RETRY_MESSAGE);
    throw error;
  }
}
