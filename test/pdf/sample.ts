// PDF のテストが使う、旧サンプル伝票 2026-12-01 001-01-01 の帳票入力 (計算の入力は golden のまま。ヘッダーの文字は架空)。
import { dec } from '../../src/domain/decimal.ts';
import { parseBatchNo, parseHaigoNo, parseJikoku, parseRuikeiDaisu, parseShukkaBi } from '../../src/domain/primitives.ts';
import { parseDenpyoKey } from '../../src/domain/shukka-key.ts';
import { tanniryoDenpyo, type TanniryoDenpyo, type TanniryoHeader } from '../../src/domain/tanniryo/denpyo.ts';
import type { BatchForCalc, TanniryoNyuryoku } from '../../src/domain/tanniryo/types.ts';
import { A04163_TANNI, must, SAMPLE_BINS, SAMPLE_INPUT } from '../golden/denpyo-20261201-001-01-01.ts';
import { kumitateNonyusho, type NonyushoData, type NonyushoNyuryoku, type RuikeiGyo } from '../../src/domain/nonyusho/kumitate.ts';

export const sampleKey = (text = '001-01-01', bi = '2026-12-01') => must(parseDenpyoKey(must(parseShukkaBi(bi), bi), text), text);

export function sampleHeader(o: Partial<TanniryoHeader> = {}): TanniryoHeader {
  return {
    key: sampleKey(), sekoshaMei: '架空建設', genbaMei: '市民ホール新築', haigoNo: must(parseHaigoNo('A04163'), 'A04163'),
    yobikata: '普通 24-18-20 N', shaBan: '1234', seizoRyo: dec('3.75'), hatsuJikoku: must(parseJikoku('08:10'), '08:10'), yosekiWarimashi: dec('1.015'), ...o,
  };
}

export const sampleDenpyo = (input: TanniryoNyuryoku = SAMPLE_INPUT, header: TanniryoHeader = sampleHeader()): TanniryoDenpyo => tanniryoDenpyo(header, input);

/** バッチ 1 を複製して、バッチ数だけのバッチを作る (行数・ページ数の確認用) */
export function withBatches(count: number): TanniryoNyuryoku {
  const base = SAMPLE_INPUT.batches[0] as BatchForCalc;
  const batches = Array.from({ length: count }, (_, i): BatchForCalc => ({ ...base, batchNo: must(parseBatchNo(i + 1), `バッチ ${i + 1}`) }));
  return { ...SAMPLE_INPUT, batches };
}

/** 納入書の入力 (旧サンプル 2026-12-01 001-01-01。架空の名前) */
export function sampleNonyushoData(over: Partial<NonyushoNyuryoku> = {}): NonyushoData {
  const gyo = (daisu: number, time: string, seizo: string): RuikeiGyo => ({ ruikeiDaisu: must(parseRuikeiDaisu(daisu), '累計台数'), hatsuJikoku: must(parseJikoku(time), time), seizoRyo: dec(seizo) });
  return kumitateNonyusho({
    denpyoNo: must(parseRuikeiDaisu(1), '累計台数'), shukkaBi: must(parseShukkaBi('2026-12-01'), '出荷日'),
    sekoshaMei: '架空建設株式会社', genbaMei: '架空市民ホール新築工事', shaBan: '318', hatsuJikoku: must(parseJikoku('08:20'), '08:20'), seizoRyo: dec('3.75'),
    yoteiDenpyo: [gyo(1, '08:20', '3.75'), gyo(2, '08:42', '3.50')],
    yobikata: '普通 21-15-20 N', yobiKyodo: 21, slump: 15, saidaiSunpo: 20, saikotsuzaiRitsu: dec('47.0'), haigoBiko: '基礎',
    bins: SAMPLE_BINS, haigoTanni: A04163_TANNI, kaishaMei: '架空生コンクリート株式会社', kojoMei: '架空工場', ...over,
  });
}
