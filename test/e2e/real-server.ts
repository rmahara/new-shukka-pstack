// 実サーバーに対する通しの確認 (設計書 9 章 P8)。README の手順 (移行 → 利用者の追加 → 起動) をコマンドとして走らせ、起動したサーバーへ HTTP でシナリオを通す。
//   npm run test:e2e                                  小さな架空の旧 DB を移行して通す
//   LEGACY_SHUKKA_DB=<旧 DB> npm run test:e2e        実サンプル DB の写しで通す (旧 DB は読むだけ)
// 作るもの (DB、サーバーのログ) は一時フォルダに置き、終わると消す。リポジトリには何も残さない。
import Database from 'better-sqlite3';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildLegacyFixture } from '../migrate/legacy-fixture.ts';
import { Browser } from './browser.ts';
import { runScenario, sequentialStep } from './scenario.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
// テスト専用のパスワードと秘密の値 (運用の値ではない)
const USERS = [
  { loginId: 'e2e-admin', role: 'kanri', password: 'e2e-only-password-admin' },
  { loginId: 'e2e-ippan', role: 'ippan', password: 'e2e-only-password-ippan' },
  { loginId: 'e2e-lock', role: 'ippan', password: 'e2e-only-password-lock' },
] as const;
const SECRET = 'e2e-only-secret-0123456789abcdef0123456789';

/** node でこのリポジトリのスクリプトを走らせる (README の npm run と同じコマンド)。失敗したら出力ごと投げる */
function run(script: string, args: readonly string[], env: Record<string, string> = {}): string {
  const r = spawnSync(process.execPath, [path.join(ROOT, script), ...args], { cwd: ROOT, env: { ...process.env, ...env }, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${script} が終了コード ${String(r.status)} で止まりました\n${r.stdout}\n${r.stderr}`);
  return r.stdout;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => (typeof address === 'object' && address !== null ? resolve(address.port) : reject(new Error('ポートが取れません'))));
    });
  });
}

function startServer(dbFile: string, port: number): Promise<ChildProcess> {
  const child = spawn(process.execPath, [path.join(ROOT, 'src/web/server.ts'), dbFile], {
    cwd: ROOT, env: { ...process.env, PORT: String(port), SHUKKA_SESSION_SECRET: SECRET }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((resolve, reject) => {
    let log = '';
    const timer = setTimeout(() => reject(new Error(`サーバーが 15 秒以内に起動しません\n${log}`)), 15_000);
    child.stdout.on('data', (d: Buffer) => {
      log += d.toString();
      if (log.includes('起動しました')) {
        clearTimeout(timer);
        resolve(child);
      }
    });
    child.stderr.on('data', (d: Buffer) => { log += d.toString(); });
    child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`サーバーが終了コード ${String(code)} で止まりました\n${log}`)); });
  });
}

async function main(): Promise<void> {
  const work = mkdtempSync(path.join(tmpdir(), 'e2e-real-'));
  let server: ChildProcess | null = null;
  let db: Database.Database | null = null;
  try {
    const configured = process.env['LEGACY_SHUKKA_DB'];
    const sample = configured === undefined || configured === '' ? null : path.resolve(configured);
    if (sample !== null && !existsSync(sample)) throw new Error(`LEGACY_SHUKKA_DB が見つかりません: ${sample}`);
    let legacyFile = sample;
    if (legacyFile === null) {
      legacyFile = path.join(work, 'legacy.db');
      writeFileSync(legacyFile, buildLegacyFixture().serialize());
    }
    const dbFile = path.join(work, 'new.db');

    process.stdout.write(`旧 DB: ${sample === null ? '小さな架空の旧 DB' : sample}\n`);
    process.stdout.write(`${run('tools/migrate-legacy.ts', [legacyFile, dbFile]).split('\n').slice(0, 3).join('\n')}\n  ...\n`);
    for (const u of USERS) run('tools/add-user.ts', [dbFile, u.loginId, u.role, u.loginId], { SHUKKA_USER_PASSWORD: u.password });

    const port = await freePort();
    server = await startServer(dbFile, port);
    const origin = `http://127.0.0.1:${port}`;
    process.stdout.write(`サーバー起動: ${origin}\n`);

    db = new Database(dbFile, { readonly: true });
    const browser = (): Browser => new Browser((p, init) => fetch(`${origin}${p}`, init), origin);
    const [admin, ippan, lockUser] = USERS.map((u) => ({ loginId: u.loginId, password: u.password }));
    if (admin === undefined || ippan === undefined || lockUser === undefined) throw new Error('利用者');
    const step = sequentialStep((title) => process.stdout.write(`  OK ${title}\n`));
    await runScenario({ browser, db, admin, ippan, lockUser, existingDay: sample === null ? '2026-12-02' : '2026-12-07', freshDay: '2026-12-20' }, step);
    process.stdout.write('通しの確認: すべて通りました\n');
  } finally {
    db?.close();
    server?.kill();
    await new Promise((r) => setTimeout(r, 300)); // Windows でファイルを離すのを待つ
    rmSync(work, { recursive: true, force: true });
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
  process.exitCode = 1;
});
