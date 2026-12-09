import { describe, expect, it } from 'vitest';
import {
  parseBatchNo, parseBinKigo, parseBinNo, parseEdaban, parseHaigoNo, parseJikoku, parseKeiryoKeta, parseKeiyakuCd,
  parseRuikeiBatchNo, parseRuikeiDaisu, parseSaKeta, parseShukkaBi, parseShukkaNo, parseTojitsuRuikeiDaisu,
  type ShukkaNo,
} from '../../src/domain/primitives.ts';

type Parser = (input: string) => unknown;

function expectAccepts(parse: Parser, cases: readonly [string, unknown][]): void {
  for (const [input, expected] of cases) expect(parse(input), JSON.stringify(input)).toBe(expected);
}
function expectRejects(parse: Parser, inputs: readonly string[]): void {
  for (const input of inputs) expect(parse(input), JSON.stringify(input)).toBeNull();
}

describe('ShukkaBi (01 R-C03)', () => {
  it('受ける', () => {
    expectAccepts(parseShukkaBi, [
      ['2026-12-01', '2026-12-01'],
      ['2000-01-01', '2000-01-01'],
      ['2099-12-31', '2099-12-31'],
      ['2024-02-29', '2024-02-29'],
      [' 2026-12-01 ', '2026-12-01'],
    ]);
  });
  it('拒む', () => {
    expectRejects(parseShukkaBi, [
      '', '2026-02-30', '2026-04-31', '2023-02-29', '2100-02-29', '2026-13-01', '2026-00-10', '2026-12-00', '2026-12-32',
      '1999-12-31', '2100-01-01', '2026-1-01', '2026-12-1', '20261201', '2026/12/01', '２０２６-１２-０１',
    ]);
  });
});

describe('Jikoku (01 R-C03)', () => {
  it('受ける', () => {
    expectAccepts(parseJikoku, [['00:00', '00:00'], ['08:30', '08:30'], ['23:59', '23:59'], [' 08:30 ', '08:30']]);
  });
  it('拒む: 時は 2 桁が必要で、24:00 以降と 60 分以降は不可', () => {
    expectRejects(parseJikoku, ['', '8:30', '24:00', '23:60', '29:00', '12:3', '1230', 'ab:cd', '08:30:00', '０８:３０']);
  });
});

describe('KeiyakuCd / HaigoNo (02 K-3、設計書 2.1 の大文字にそろえる)', () => {
  for (const [name, parse] of [['KeiyakuCd', parseKeiyakuCd], ['HaigoNo', parseHaigoNo]] as const) {
    it(`${name}: 受ける。大文字にそろえる`, () => {
      expectAccepts(parse, [['K001', 'K001'], ['k001', 'K001'], ['A04163', 'A04163'], ['K-001', 'K-001'], ['0123456789', '0123456789'], [' k001 ', 'K001']]);
    });
    it(`${name}: 拒む`, () => {
      expectRejects(parse, ['', '   ', 'K 001', 'K_001', 'K.001', '01234567890', 'ＫＯ０１', 'K001\n2']);
    });
  }
});

describe('BinKigo (02 B-3)', () => {
  it('受ける。大文字にそろえる', () => {
    expectAccepts(parseBinKigo, [['C1', 'C1'], ['ae1', 'AE1'], ['S3', 'S3'], ['12345', '12345']]);
  });
  it('拒む: 空、6 文字以上、英数字以外 (ハイフンも不可)', () => {
    expectRejects(parseBinKigo, ['', '123456', 'C-1', 'C 1', 'Ｃ１']);
  });
});

describe('BinNo (02 B-1)', () => {
  it('1〜13 を受ける', () => {
    expectAccepts(parseBinNo, [['1', 1], ['13', 13], ['07', 7]]);
    expect(parseBinNo(5)).toBe(5);
  });
  it('拒む', () => {
    expectRejects(parseBinNo, ['', '0', '14', '1.5', '-1', 'a', '１']);
    expect(parseBinNo(0)).toBeNull();
    expect(parseBinNo(14)).toBeNull();
    expect(parseBinNo(1.5)).toBeNull();
  });
});

describe('KeiryoKeta (02 B-5)', () => {
  it('0〜4 を受ける', () => {
    expectAccepts(parseKeiryoKeta, [['0', 0], ['4', 4]]);
    expect(parseKeiryoKeta(2)).toBe(2);
  });
  it('拒む', () => {
    expectRejects(parseKeiryoKeta, ['', '5', '-1', '1.5']);
    expect(parseKeiryoKeta(5)).toBeNull();
  });
});

describe('SaKeta (03 §1.2)', () => {
  it('0〜2 を受ける', () => {
    expectAccepts(parseSaKeta, [['0', 0], ['2', 2]]);
  });
  it('拒む', () => {
    expectRejects(parseSaKeta, ['', '3', '-1', '0.5']);
  });
});

describe('番号 (範囲つきの整数)', () => {
  const table = [
    ['ShukkaNo', parseShukkaNo, 1, 999],
    ['Edaban', parseEdaban, 1, 99],
    ['BatchNo', parseBatchNo, 1, 99],
    ['RuikeiBatchNo', parseRuikeiBatchNo, 1, 999],
  ] as const;

  for (const [name, parse, min, max] of table) {
    it(`${name}: ${min}〜${max} を受ける (文字、DB の数値のどちらも)`, () => {
      expectAccepts(parse, [[String(min), min], [String(max), max], ['007', 7], [` ${max} `, max]]);
      expect(parse(min)).toBe(min);
      expect(parse(max)).toBe(max);
    });
    it(`${name}: 範囲の外と整数でない値を拒む`, () => {
      expectRejects(parse, ['', '0', String(max + 1), '-1', '+1', '1.5', '1e2', 'abc', '１']);
      expect(parse(0)).toBeNull();
      expect(parse(max + 1)).toBeNull();
      expect(parse(1.5)).toBeNull();
      expect(parse(Number.NaN)).toBeNull();
      expect(parse(Number.POSITIVE_INFINITY)).toBeNull();
    });
  }

  for (const [name, parse] of [['RuikeiDaisu', parseRuikeiDaisu], ['TojitsuRuikeiDaisu', parseTojitsuRuikeiDaisu]] as const) {
    it(`${name}: 1 以上を受ける (上限なし。設計書 4.2 の要確認)`, () => {
      expectAccepts(parse, [['1', 1], ['100', 100], ['12345', 12345]]);
    });
    it(`${name}: 0、負、整数でない値、安全な整数を超える値を拒む`, () => {
      expectRejects(parse, ['', '0', '-1', '1.5', 'abc', '99999999999999999999']);
      expect(parse(0)).toBeNull();
    });
  }
});

describe('型', () => {
  it('ブランドのない number を ShukkaNo に入れられない', () => {
    // @ts-expect-error number は ShukkaNo ではない
    const bad: ShukkaNo = 1;
    void bad;
  });

  it('別のブランドは取り違えられない', () => {
    const edaban = parseEdaban(1);
    const useShukkaNo = (n: ShukkaNo): number => n;
    // @ts-expect-error Edaban は ShukkaNo ではない
    if (edaban !== null) useShukkaNo(edaban);
  });
});
