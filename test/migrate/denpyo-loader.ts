// 新 DB から、1 伝票分の帳票の入力 (P2 の TanniryoNyuryoku) を読む。移行した DB が、P2 の照合テストと同じ入力になることを確かめるため。
// 本物の読み込み (usecase/) は P7 で作る。ここはテストのための最小の読み方。
import type Database from 'better-sqlite3';
import { parseDec, type Dec } from '../../src/domain/decimal.ts';
import type { MeisaiRow } from '../../src/domain/meisai.ts';
import {
  parseBatchNo, parseBinKigo, parseBinNo, parseEdaban, parseJikoku, parseKeiryoKeta, parseRuikeiDaisu, parseSaKeta, parseShukkaBi, parseShukkaNo,
  type BinNo, type Jikoku,
} from '../../src/domain/primitives.ts';
import type { DenpyoKey } from '../../src/domain/shukka-key.ts';
import type { Bin } from '../../src/domain/tanniryo/retsu.ts';
import type { BatchForCalc, HanteiKijun, TanniryoNyuryoku } from '../../src/domain/tanniryo/types.ts';
import { isKotsuzai, ZAIRYO_KBNS, type ZairyoKbn } from '../../src/domain/zairyo-kbn.ts';

type Row = Record<string, unknown>;

/** DB の値を型にする。型にならなければ、移行が壊した値なので、その場で落とす */
function must<T>(value: T | null, what: string): T {
  if (value === null) throw new Error(`新 DB の値が型になりません: ${what}`);
  return value;
}
const decOf = (value: unknown, what: string): Dec => must(parseDec(String(value)), what);

function loadBins(db: Database.Database): Bin[] {
  return (db.prepare('SELECT * FROM m_bin ORDER BY bin_no').all() as Row[]).map((r) => ({
    binNo: must(parseBinNo(r['bin_no'] as number), 'bin_no'),
    kbn: must(ZAIRYO_KBNS.find((k) => k === r['zairyo_kbn']) ?? null, 'zairyo_kbn'),
    kigo: must(parseBinKigo(String(r['bin_kigo'])), 'bin_kigo'),
    keta: must(parseKeiryoKeta(r['keiryo_keta'] as number), 'keiryo_keta'),
    shiyo: r['shiyo'] === 1,
  }));
}

function loadBatches(db: Database.Database, key: DenpyoKey, kbnOf: ReadonlyMap<BinNo, ZairyoKbn>): BatchForCalc[] {
  const params = { shukkaBi: key.shukkaBi, shukkaNo: key.shukkaNo, edaban: key.edaban, ruikeiDaisu: key.ruikeiDaisu };
  const batches = db.prepare(
    'SELECT * FROM t_batch WHERE shukka_bi = @shukkaBi AND shukka_no = @shukkaNo AND edaban = @edaban AND ruikei_daisu = @ruikeiDaisu ORDER BY batch_no',
  ).all(params) as Row[];
  return batches.map((b) => {
    const meisai = db.prepare(
      `SELECT * FROM t_batch_meisai WHERE shukka_bi = @shukkaBi AND shukka_no = @shukkaNo AND edaban = @edaban
         AND ruikei_daisu = @ruikeiDaisu AND batch_no = @batchNo ORDER BY bin_no`,
    ).all({ ...params, batchNo: b['batch_no'] }) as Row[];
    return {
      batchNo: must(parseBatchNo(b['batch_no'] as number), 'batch_no'),
      neriRyo: decOf(b['neri_ryo'], 'neri_ryo'),
      keiryoJikoku: b['keiryo_jikoku'] === null ? null : must<Jikoku>(parseJikoku(String(b['keiryo_jikoku'])), 'keiryo_jikoku'),
      meisai: meisai.map((m): MeisaiRow => {
        const binNo = must(parseBinNo(m['bin_no'] as number), 'bin_no');
        const base = { binNo, settei: decOf(m['settei_chi'], 'settei_chi'), keiryo: decOf(m['keiryo_chi'], 'keiryo_chi') };
        const kbn = must(kbnOf.get(binNo) ?? null, `ビン ${binNo} の材料区分`);
        // 設計書 3.4: 骨材のビンだけが表面水率を持つ。骨材でないビンの値は捨てる
        return isKotsuzai(kbn)
          ? { kind: 'kotsuzai', ...base, hyomensui: m['hyomensui_ritsu'] === null ? null : decOf(m['hyomensui_ritsu'], 'hyomensui_ritsu') }
          : { kind: 'sonota', ...base };
      }),
    };
  });
}

/** 旧サンプルの伝票 2026-12-01 001-01-01 */
export const SAMPLE_DENPYO: DenpyoKey = {
  shukkaBi: must(parseShukkaBi('2026-12-01'), '出荷日'),
  shukkaNo: must(parseShukkaNo(1), '出荷No'),
  edaban: must(parseEdaban(1), '枝番'),
  ruikeiDaisu: must(parseRuikeiDaisu(1), '累計台数'),
};

export function loadTanniryoInput(db: Database.Database, key: DenpyoKey): TanniryoNyuryoku {
  const yotei = db.prepare('SELECT * FROM t_yotei WHERE shukka_bi = ? AND shukka_no = ? AND edaban = ?').get(key.shukkaBi, key.shukkaNo, key.edaban) as Row;
  const jisseki = db.prepare('SELECT * FROM t_jisseki WHERE shukka_bi = ? AND shukka_no = ? AND edaban = ? AND ruikei_daisu = ?')
    .get(key.shukkaBi, key.shukkaNo, key.edaban, key.ruikeiDaisu) as Row;
  const haigo = db.prepare('SELECT * FROM m_haigo WHERE haigo_no = ?').get(yotei['haigo_no']) as Row;
  const settei = db.prepare('SELECT * FROM m_settei WHERE id = 1').get() as Row;

  const bins = loadBins(db);
  const kbnOf = new Map(bins.map((b) => [b.binNo, b.kbn] as const));
  const binMap = (sql: string, ...params: unknown[]): Map<BinNo, Dec> =>
    new Map((db.prepare(sql).all(...params) as Row[]).map((r) => [must(parseBinNo(r['bin_no'] as number), 'bin_no'), decOf(r['v'], 'v')] as const));
  const kijun = (n: number): Dec => decOf(settei[`hantei_kijun_${n}`], `hantei_kijun_${n}`);

  return {
    seizoRyo: decOf(jisseki['seizo_ryo'], 'seizo_ryo'),
    yosekiWarimashi: decOf(haigo['yoseki_warimashi'], 'yoseki_warimashi'),
    haigoTanni: binMap('SELECT bin_no, tanni_ryo AS v FROM m_haigo_tanni WHERE haigo_no = ? AND tanni_ryo IS NOT NULL', yotei['haigo_no']),
    shiji: binMap('SELECT bin_no, shiji_ryo AS v FROM t_yotei_shiji WHERE shukka_bi = ? AND shukka_no = ? AND edaban = ?', key.shukkaBi, key.shukkaNo, key.edaban),
    bins,
    batches: loadBatches(db, key, kbnOf),
    hanteiKijun: { 1: kijun(1), 2: kijun(2), 3: kijun(3), 4: kijun(4), 5: kijun(5), 6: kijun(6) } satisfies HanteiKijun,
    saKeta: must(parseSaKeta(settei['sa_keta'] as number), 'sa_keta'),
  };
}
