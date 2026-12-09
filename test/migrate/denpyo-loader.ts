// 新 DB から、1 伝票分の帳票の入力 (P2 の TanniryoNyuryoku) を読む。移行した DB が、P2 の照合テストと同じ入力になることを確かめるため。
// 読み込みは本物の usecase (usecase/report.ts) を使う。基準と差の桁だけは、画面の値の代わりに DB の設定の値を渡す。
import type Database from 'better-sqlite3';
import { parseEdaban, parseRuikeiDaisu, parseShukkaBi, parseShukkaNo } from '../../src/domain/primitives.ts';
import type { DenpyoKey } from '../../src/domain/shukka-key.ts';
import type { TanniryoNyuryoku } from '../../src/domain/tanniryo/types.ts';
import { loadTanniryoNyuryoku } from '../../src/usecase/report.ts';
import { getSettei } from '../../src/usecase/settei.ts';
import { must } from '../golden/denpyo-20261201-001-01-01.ts';

/** 旧サンプルの伝票 2026-12-01 001-01-01 */
export const SAMPLE_DENPYO: DenpyoKey = {
  shukkaBi: must(parseShukkaBi('2026-12-01'), '出荷日'),
  shukkaNo: must(parseShukkaNo(1), '出荷No'),
  edaban: must(parseEdaban(1), '枝番'),
  ruikeiDaisu: must(parseRuikeiDaisu(1), '累計台数'),
};

export function loadTanniryoInput(db: Database.Database, key: DenpyoKey): TanniryoNyuryoku {
  const settei = getSettei(db);
  const loaded = loadTanniryoNyuryoku(db, key, { hanteiKijun: settei.hanteiKijun, saKeta: settei.saKeta });
  if (loaded === null || !loaded.ok) throw new Error(`伝票を読めません: ${JSON.stringify(loaded)}`);
  return loaded.value;
}
