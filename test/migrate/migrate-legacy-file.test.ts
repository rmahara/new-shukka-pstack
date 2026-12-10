// ファイルから ファイルへの移行と、コマンド (node tools/migrate-legacy.ts) の終了コード。
import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { migrateLegacyFile, MigrationBlockedError, TargetExistsError } from '../../tools/migrate-legacy.ts';
import { buildLegacyFixture } from './legacy-fixture.ts';

const root = path.resolve(import.meta.dirname, '../..');
let dir: string;
let legacyPath: string;

const sha256 = (file: string): string => createHash('sha256').update(readFileSync(file)).digest('hex');
const files = (): string[] => readdirSync(dir).toSorted();

function writeLegacy(mutate?: (db: Database.Database) => void): void {
  const db = buildLegacyFixture();
  mutate?.(db);
  writeFileSync(legacyPath, db.serialize());
  db.close();
}

/** 新 DB の全部の表の中身 (行の並びは問わない) */
function dumpFile(file: string): Record<string, string[]> {
  const db = new Database(file, { readonly: true });
  try {
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map((t) => t.name);
    return Object.fromEntries(tables.map((t) => [t, db.prepare(`SELECT * FROM ${t}`).all().map((r) => JSON.stringify(r)).toSorted()]));
  } finally {
    db.close();
  }
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'migrate-legacy-'));
  legacyPath = path.join(dir, 'legacy.db');
  writeLegacy();
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('migrateLegacyFile', () => {
  it('新 DB のファイルを作る。旧 DB のファイルは 1 バイトも変わらず、横に何も残らない', () => {
    const before = sha256(legacyPath);
    const newPath = path.join(dir, 'new.db');

    const report = migrateLegacyFile(legacyPath, newPath);

    expect(report.counts.find((c) => c.migrated === 't_jisseki')).toMatchObject({ legacyCount: 4, migratedCount: 4 });
    expect(sha256(legacyPath)).toBe(before);
    expect(files()).toEqual(['legacy.db', 'new.db']);
    const db = new Database(newPath, { readonly: true });
    expect(db.pragma('user_version', { simple: true })).toBe(1);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
    db.close();
  });

  it('新 DB のファイルがすでにあれば、何も書かずに止まる (再実行で実データを消さない)', () => {
    const newPath = path.join(dir, 'new.db');
    migrateLegacyFile(legacyPath, newPath);
    const before = sha256(newPath);

    expect(() => migrateLegacyFile(legacyPath, newPath)).toThrow(TargetExistsError);

    expect(sha256(newPath)).toBe(before);
    expect(files()).toEqual(['legacy.db', 'new.db']);
  });

  it('旧 DB のファイルを新 DB の行き先にしても、書かずに止まる', () => {
    const before = sha256(legacyPath);

    expect(() => migrateLegacyFile(legacyPath, legacyPath)).toThrow(TargetExistsError);

    expect(sha256(legacyPath)).toBe(before);
  });

  it('事前検査で止まったら、新 DB のファイルも作業ファイルも残らない', () => {
    writeLegacy((db) => db.exec("UPDATE T_JISSEKI SET SEIZO_RYO = NULL WHERE RUIKEI_DAISU = 2"));

    expect(() => migrateLegacyFile(legacyPath, path.join(dir, 'new.db'))).toThrow(MigrationBlockedError);

    expect(files()).toEqual(['legacy.db']);
  });

  it('前の実行が途中で落ちて残した作業ファイルがあっても、消して作り直す', () => {
    writeFileSync(path.join(dir, 'new.db.migrating'), 'ごみ');
    writeFileSync(path.join(dir, 'new.db.migrating-wal'), 'ごみ');

    migrateLegacyFile(legacyPath, path.join(dir, 'new.db'));

    expect(files()).toEqual(['legacy.db', 'new.db']);
  });

  it('同じ入力で 2 回流して、できた DB の中身が同じになる', () => {
    migrateLegacyFile(legacyPath, path.join(dir, 'first.db'));
    migrateLegacyFile(legacyPath, path.join(dir, 'second.db'));

    expect(dumpFile(path.join(dir, 'second.db'))).toEqual(dumpFile(path.join(dir, 'first.db')));
  });

  it('旧 DB のファイルがなければ、新 DB を作らずに失敗する', () => {
    expect(() => migrateLegacyFile(path.join(dir, 'nothing.db'), path.join(dir, 'new.db'))).toThrow();
    expect(files()).toEqual(['legacy.db']);
  });
});

describe('コマンド node tools/migrate-legacy.ts', () => {
  const run = (...args: string[]) => spawnSync(process.execPath, ['tools/migrate-legacy.ts', ...args], { cwd: root, encoding: 'utf8' });

  it('成功すると終了コード 0 で、表ごとの件数 (旧 → 新) を出す', () => {
    const result = run(legacyPath, path.join(dir, 'new.db'));

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('T_JISSEKI 4 → t_jisseki 4');
    expect(result.stdout).toContain('T_DOKAJU (バッチ) 5 → t_batch 5');
    expect(result.stdout).toContain('T_DOKAJU (行) 20 → t_batch_meisai 20');
  });

  it('事前検査で止まると終了コード 1 で、問題の一覧を出す', () => {
    writeLegacy((db) => db.exec("UPDATE T_JISSEKI SET SEIZO_RYO = NULL WHERE RUIKEI_DAISU = 2"));

    const result = run(legacyPath, path.join(dir, 'new.db'));

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('必須の値の空き (1 件)');
    expect(result.stderr).toContain('T_JISSEKI [2026-12-01 / 1 / 1 / 2] SEIZO_RYO が空です');
  });

  it('新 DB のファイルがすでにあれば、書かずに終了コード 2 で止まり、スタックトレースは出さない', () => {
    const target = path.join(dir, 'new.db');
    expect(run(legacyPath, target).status).toBe(0);

    const result = run(legacyPath, target);

    expect(result.status).toBe(2);
    expect(result.stderr).toContain('がすでにあります。上書きしません');
    expect(result.stderr).not.toContain('    at ');
  });

  it('引数が足りなければ、使い方を出して終了コード 2', () => {
    const result = run(legacyPath);

    expect(result.status).toBe(2);
    expect(result.stderr).toContain('使い方');
  });
});
