import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openExistingDb } from '../../src/db/connection.ts';
import { login } from '../../src/usecase/auth.ts';

const root = path.resolve(import.meta.dirname, '../..');
let dir: string;
let dbFile: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'shukka-tools-'));
  dbFile = path.join(dir, 'new.db');
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

// 子プロセスの環境は、必要なものだけを渡す。呼ぶ側の SHUKKA_USER_PASSWORD を引き継がない
const run = (script: string, args: string[], env: Record<string, string> = {}) =>
  spawnSync(process.execPath, [path.join(root, 'tools', script), ...args], { encoding: 'utf8', env: { PATH: process.env['PATH'] ?? '', ...env } });

describe('tools/init-db.ts', () => {
  it('スキーマと旧の既定値の設定を持つ空の DB を作る。すでにあれば何もせず止まる', () => {
    const first = run('init-db.ts', [dbFile]);
    expect([first.status, first.stdout]).toEqual([0, `作りました: ${dbFile}\n`]);
    const db = openExistingDb(dbFile);
    expect(db.prepare('SELECT hantei_kijun_1, sa_keta FROM m_settei').get()).toEqual({ hantei_kijun_1: '1', sa_keta: 0 });
    db.close();

    const second = run('init-db.ts', [dbFile]);
    expect(second.status).toBe(1);
    expect(second.stderr).toContain('すでにあります');
  });
});

describe('tools/add-user.ts', () => {
  beforeEach(() => {
    run('init-db.ts', [dbFile]);
  });

  it('パスワードを環境変数で渡すと、その値で作る。標準出力にパスワードは出ない', async () => {
    const password = 'env-given-password-for-test';
    const r = run('add-user.ts', [dbFile, 'admin', 'kanri', '管理者'], { SHUKKA_USER_PASSWORD: password });

    expect(r.status).toBe(0);
    expect(r.stdout).not.toContain(password);
    expect(r.stdout).toContain('利用者を作りました: admin（管理者）');
    const db = openExistingDb(dbFile);
    expect((await login(db, 'admin', password, new Date())).ok).toBe(true);
    db.close();
  });

  it('環境変数がなければ乱数のパスワードを作り、標準出力に 1 度だけ出す。ハッシュで保存し、毎回違う値になる', async () => {
    const a = run('add-user.ts', [dbFile, 'u1', 'ippan', '一般 1']);
    const b = run('add-user.ts', [dbFile, 'u2', 'ippan', '一般 2']);
    const pw = (out: string): string => /パスワード: (\S+)/.exec(out)?.[1] ?? '';

    expect(pw(a.stdout)).toHaveLength(20);
    expect(pw(a.stdout)).not.toBe(pw(b.stdout));
    const db = openExistingDb(dbFile);
    expect((await login(db, 'u1', pw(a.stdout), new Date())).ok).toBe(true);
    const saved = JSON.stringify(db.prepare('SELECT * FROM m_user').all());
    expect(saved).not.toContain(pw(a.stdout));
    db.close();
  });

  it('同じログイン ID、短いパスワード、知らない権限、DB がないときは止まる', () => {
    expect(run('add-user.ts', [dbFile, 'admin', 'kanri', '管理者']).status).toBe(0);
    const dup = run('add-user.ts', [dbFile, 'admin', 'kanri', '管理者']);
    expect([dup.status, dup.stderr]).toEqual([1, 'ログイン ID admin はすでに登録されています。\n']);
    expect(run('add-user.ts', [dbFile, 'x', 'kanri', 'x'], { SHUKKA_USER_PASSWORD: 'short' }).status).toBe(1);
    expect(run('add-user.ts', [dbFile, 'x', 'root', 'x']).status).toBe(2);
    expect(run('add-user.ts', [path.join(dir, 'nothing.db'), 'x', 'kanri', 'x']).status).not.toBe(0);
  });

});
