// 実サンプル DB (legacy-shukka/publish/shukka.db) を入力にした移行の検証 (設計書 9 章 P3 の完了条件)。
// 環境変数 LEGACY_SHUKKA_DB に旧 DB のパスを入れたときだけ走る。ないときは飛ばす。
//   LEGACY_SHUKKA_DB=../legacy-shukka/publish/shukka.db npm run test:real-sample
// 旧 DB は読み取り専用で開く。このテストは、ファイルの中身 (SHA-256) と、置き場所のフォルダが変わっていないことも確かめる。
import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { keisanTanniryo } from '../../src/domain/tanniryo/keisan.ts';
import type { TanniryoNyuryoku } from '../../src/domain/tanniryo/types.ts';
import { migrateLegacyFile, type MigrationReport } from '../../tools/migrate-legacy.ts';
import { SAMPLE_INPUT } from '../golden/denpyo-20261201-001-01-01.ts';
import { checkNewDbConsistency, compareLegacyWithNew } from './compare.ts';
import { loadTanniryoInput, SAMPLE_DENPYO } from './denpyo-loader.ts';

const configured = process.env['LEGACY_SHUKKA_DB'];
const legacyPath = configured === undefined ? undefined : path.resolve(configured);
const available = legacyPath !== undefined && existsSync(legacyPath);

const sha256 = (file: string): string => createHash('sha256').update(readFileSync(file)).digest('hex');
const sortedMeisai = (input: TanniryoNyuryoku): TanniryoNyuryoku => ({
  ...input,
  batches: input.batches.map((b) => ({ ...b, meisai: b.meisai.toSorted((x, y) => x.binNo - y.binNo) })),
});

describe.skipIf(!available)('実サンプル DB の移行 (LEGACY_SHUKKA_DB)', () => {
  const legacyFile = legacyPath ?? '';
  const legacyDir = path.dirname(legacyFile);
  const shaBefore = available ? sha256(legacyFile) : '';
  const dirBefore = available ? readdirSync(legacyDir).toSorted() : [];
  let work: string;
  let newPath: string;
  let report: MigrationReport;
  let legacy: Database.Database;
  let target: Database.Database;

  beforeAll(() => {
    work = mkdtempSync(path.join(tmpdir(), 'migrate-real-'));
    newPath = path.join(work, 'new.db');
    report = migrateLegacyFile(legacyFile, newPath);
    legacy = new Database(legacyFile, { readonly: true, fileMustExist: true });
    target = new Database(newPath, { readonly: true });
  });
  afterAll(() => {
    legacy.close();
    target.close();
    rmSync(work, { recursive: true, force: true });
  });

  it('表ごとの件数が旧と合う (動荷重はバッチ数と明細の行数)', () => {
    const lines = report.counts.map((c) => `  ${c.legacy.padEnd(42)} ${String(c.legacyCount).padStart(4)} → ${c.migrated.padEnd(16)} ${String(c.migratedCount).padStart(4)}`);
    process.stdout.write(`\n旧 → 新の件数\n${lines.join('\n')}\n`);
    for (const c of report.counts.filter((x) => x.legacy !== 'M_SETTEI (キー)')) expect(c.migratedCount, c.legacy).toBe(c.legacyCount);
    expect(report.counts.find((c) => c.migrated === 'm_settei')?.migratedCount).toBe(1);
  });

  it('全部の表の全部の行が、全部の列 (小数の文字の桁まで) で、旧と合う', () => {
    const { counts, differences } = compareLegacyWithNew(legacy, target);
    expect(differences).toEqual([]);
    for (const c of counts) expect(c.migrated, c.name).toBe(c.legacy);
  });

  it('外部キーの違反がなく、integrity_check が ok で、出荷No・枝番・累計が欠けも重なりもなく並ぶ', () => {
    expect(checkNewDbConsistency(target)).toEqual([]);
  });

  it('旧の不整合の件数 (サンプルには無い)', () => {
    expect(report).toMatchObject({ shijiNullSkipped: 0, batchValuesMerged: 0, batchKeiryoJikokuNull: 0, setteiDefaulted: [], setteiUnknownKeys: [], leftovers: [] });
  });

  it('新 DB から読んだ伝票 2026-12-01 001-01-01 が、P2 の照合テストと同じ入力・同じ結果になる', () => {
    const input = loadTanniryoInput(target, SAMPLE_DENPYO);

    expect(input).toEqual(sortedMeisai(SAMPLE_INPUT));
    expect(keisanTanniryo(input)).toEqual(keisanTanniryo(sortedMeisai(SAMPLE_INPUT)));
  });

  it('同じ入力で 2 回流して、できた DB の中身が同じになる', () => {
    const second = path.join(work, 'second.db');
    migrateLegacyFile(legacyFile, second);
    const secondDb = new Database(second, { readonly: true });
    try {
      const tables = (target.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map((t) => t.name);
      const dump = (db: Database.Database): string[][] => tables.map((t) => db.prepare(`SELECT * FROM ${t}`).all().map((r) => JSON.stringify(r)).toSorted());
      expect(dump(secondDb)).toEqual(dump(target));
      expect(tables.length).toBeGreaterThan(0);
    } finally {
      secondDb.close();
    }
  });

  it('旧 DB のファイルは 1 バイトも変わらず、置き場所のフォルダにも何も増えていない', () => {
    expect(sha256(legacyFile)).toBe(shaBefore);
    expect(readdirSync(legacyDir).toSorted()).toEqual(dirBefore);
  });
});
