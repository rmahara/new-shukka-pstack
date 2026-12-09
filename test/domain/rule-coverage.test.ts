// 設計書 5.4: 帳票の規則 (03 の R-T01〜R-T38、R-N01〜R-N13) は、ルール 1 つにテスト 1 つ以上、テスト名にルール番号を入れる。
// 入れ忘れをここで落とす。5.1 節で消した分岐 (DB と境界の検証でその状態が起きないもの) は対象から外す。
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '..');
const TEST_DIRS = ['domain/tanniryo', 'domain/nonyusho', 'golden'];

const ids = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => `${prefix}${String(i + 1).padStart(2, '0')}`);

// 5.1 節で分岐ごと消した規則。練量・容積割増が null か 0 以下 (R-T26、R-T27、R-T32、R-T33)
const REMOVED_BY_DESIGN = ['R-T26', 'R-T27', 'R-T32', 'R-T33'];
const RULES = [...ids('R-T', 38), ...ids('R-N', 13)].filter((id) => !REMOVED_BY_DESIGN.includes(id));

/** it / test の題名の行 (it.each の `])('題名'` も含む) を集める。describe の題名は数えない */
function testTitles(): string[] {
  const titles: string[] = [];
  for (const dir of TEST_DIRS) {
    for (const file of readdirSync(path.join(root, dir)).filter((f) => f.endsWith('.test.ts'))) {
      for (const line of readFileSync(path.join(root, dir, file), 'utf8').split('\n')) {
        if (/^\s*(?:it|test)(?:\.each\(.*\))?\(\s*['"`]/.test(line) || /^\s*\]\)\(\s*['"`]/.test(line) || /\}\)\(\s*['"`]/.test(line) || /\)\(\s*['"`]%?R-/.test(line)) {
          titles.push(line);
        }
      }
    }
  }
  return titles;
}

describe('帳票の規則のテストの網羅 (設計書 5.4)', () => {
  const titles = testTitles();

  it.each(RULES)('%s のテストがある (題名にルール番号を入れている)', (id) => {
    expect(titles.some((t) => new RegExp(`${id}(?!\\d)`).test(t))).toBe(true);
  });

  it('対象は R-T の 34 規則と R-N の 13 規則 (5.1 節で消した 4 規則を除く)', () => {
    expect(RULES.filter((r) => r.startsWith('R-T'))).toHaveLength(34);
    expect(RULES.filter((r) => r.startsWith('R-N'))).toHaveLength(13);
  });
});
