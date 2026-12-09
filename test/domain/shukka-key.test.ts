import { describe, expect, it } from 'vitest';
import { parseEdaban, parseRuikeiDaisu, parseShukkaBi, parseShukkaNo } from '../../src/domain/primitives.ts';
import { formatBatch, formatDenpyo, formatYotei, nihonBi, parseBatchKey, parseDenpyoKey, parseYoteiKey, type DenpyoKey, type YoteiKey } from '../../src/domain/shukka-key.ts';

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

describe('キーの読み取り (URL の「001-01」「001-01-02」)', () => {
  const bi = must(parseShukkaBi('2026-12-01'));

  it('予定は「出荷No-枝番」を、出荷日と合わせてキーにする', () => {
    expect(parseYoteiKey(bi, '001-01')).toEqual({ shukkaBi: bi, shukkaNo: 1, edaban: 1 });
    expect(parseYoteiKey(bi, '12-3')).toEqual({ shukkaBi: bi, shukkaNo: 12, edaban: 3 });
    expect(formatYotei(must(parseYoteiKey(bi, '999-99')))).toBe('999-99');
  });

  it('伝票は「出荷No-枝番-累計台数」。3 桁以上の累計台数も読める', () => {
    expect(parseDenpyoKey(bi, '001-01-02')).toEqual({ shukkaBi: bi, shukkaNo: 1, edaban: 1, ruikeiDaisu: 2 });
    expect(parseDenpyoKey(bi, '001-01-100')?.ruikeiDaisu).toBe(100);
  });

  it('ハイフンで区切った数字の個数が合わない、0、範囲外、半角数字以外は null', () => {
    for (const s of ['', '001', '001-', '-01', '001-01-02', '0-1', '001-00', '1000-01', '001-100', 'a-1', '１-1', '1-1x', '+1-1', '1-1-1'])
      expect(parseYoteiKey(bi, s), s).toBeNull();
    for (const s of ['', '001-01', '001-01-0', '001-01-02-03', '001-01-x', '001-01-1.5']) expect(parseDenpyoKey(bi, s), s).toBeNull();
  });
});

describe('今日 (日本時間)', () => {
  it('UTC の 15:00 以降は日本ではもう翌日', () => {
    expect(nihonBi(new Date('2026-12-09T14:59:59.000Z'))).toBe('2026-12-09');
    expect(nihonBi(new Date('2026-12-09T15:00:00.000Z'))).toBe('2026-12-10');
    expect(nihonBi(new Date('2026-12-31T15:00:00.000Z'))).toBe('2027-01-01');
  });
});

describe('バッチのキー (URL の「001-01-02-03」)', () => {
  const bi = must(parseShukkaBi('2026-12-01'));

  it('伝票の後ろにバッチ数 (2 桁) を付ける。読んで書くと同じ文字になる', () => {
    const key = must(parseBatchKey(bi, '001-01-02-03'));
    expect(key).toEqual({ shukkaBi: bi, shukkaNo: 1, edaban: 1, ruikeiDaisu: 2, batchNo: 3 });
    expect(formatBatch(key)).toBe('001-01-02-03');
    expect(parseBatchKey(bi, '1-1-100-99')?.ruikeiDaisu).toBe(100);
  });

  it('個数が合わない、バッチ数が 0 か 100 以上、半角数字以外は null', () => {
    for (const s of ['', '001-01-02', '001-01-02-00', '001-01-02-100', '001-01-02-x', '001-01-00-01', '001-01-02-03-04']) expect(parseBatchKey(bi, s), s).toBeNull();
  });
});
