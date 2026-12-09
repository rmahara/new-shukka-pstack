// 設計書 9 章 P6: 01 の R-D01〜R-D15 は、app.request() の結合テスト (test/web/dokaju.test.ts) に題名でルール番号を入れて書く。入れ忘れをここで落とす。
// 8 章で直した 2 つは、R-D04 が「重なりを止める」側 (旧の例外は持たない)、R-D11 が nai になる側のテスト。
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const RULES = Array.from({ length: 15 }, (_, i) => `R-D${String(i + 1).padStart(2, '0')}`);

const titles = readFileSync(path.join(import.meta.dirname, 'dokaju.test.ts'), 'utf8')
  .split('\n')
  .filter((line) => /^\s*(?:it|test)(?:\.each\(.*\))?\(\s*['"`]/.test(line));

describe('動荷重の規則の結合テストの網羅 (設計書 9 章 P6)', () => {
  it.each(RULES)('%s の結合テストがある (題名にルール番号を入れている)', (id) => {
    expect(titles.some((t) => new RegExp(`${id}(?!\\d)`).test(t))).toBe(true);
  });
});
