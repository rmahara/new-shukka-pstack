import { ESLint } from 'eslint';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '../..');
const eslint = new ESLint({ cwd: root });

async function lint(relativePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: path.join(root, relativePath) });
  return (result?.messages ?? []).map((m) => `${m.ruleId}: ${m.message}`);
}

describe('層の規則 (設計書 1.3)', () => {
  describe('domain/ は外の世界を import できない', () => {
    it.each([
      ['better-sqlite3', "import Database from 'better-sqlite3';"],
      ['hono', "import { Hono } from 'hono';"],
      ['node:fs', "import fs from 'node:fs';"],
      ['fs (node: なしの組み込みモジュール)', "import fs from 'fs';"],
      ['../db', "import { openDb } from '../db/connection.ts';"],
      ['../usecase', "import { x } from '../usecase/keiyaku.ts';"],
    ])('src/domain/x.ts から %s を import すると lint が落ちる', async (_name, code) => {
      const messages = await lint('src/domain/x.ts', code);
      expect(messages.filter((m) => m.startsWith('no-restricted-imports'))).not.toEqual([]);
    });

    it('サブフォルダ(src/domain/rules/)からでも ../../db を止める', async () => {
      const messages = await lint('src/domain/rules/y.ts', "import { openDb } from '../../db/connection.ts';");
      expect(messages.filter((m) => m.startsWith('no-restricted-imports'))).not.toEqual([]);
    });

    it('domain/ どうしの import は止めない', async () => {
      const messages = await lint('src/domain/x.ts', "import { dec } from './decimal.ts';\nexport const a = dec('1');");
      expect(messages).toEqual([]);
    });
  });

  it('usecase/ は better-sqlite3 を import してよい', async () => {
    const messages = await lint('src/usecase/x.ts', "import Database from 'better-sqlite3';\nexport const D = Database;");
    expect(messages).toEqual([]);
  });

  describe('domain/ の計算は Dec だけで行う', () => {
    it("decimal.js は domain/decimal.ts 以外から import できない", async () => {
      const messages = await lint('src/domain/x.ts', "import Decimal from 'decimal.js';\nexport const D = Decimal;");
      expect(messages.filter((m) => m.startsWith('no-restricted-imports'))).not.toEqual([]);
    });

    it('domain/decimal.ts は decimal.js を import してよい', async () => {
      const messages = await lint('src/domain/decimal.ts', "import Decimal from 'decimal.js';\nexport const D = Decimal;");
      expect(messages).toEqual([]);
    });

    it.each([
      ['Math.round', 'export const a = Math.round(1.5);'],
      ['parseFloat', "export const a = parseFloat('1.5');"],
      ['Number#toFixed', 'export const a = (1.5).toFixed(1);'],
    ])('%s を禁止する', async (_name, code) => {
      const messages = await lint('src/domain/x.ts', code);
      expect(messages.filter((m) => m.startsWith('no-restricted-syntax'))).not.toEqual([]);
    });
  });

  describe('pdf/ の紙面の組み立ては純粋 (設計書 1.4)', () => {
    it.each([
      ['pdfkit', "import PDFDocument from 'pdfkit';"],
      ['node:fs', "import fs from 'node:fs';"],
      ['better-sqlite3', "import Database from 'better-sqlite3';"],
      ['../usecase', "import { x } from '../usecase/report.ts';"],
      ['decimal.js', "import Decimal from 'decimal.js';"],
    ])('src/pdf/tanniryo-layout.ts から %s を import すると lint が落ちる', async (_name, code) => {
      const messages = await lint('src/pdf/tanniryo-layout.ts', code);
      expect(messages.filter((m) => m.startsWith('no-restricted-imports'))).not.toEqual([]);
    });

    it('pdfkit を import してよいのは draw.ts と render.ts', async () => {
      const code = "import PDFDocument from 'pdfkit';\nexport const P = PDFDocument;";
      expect(await lint('src/pdf/render.ts', code)).toEqual([]);
      expect(await lint('src/pdf/draw.ts', code)).toEqual([]);
    });

    it('draw.ts と render.ts も DB と外側の層は触れない', async () => {
      const messages = await lint('src/pdf/draw.ts', "import { x } from '../db/connection.ts';");
      expect(messages.filter((m) => m.startsWith('no-restricted-imports'))).not.toEqual([]);
    });

    it('pdf/ から domain/ は import してよい', async () => {
      const messages = await lint('src/pdf/tanniryo-gyo.ts', "import { formatSuchi } from '../domain/tanniryo/format.ts';\nexport const f = formatSuchi;");
      expect(messages).toEqual([]);
    });
  });
});
