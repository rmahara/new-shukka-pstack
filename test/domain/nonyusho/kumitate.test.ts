import { describe, expect, it } from 'vitest';
import { kumitateNonyusho, keisanRuikei, type NonyushoNyuryoku, type RuikeiGyo } from '../../../src/domain/nonyusho/kumitate.ts';
import { parseRuikeiDaisu, parseShukkaBi } from '../../../src/domain/primitives.ts';
import { A04163_TANNI, binNo, d, jikoku, must, SAMPLE_BINS } from '../../golden/denpyo-20261201-001-01-01.ts';

const ruikeiDaisu = (n: number) => must(parseRuikeiDaisu(n), `累計台数 ${n}`);
const gyo = (daisu: number, time: string, seizo: string): RuikeiGyo => ({ ruikeiDaisu: ruikeiDaisu(daisu), hatsuJikoku: jikoku(time), seizoRyo: d(seizo) });
const tanni = (pairs: readonly (readonly [number, string])[]) => new Map(pairs.map(([n, v]) => [binNo(n), d(v)] as const));

/** 旧サンプルの 2026-12-01 001-01-01 (配合 A04163)。指定した所だけ変える */
function mk(over: Partial<NonyushoNyuryoku> = {}): NonyushoNyuryoku {
  return {
    denpyoNo: ruikeiDaisu(1),
    shukkaBi: must(parseShukkaBi('2026-12-01'), '出荷日'),
    sekoshaMei: '架空開発株式会社', genbaMei: '架空中央倉庫新築工事', shaBan: '318',
    hatsuJikoku: jikoku('08:20'), seizoRyo: d('3.75'),
    yoteiDenpyo: [gyo(1, '08:20', '3.75'), gyo(2, '08:42', '3.50')],
    yobikata: '普通 21-15-20 N', yobiKyodo: 21, slump: 15, saidaiSunpo: 20,
    saikotsuzaiRitsu: d('47.0'), haigoBiko: '基礎',
    bins: SAMPLE_BINS, haigoTanni: A04163_TANNI,
    kaishaMei: '架空生コンクリート株式会社', kojoMei: '架空工場',
    ...over,
  };
}

describe('納入書の配合表', () => {
  it('R-N01: 配合表は 13 列で、見出しは配合表の列の名前。計の列は出さない', () => {
    const { haigoRetsu } = kumitateNonyusho(mk());
    expect(haigoRetsu.map((c) => c.midashi)).toEqual([
      'セメント', '混和材①', '混和材②', '水', '細骨材①', '細骨材②', '細骨材③',
      '粗骨材①', '粗骨材②', '粗骨材③', '混和剤①', '混和剤②', '混和剤③',
    ]);
  });

  it('R-N01: 配合で単位量があるビンだけを、ビン番号の小さい順に詰める (S1 と S3 なら細骨材①②、③は空欄)', () => {
    // A05301: 細骨材 S1・S3、粗骨材 G1 だけ
    const a05301 = tanni([[8, '360'], [7, '171.5'], [4, '504'], [6, '336'], [1, '940'], [11, '3.24'], [12, '2.16']]);
    const { haigoRetsu } = kumitateNonyusho(mk({ haigoTanni: a05301 }));
    expect(haigoRetsu.map((c) => c.atai)).toEqual(['360', '', '', '171.5', '504', '336', '', '940', '', '', '3.24', '2.16', '']);
  });

  it('R-N02: 値は配合計画値を、そのビンの桁で表示する (水 172.0、混和剤 3.02)。ビンのない列は空欄', () => {
    const { haigoRetsu } = kumitateNonyusho(mk());
    expect(haigoRetsu.map((c) => c.atai)).toEqual(['302', '', '', '172.0', '337', '295', '211', '541', '443', '', '3.02', '1.51', '']);
  });
});

describe('累計 (R-N03)', () => {
  const list = [gyo(1, '09:00', '3.50'), gyo(2, '08:00', '4.00'), gyo(3, '09:00', '2.00')];

  it.each([
    [2, '4', '最初の発時刻 (08:00)'],
    [1, '7.5', '同じ時刻 09:00 は累計台数の小さい順。08:00 の 4.00 に足す'],
    [3, '9.5', '最後'],
  ])('R-N03: 累計台数 %i の累計は %s (%s)', (daisu, expected) => {
    expect(keisanRuikei(list, ruikeiDaisu(daisu))?.toString()).toBe(expected);
  });

  it('R-N03: 累計は発時刻の順で足す。累計台数の順ではない (台数 1 の累計 ≠ 台数 1 の製造量)', () => {
    expect(kumitateNonyusho(mk({ denpyoNo: ruikeiDaisu(1), yoteiDenpyo: list })).ruikei).toBe('7.50 m³');
  });

  it('R-N03: この伝票が見つからなければ空欄', () => {
    expect(kumitateNonyusho(mk({ denpyoNo: ruikeiDaisu(9), yoteiDenpyo: list })).ruikei).toBe('');
  });
});

describe('比', () => {
  it('R-N04: 水セメント比 = round(172.0 ÷ 302 × 100, 1) = 57.0', () => {
    expect(kumitateNonyusho(mk()).mizuCementHi).toBe('57.0');
  });

  it.each([
    ['水がない', [[8, '302']]],
    ['セメントがない', [[7, '172.0']]],
    ['セメントが 0', [[8, '0'], [7, '172.0']]],
  ] as const)('R-N04: %s ときは空欄', (_name, pairs) => {
    expect(kumitateNonyusho(mk({ haigoTanni: tanni(pairs) })).mizuCementHi).toBe('');
  });

  it('R-N05: 水結合材比 = 水 ÷ (セメント + 混和材の合計) × 100 を小数 1 桁に (B02418: 175.0 ÷ 410 → 42.7)', () => {
    const b02418 = tanni([[8, '380'], [9, '30'], [7, '175.0']]);
    expect(kumitateNonyusho(mk({ haigoTanni: b02418 })).mizuKetsugozaiHi).toBe('42.7');
  });

  it('R-N05: セメントがなければ 0 として足す (175.0 ÷ 30 → 583.3)', () => {
    expect(kumitateNonyusho(mk({ haigoTanni: tanni([[9, '30'], [7, '175.0']]) })).mizuKetsugozaiHi).toBe('583.3');
  });

  it.each([
    ['混和材がない (A04163)', A04163_TANNI],
    ['混和材の合計が 0', tanni([[8, '380'], [9, '0'], [7, '175.0']])],
    ['水がない', tanni([[8, '380'], [9, '30']])],
  ])('R-N05: %s ときは空欄', (_name, haigoTanni) => {
    expect(kumitateNonyusho(mk({ haigoTanni })).mizuKetsugozaiHi).toBe('');
  });
});

describe('呼び方と配合の数値', () => {
  it.each([
    ['普通 21-15-20 N', '普通', 'N', '最初の語と最後の語'],
    ['普通　21-15-20　N', '普通', 'N', '全角の空白'],
    ['早強\t24-12-20\tH', '早強', 'H', 'タブ'],
    ['  普通   21-15-20   N  ', '普通', 'N', '前後と途中の空白の連続'],
    ['普通 21-15-20', '普通', '', '2 語ならセメントの記号は空欄'],
    ['普通', '普通', '', '1 語'],
    ['', '', '', '空'],
  ])('R-N06: 呼び方「%s」→ 記号「%s」、セメントの記号「%s」 (%s)', (yobikata, kigo, cement) => {
    const data = kumitateNonyusho(mk({ yobikata }));
    expect([data.yobikataKigo, data.cementKigo]).toEqual([kigo, cement]);
  });

  it('R-N06: 語が 2 つ以下ならセメントの記号は空欄', () => {
    expect(kumitateNonyusho(mk({ yobikata: '普通 21-15-20' })).cementKigo).toBe('');
  });

  it('R-N07: 呼び強度、スランプ、粗骨材の最大寸法は列の整数をそのまま出す (呼び方の文字列からは取らない)', () => {
    const data = kumitateNonyusho(mk({ yobikata: '普通 99-99-99 N', yobiKyodo: 24, slump: 18, saidaiSunpo: 25 }));
    expect([data.yobiKyodo, data.slump, data.saidaiSunpo]).toEqual(['24', '18', '25']);
  });

  it('R-N07: 列が空 (null) なら空欄', () => {
    const data = kumitateNonyusho(mk({ yobiKyodo: null, slump: null, saidaiSunpo: null }));
    expect([data.yobiKyodo, data.slump, data.saidaiSunpo]).toEqual(['', '', '']);
  });
});

describe('宛先・日付・容積・備考', () => {
  it('R-N08: 宛先は施工者名 + 半角空白 + 殿。施工者名が空でも「 殿」が出る', () => {
    expect(kumitateNonyusho(mk()).atesaki).toBe('架空開発株式会社 殿');
    expect(kumitateNonyusho(mk({ sekoshaMei: '' })).atesaki).toBe(' 殿');
  });

  it.each([
    ['2026-12-01', '2026年12月1日'],
    ['2026-01-09', '2026年1月9日'],
    ['2099-10-31', '2099年10月31日'],
  ])('R-N09: 出荷日 %s の納入年月日は %s', (bi, expected) => {
    expect(kumitateNonyusho(mk({ shukkaBi: must(parseShukkaBi(bi), bi) })).nonyuBi).toBe(expected);
  });

  it.each([
    ['4.25', '4.25 m³'],
    ['3.75', '3.75 m³'],
    ['4', '4.00 m³'],
    ['2.005', '2.01 m³'],
  ])('R-N10: 製造量 %s の納入容積は「%s」 (小数 2 桁、単位は上付きの m³)', (seizo, expected) => {
    expect(kumitateNonyusho(mk({ seizoRyo: d(seizo) })).nonyuYoseki).toBe(expected);
  });

  it('R-N11: 備考の 1 行目は固定文、2 行目は配合の備考', () => {
    expect(kumitateNonyusho(mk({ haigoBiko: '寒中' })).biko).toEqual(['配合の種別: 標準配合', '寒中']);
    expect(kumitateNonyusho(mk({ haigoBiko: '' })).biko).toEqual(['配合の種別: 標準配合', '']);
  });

  it('R-N12: 細骨材率は小数 1 桁。スラッジ固形分率と着時刻は常に空欄', () => {
    const data = kumitateNonyusho(mk({ saikotsuzaiRitsu: d('44.55') }));
    expect([data.saikotsuzaiRitsu, data.sludgeKokeibunRitsu, data.chakuJikoku]).toEqual(['44.6', '', '']);
    expect(kumitateNonyusho(mk({ saikotsuzaiRitsu: null })).saikotsuzaiRitsu).toBe('');
  });

  it('R-N13: No. は伝票No (累計台数の数字)。出荷No-枝番は出ない', () => {
    const data = kumitateNonyusho(mk({ denpyoNo: ruikeiDaisu(2) }));
    expect(data.denpyoNo).toBe('2');
    expect(JSON.stringify(data)).not.toContain('001-01');
  });
});

describe('そのまま写す項目', () => {
  it('会社名、工場名、納入場所、車番、発時刻', () => {
    const data = kumitateNonyusho(mk());
    expect([data.kaishaMei, data.kojoMei, data.nonyuBasho, data.shaBan, data.hatsuJikoku])
      .toEqual(['架空生コンクリート株式会社', '架空工場', '架空中央倉庫新築工事', '318', '08:20']);
  });
});
