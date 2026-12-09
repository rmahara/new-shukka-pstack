import { describe, expect, it } from 'vitest';
import { parseEdaban, parseRuikeiDaisu, parseShukkaBi, parseShukkaNo } from '../../src/domain/primitives.ts';
import { formatDenpyo, formatYotei, type DenpyoKey, type YoteiKey } from '../../src/domain/shukka-key.ts';

function must<T>(value: T | null): T {
  if (value === null) throw new Error('parse に失敗');
  return value;
}

function yoteiKey(no: number, eda: number): YoteiKey {
  return { shukkaBi: must(parseShukkaBi('2026-12-01')), shukkaNo: must(parseShukkaNo(no)), edaban: must(parseEdaban(eda)) };
}

describe('キーの表示文字列 (旧 ShukkaKey.cs)', () => {
  it('予定は「出荷No(3桁)-枝番(2桁)」', () => {
    expect(formatYotei(yoteiKey(1, 1))).toBe('001-01');
    expect(formatYotei(yoteiKey(1, 2))).toBe('001-02');
    expect(formatYotei(yoteiKey(999, 99))).toBe('999-99');
    expect(formatYotei(yoteiKey(12, 3))).toBe('012-03');
  });

  it('伝票は「出荷No-枝番-累計台数(2桁)」。3桁になればそのまま伸びる', () => {
    const key = (n: number): DenpyoKey => ({ ...yoteiKey(1, 1), ruikeiDaisu: must(parseRuikeiDaisu(n)) });
    expect(formatDenpyo(key(1))).toBe('001-01-01');
    expect(formatDenpyo(key(2))).toBe('001-01-02');
    expect(formatDenpyo(key(100))).toBe('001-01-100');
  });
});
