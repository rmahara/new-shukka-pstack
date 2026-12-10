// 通しの確認 (設計書 9 章 P8)。app.request() で、移行した DB の写しに対して 1 本のシナリオを通す。
//   既定: 小さな架空の旧 DB (test/migrate/legacy-fixture.ts) を移行した DB
//   LEGACY_SHUKKA_DB を渡したとき: 実サンプル DB (legacy-shukka/publish/shukka.db) を移行した DB の写し (旧 DB は読むだけ)
// 実サーバーに対する同じシナリオは test/e2e/real-server.ts (npm run test:e2e)。
import Database from 'better-sqlite3';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openExistingDb } from '../../src/db/connection.ts';
import { createUser } from '../../src/usecase/auth.ts';
import { createApp } from '../../src/web/app.ts';
import { migrateLegacyFile } from '../../tools/migrate-legacy.ts';
import { buildLegacyFixture } from '../migrate/legacy-fixture.ts';
import { Browser } from './browser.ts';
import { runScenario, sequentialStep, type ScenarioContext } from './scenario.ts';

const ORIGIN = 'http://localhost';
// テスト専用のパスワードと秘密の値 (運用の値ではない)
const ADMIN = { loginId: 'e2e-admin', password: 'e2e-only-password-admin' };
const IPPAN = { loginId: 'e2e-ippan', password: 'e2e-only-password-ippan' };
const LOCK = { loginId: 'e2e-lock', password: 'e2e-only-password-lock' };
const SECRET = 'e2e-only-secret-0123456789abcdef0123456789';

async function newWorld(legacyFile: string, work: string): Promise<{ db: Database.Database; ctx: Omit<ScenarioContext, 'existingDay'> }> {
  const newPath = path.join(work, 'new.db');
  migrateLegacyFile(legacyFile, newPath);
  const db = openExistingDb(newPath);
  for (const [who, role] of [[ADMIN, 'kanri'], [IPPAN, 'ippan'], [LOCK, 'ippan']] as const) {
    const made = await createUser(db, { loginId: who.loginId, shimei: who.loginId, role, password: who.password });
    if (!made.ok) throw new Error(`利用者を作れません: ${who.loginId}`);
  }
  const app = createApp({ db, sessionSecret: SECRET });
  const browser = (): Browser => new Browser((p, init) => Promise.resolve(app.request(`${ORIGIN}${p}`, init)), ORIGIN);
  return { db, ctx: { browser, db, admin: ADMIN, ippan: IPPAN, lockUser: LOCK, freshDay: '2026-12-20' } };
}

describe('通しの確認: 小さな架空の旧 DB を移行した DB', () => {
  let work: string;
  let db: Database.Database;
  let ctx: Omit<ScenarioContext, 'existingDay'>;
  beforeAll(async () => {
    work = mkdtempSync(path.join(tmpdir(), 'e2e-fixture-'));
    const legacyFile = path.join(work, 'legacy.db');
    writeFileSync(legacyFile, buildLegacyFixture().serialize());
    ({ db, ctx } = await newWorld(legacyFile, work));
  });
  afterAll(() => {
    db.close();
    rmSync(work, { recursive: true, force: true });
  });

  it('ログイン → マスタ → 予定 → 実績 → 動荷重 → 帳票の PDF → 削除の連動 → 権限 → ログアウトが 1 本で通る', async () => {
    await runScenario({ ...ctx, existingDay: '2026-12-02' }, sequentialStep());
    expect(true).toBe(true);
  });
});

const configured = process.env['LEGACY_SHUKKA_DB'];
const sample = configured === undefined ? undefined : path.resolve(configured);

describe.skipIf(sample === undefined || !existsSync(sample))('通しの確認: 実サンプル DB を移行した DB の写し (LEGACY_SHUKKA_DB)', () => {
  let work: string;
  let db: Database.Database;
  let ctx: Omit<ScenarioContext, 'existingDay'>;
  beforeAll(async () => {
    work = mkdtempSync(path.join(tmpdir(), 'e2e-sample-'));
    ({ db, ctx } = await newWorld(sample ?? '', work));
  });
  afterAll(() => {
    db.close();
    rmSync(work, { recursive: true, force: true });
  });

  it('サンプルの出荷日 2026-12-07 の続きから、同じシナリオが通る', async () => {
    await runScenario({ ...ctx, existingDay: '2026-12-07' }, sequentialStep());
    expect(true).toBe(true);
  });
});
