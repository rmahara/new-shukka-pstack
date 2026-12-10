// ブラウザーの動作テストの道具。実サーバーを、旧 DB を移した一時の DB で起動し、この PC の Edge か Chrome (playwright-core。ダウンロードはしない) を起動する。
// 一時の DB とログインのパスワード (都度乱数) は、stop() で消える。
import { serve } from '@hono/node-server';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { openExistingDb } from '../../src/db/connection.ts';
import { createUser } from '../../src/usecase/auth.ts';
import { createApp } from '../../src/web/app.ts';
import { migrateLegacyFile } from '../../tools/migrate-legacy.ts';

const CHANNELS = ['msedge', 'chrome'] as const;
const DEFAULT_LEGACY = '../legacy-shukka/publish/shukka.db';

/** 移行元の旧 DB のパス (環境変数 LEGACY_SHUKKA_DB、なければ既定の置き場所)。なければ null */
export function legacyDbPath(): string | null {
  const file = path.resolve(process.env['LEGACY_SHUKKA_DB'] ?? DEFAULT_LEGACY);
  return existsSync(file) ? file : null;
}

/** Edge か Chrome を起動する。どちらもなければ null (テストは飛ばす) */
export async function launchBrowser(): Promise<Browser | null> {
  for (const channel of CHANNELS) {
    try {
      return await chromium.launch({ channel });
    } catch {
      // 次の候補へ
    }
  }
  return null;
}

export type SampleApp = {
  readonly origin: string;
  readonly loginId: string;
  readonly password: string;
  stop(): void;
};

/** 旧 DB を一時の DB に移し、管理者を 1 人作って、実サーバーを空きポートで起動する */
export async function startSampleApp(legacy: string): Promise<SampleApp> {
  const work = mkdtempSync(path.join(tmpdir(), 'shukka-browser-'));
  const dbFile = path.join(work, 'browser.db');
  migrateLegacyFile(legacy, dbFile);
  const db = openExistingDb(dbFile);
  const loginId = 'kbd-admin';
  const password = randomBytes(15).toString('base64url');
  const created = await createUser(db, { loginId, shimei: '管理者 太郎', role: 'kanri', password });
  if (!created.ok) throw new Error('利用者を作れませんでした');
  const server = serve({ fetch: createApp({ db, sessionSecret: randomBytes(32).toString('hex') }).fetch, port: 0, hostname: '127.0.0.1' });
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  const origin = `http://127.0.0.1:${typeof address === 'object' && address !== null ? address.port : 0}`;
  return {
    origin, loginId, password,
    stop: () => {
      server.close();
      db.close();
      rmSync(work, { recursive: true, force: true });
    },
  };
}

export async function login(page: Page, app: SampleApp): Promise<void> {
  await page.goto(`${app.origin}/login`);
  await page.fill('input[name=login_id]', app.loginId);
  await page.fill('input[name=password]', app.password);
  await Promise.all([page.waitForURL((url) => url.pathname !== '/login'), page.click('button[type=submit]')]);
}
