import { describe, expect, it } from 'vitest';
import { tanniryoGyo, tanniryoHeaderKomoku, type InjiGyo } from '../../src/pdf/tanniryo-gyo.ts';
import { SAMPLE_INPUT } from '../golden/denpyo-20261201-001-01-01.ts';
import { sampleDenpyo, sampleHeader, withBatches } from './sample.ts';

// 列の並び: セメント C1、水 W1、細骨材 S1 S2 S3、粗骨材 G1 G2、混和剤 AE1 AE2 (9 列)
const gyoOf = (kijunInji = true): readonly InjiGyo[] => tanniryoGyo(sampleDenpyo(), { saKeta: 0, kijunInji }).gyo;
const rowOf = (gyo: readonly InjiGyo[], shubetsu: string, batchNo: number | null = null): InjiGyo => {
  const found = gyo.find((g) => g.shubetsu === shubetsu && g.batchNo === batchNo);
  if (found === undefined) throw new Error(`行がありません: ${shubetsu} ${String(batchNo)}`);
  return found;
};

describe('単位量計量印字記録の印字行 (03 §1.5 の行の表、設計書 5.3 の表 A・表 C)', () => {
  it('行の数は 9 + 15 × バッチ数。基準を印字しないときは 1 行少ない (03 §1.5)', () => {
    expect(gyoOf()).toHaveLength(9 + 15 * 2);
    expect(gyoOf(false)).toHaveLength(9 + 15 * 2 - 1);
    expect(tanniryoGyo(sampleDenpyo(withBatches(4)), { saKeta: 0, kijunInji: true }).gyo).toHaveLength(69);
  });

  it('上から順算・判定・逆算。バッチごとの行はバッチ数の小さい順に並ぶ', () => {
    const gyo = gyoOf();
    const kinds = gyo.map((g) => g.shubetsu).filter((k, i, all) => k !== all[i - 1]);
    expect(kinds).toEqual([
      'keikaku', 'shiji', 'yoseki', 'marume', 'hyomensuiRitsu', 'hoseiChi', 'hosei', 'yoryoHenko', 'settei', 'setteiTanni',
      'tanniA', 'keiryo', 'keiryoKei', 'tanniB', 'sa', 'kijun', 'hantei',
      'gyakuYoryoHenko', 'gyakuHoseiChi', 'gyakuHosei', 'gyakuMarume', 'gyakuYoseki', 'gyakuMarume2', 'haigoChi',
    ]);
    const perBatch = ['yoseki', 'marume', 'hyomensuiRitsu', 'hoseiChi', 'hosei', 'yoryoHenko', 'settei', 'setteiTanni', 'keiryo',
      'gyakuYoryoHenko', 'gyakuHoseiChi', 'gyakuHosei', 'gyakuMarume', 'gyakuYoseki', 'gyakuMarume2'];
    for (const kind of perBatch) expect(gyo.filter((g) => g.shubetsu === kind).map((g) => g.batchNo), kind).toEqual([1, 2]);
  });

  it('見出し・単位。記号 c〜w は計算式の説明と同じ。単位は ASCII の kg/m3 (03 §1.5)', () => {
    const gyo = gyoOf();
    expect(rowOf(gyo, 'keikaku')).toMatchObject({ daimidashi: 'c 配合計画値〔単位量〕', tanni: 'kg/m3', batchNo: null, shomidashi: '' });
    expect(rowOf(gyo, 'yoseki', 1)).toMatchObject({ daimidashi: 'e 容積保証（1.015）', tanni: 'kg/m3', batchNo: 1 });
    expect(rowOf(gyo, 'hyomensuiRitsu', 1).tanni).toBe('%');
    expect(rowOf(gyo, 'yoryoHenko', 2)).toMatchObject({ daimidashi: 'j 容量変更', shomidashi: '(1.75m3)', tanni: 'kg' });
    expect(rowOf(gyo, 'gyakuYoryoHenko', 1)).toMatchObject({ daimidashi: 'q 容量変更', shomidashi: '(2.00m3)', tanni: 'kg/m3' });
    expect(rowOf(gyo, 'tanniA')).toMatchObject({ daimidashi: '設定値の単位量〔A〕', tanni: 'kg/m3' });
    expect(rowOf(gyo, 'sa')).toMatchObject({ daimidashi: '差（B－A）÷A×100', tanni: '' });
    expect(rowOf(gyo, 'haigoChi').daimidashi).toBe('w 逆算した配合値〔単位量〕');
  });

  it('順算 c〜k の値。表示の桁は列の桁、途中の値は 4 桁 (03 R-T20、R-T24)', () => {
    const gyo = gyoOf();
    expect(rowOf(gyo, 'keikaku').atai).toEqual(['302', '172.0', '337', '295', '211', '541', '443', '3.02', '1.51']);
    expect(rowOf(gyo, 'shiji').atai).toEqual(['302', '173.0', '335', '295', '211', '541', '443', '3.02', '1.51']);
    expect(rowOf(gyo, 'yoseki', 1).atai[0]).toBe('306.5300');
    expect(rowOf(gyo, 'marume', 1).atai[0]).toBe('307');
    expect(rowOf(gyo, 'hyomensuiRitsu', 1).atai).toEqual(['', '', '2.6', '3.4', '5.1', '0.6', '1.3', '', '']);
    expect(rowOf(gyo, 'hosei', 1).atai[2]).toBe('348.8400');
    expect(rowOf(gyo, 'hoseiChi', 1).atai[2]).toBe('8.8400');
    expect(rowOf(gyo, 'yoryoHenko', 1).atai[2]).toBe('697.6800');
    expect(rowOf(gyo, 'settei', 1).atai).toEqual(['614', '273.1', '698', '618', '450', '1105', '912', '6.14', '3.06']);
    expect(rowOf(gyo, 'settei', 2).atai).toEqual(['537', '247.3', '608', '539', '392', '967', '795', '5.37', '2.68']);
  });

  it('設定値単位量 m は列の桁 + 1 桁 (03 R-T25)', () => {
    expect(rowOf(gyoOf(), 'setteiTanni', 1).atai[0]).toBe('302.5');
  });

  it('〔A〕〔B〕・差・基準・合否の骨材は区分ごとに結合する。計の値は結合の最初の列だけに入る (03 R-T13、R-T18)', () => {
    const gyo = gyoOf();
    const a = rowOf(gyo, 'tanniA');
    expect(a.ketsugo).toBe(true);
    expect(a.atai).toEqual(['302.4', '136.72', '868.3', '', '', '992.9', '', '3.024', '1.508']);
    expect(rowOf(gyo, 'tanniB').atai).toEqual(['301.9', '135.44', '862.7', '', '', '994.9', '', '3.011', '1.495']);
    expect(rowOf(gyo, 'sa').atai).toEqual(['0%', '-1%', '-1%', '', '', '0%', '', '0%', '-1%']);
    expect(rowOf(gyo, 'kijun').atai).toEqual(['±1%', '±1%', '±3%', '', '', '±3%', '', '±3%', '±3%']);
    expect(rowOf(gyo, 'hantei').atai).toEqual(Array.from({ length: 9 }, (_, i) => ([3, 4, 6].includes(i) ? '' : '合格')));
    expect(rowOf(gyo, 'keiryo', 1).ketsugo).toBe(false);
  });

  it('計量値 n と計量値計 p は列ごと (骨材も)。p はバッチの合計 (03 R-T10)', () => {
    const gyo = gyoOf();
    expect(rowOf(gyo, 'keiryo', 1).atai).toEqual(['614', '269.7', '693', '616', '442', '1102', '918', '6.08', '3.04']);
    expect(rowOf(gyo, 'keiryoKei').atai).toEqual(['1149', '515.5', '1300', '1158', '826', '2065', '1722', '11.46', '5.69']);
  });

  it('逆算 q〜w の値 (03 R-T28、R-T30、R-T31、設計書 5.3)', () => {
    const gyo = gyoOf();
    expect(rowOf(gyo, 'gyakuYoryoHenko', 1).atai[2]).toBe('346.5000');
    expect(rowOf(gyo, 'gyakuHosei', 1).atai[2]).toBe('337.7193');
    expect(rowOf(gyo, 'gyakuHoseiChi', 1).atai[2]).toBe('-8.7807');
    expect(rowOf(gyo, 'gyakuMarume', 1).atai[2]).toBe('338');
    expect(rowOf(gyo, 'gyakuYoseki', 1).atai[2]).toBe('333.0049');
    expect(rowOf(gyo, 'gyakuMarume2', 1).atai[2]).toBe('333');
    expect(rowOf(gyo, 'haigoChi').atai).toEqual(['302', '171.5', '333', '295', '207', '540', '447', '3.01', '1.50']);
  });

  it('差の小数桁を変えると、差の行だけ桁が変わる (03 R-T35)', () => {
    const sa1 = tanniryoGyo(sampleDenpyo({ ...SAMPLE_INPUT, saKeta: 1 }), { saKeta: 1, kijunInji: true }).gyo;
    expect(rowOf(sa1, 'sa').atai[1]).toBe('-0.9%');
  });

  it('列。使う材料の列だけを、材料の並びのまま。見出しは配合表の列の名前、その下にビン記号 (03 §1.5)', () => {
    const { retsu } = tanniryoGyo(sampleDenpyo(), { saKeta: 0, kijunInji: true });
    expect(retsu.map((r) => [r.midashi, r.kigo])).toEqual([
      ['セメント', 'C1'], ['水', 'W1'], ['細骨材①', 'S1'], ['細骨材②', 'S2'], ['細骨材③', 'S3'], ['粗骨材①', 'G1'], ['粗骨材②', 'G2'], ['混和剤①', 'AE1'], ['混和剤②', 'AE2'],
    ]);
  });

  it('列の割り付けで余った列がなければ、骨材の結合範囲は区分の最初の列と列の数', () => {
    expect(tanniryoGyo(sampleDenpyo(), { saKeta: 0, kijunInji: true }).ketsugo).toEqual([{ kaishi: 2, su: 3 }, { kaishi: 5, su: 2 }]);
  });
});

describe('ヘッダーの項目 (03 §1.5 のヘッダーの表)', () => {
  it('12 項目。位置は紙面の幅に対する割合、値は書式どおり', () => {
    const komoku = tanniryoHeaderKomoku(sampleDenpyo());
    expect(komoku.map((k) => [k.hidari, k.migi, k.gyo, k.mei, k.atai])).toEqual([
      [0, 0.25, 0, '出荷日付', '2026/12/01'], [0.25, 0.75, 0, '施工者名', '架空建設'], [0.75, 1, 0, '配合番号', 'A04163'],
      [0, 0.25, 1, '出荷No', '001-01'], [0.25, 0.75, 1, '現 場 名', '市民ホール新築'], [0.75, 1, 1, '呼 び 方', '普通 24-18-20 N'],
      [0, 0.25, 2, '伝票No', '1'], [0.25, 0.5, 2, '車    番', '1234'], [0.5, 0.75, 2, '製 造 量', '3.75'], [0.75, 1, 2, '容積割増', '1.015'],
      [0.25, 0.5, 3, '発 時 刻', '08:10'], [0.5, 1, 3, '時    刻', '08:12  08:16'],
    ]);
  });

  it('計量時刻のないバッチは空の文字で並べる (03 R-T08)', () => {
    const noJikoku = { ...SAMPLE_INPUT, batches: [{ ...(SAMPLE_INPUT.batches[0] as (typeof SAMPLE_INPUT.batches)[0]), keiryoJikoku: null }, ...SAMPLE_INPUT.batches.slice(1)] };
    expect(tanniryoHeaderKomoku(sampleDenpyo(noJikoku)).at(-1)?.atai).toBe('  08:16');
  });

  it('製造量は小数 2 桁、容積割増は小数 3 桁', () => {
    const k = tanniryoHeaderKomoku(sampleDenpyo(SAMPLE_INPUT, sampleHeader({ seizoRyo: SAMPLE_INPUT.seizoRyo })));
    expect(k.find((x) => x.mei === '製 造 量')?.atai).toBe('3.75');
  });
});
