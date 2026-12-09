// 並行実行テストの道具。一時フォルダに DB のファイルを作り、worker.ts を別プロセスで 2 つ同時に走らせる。
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { applySchema } from '../../src/db/apply-schema.ts';
import { openDb } from '../../src/db/connection.ts';
import { ensureSettei } from '../../src/usecase/settei.ts';
import type { Outcome } from './worker.ts';

const WORKER = path.resolve(import.meta.dirname, 'worker.ts');
/** 2 つの子プロセスの起動に余裕を見て、この時間あとに同時に始める */
const START_DELAY_MS = 1500;

export type Scene = 'mixed' | 'same-combo' | 'same-yotei' | 'batch-day' | 'batch-same';

/** 契約 K01〜K20、配合 H01〜H10 のマスタを入れた DB のファイル (一時フォルダ) */
export function makeDbFile(): { readonly file: string; readonly dir: string; readonly db: Database.Database } {
  const dir = mkdtempSync(path.join(tmpdir(), 'shukka-concurrency-'));
  const file = path.join(dir, 'test.db');
  const db = openDb(file);
  applySchema(db);
  ensureSettei(db);
  for (let i = 1; i <= 20; i++) db.prepare("INSERT INTO m_keiyaku (keiyaku_cd, sekosha_mei, genba_mei) VALUES (?, '架空建設', ?)").run(`K${String(i).padStart(2, '0')}`, `現場${i}`);
  for (let i = 1; i <= 10; i++) db.prepare("INSERT INTO m_haigo (haigo_no, yobikata, yoseki_warimashi) VALUES (?, '普通', '1.015')").run(`H${String(i).padStart(2, '0')}`);
  return { file, dir, db };
}

export const removeDir = (dir: string): void => rmSync(dir, { recursive: true, force: true });

function runWorker(file: string, scene: Scene, id: number, startAt: number): Promise<Outcome[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [WORKER, file, scene, String(id), String(startAt)], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d: Buffer) => (stdout += d.toString()));
    child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(JSON.parse(stdout) as Outcome[]) : reject(new Error(`worker ${id} が終了コード ${code} で止まりました: ${stderr}`))));
  });
}

/** 2 つの別プロセスを同時に始めて、終わるまで待つ。それぞれの結果を返す */
export async function runTwoProcesses(file: string, scene: Scene): Promise<readonly [Outcome[], Outcome[]]> {
  const startAt = Date.now() + START_DELAY_MS;
  return Promise.all([runWorker(file, scene, 0, startAt), runWorker(file, scene, 1, startAt)]);
}
