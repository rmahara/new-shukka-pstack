// 設計書 9 章 P4: 02 の K-1〜K-7、B-1〜B-9、H-1〜H-17 は、app.request() の結合テスト (test/web/) に題名でルール番号を入れて書く。
// 入れ忘れをここで落とす。H-14 は設計書 8 章 No.17 の暫定の動き (未使用のビンの単位量を消さない) のテスト。
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = import.meta.dirname;
const range = (prefix: string, count: number): string[] => Array.from({ length: count }, (_, i) => `${prefix}-${i + 1}`);
const RULES = [...range('K', 7), ...range('B', 9), ...range('H', 17)];

function testTitles(): string[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.test.ts') && f !== 'rule-coverage.test.ts')
    .flatMap((f) => readFileSync(path.join(dir, f), 'utf8').split('\n'))
    .filter((line) => /^\s*(?:it|test)(?:\.each\(.*\))?\(\s*['"`]/.test(line));
}

describe('マスタの規則の結合テストの網羅 (設計書 9 章 P4)', () => {
  const titles = testTitles();

  it.each(RULES)('%s の結合テストがある (題名にルール番号を入れている)', (id) => {
    expect(titles.some((t) => new RegExp(`${id}(?!\\d)`).test(t))).toBe(true);
  });

  it('対象は K 7 規則、B 9 規則、H 17 規則', () => {
    expect(RULES).toHaveLength(33);
  });
});
